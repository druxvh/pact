/**
 * The real data layer: Supabase tables (protected by Row Level Security), Storage for attachments, an Edge Function
 * for link previews and Realtime for live updates. Thin on purpose — every rule lives in the database; this file only
 * shapes requests and responses. See supabase/migrations/*_communities.sql.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CHAT_IMAGE_PRESET, contentName, extensionFor, ImageResizeError, renamedFor, resizeImage } from '@/lib/imageResize';
import { cached as requestCache } from '@/lib/requestCache';
import { avatarUrl } from '@/lib/supabase/avatar';
import { supabase } from '@/lib/supabase/client';
import { pageGate, realtimeHub } from '@/lib/supabase/realtimeGate';
import type { CommunityApi, TypingChannel } from './api';
import {
  isMissingColumn,
  toActivityEvent,
  toBan,
  toChannel,
  toCommunityError,
  toInvite,
  toMember,
  toMessage,
  toProfile,
  toReaction,
  toUnread,
} from './mapping';
import { attachmentPaths, listAllFiles, removeInBatches } from './storageCleanup';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  type Attachment,
  type Community,
  CommunityError,
  type CommunityEvent,
  type GifPage,
  type LinkPreview,
  type Member,
  type Profile,
  type Role,
  type TypingEvent,
} from './types';

const MESSAGE_COLS =
  'id, community_id, channel_id, author_id, body, attachments, reply_to, created_at, edited_at, deleted_at, hidden_at, hidden_by, hidden_reason, links_removed_at';
const CHANNEL_COLS = 'id, community_id, name, topic, slowmode_seconds';
const INVITE_COLS = 'code, max_uses, uses, expires_at, created_at, created_by';
const SIGNED_URL_SECONDS = 3600;
/** A remembered address is handed out for the hour minus this: a picture asked for just before it ends must not expire while it loads. */
const SIGNED_URL_MARGIN_SECONDS = 600;
const SIGNED_URLS_KEPT = 500;
/** Uploaded pictures never change under their path (it is derived from the content), so browsers and the CDN may keep them for a year. */
const UPLOAD_CACHE_SECONDS = '31536000';
/** The same GIF search (or the same trending page) asked again soon is answered from memory, not by another Edge Function call. */
const GIF_CACHE_MS = 5 * 60_000;
const MEDIA_BUCKET = 'community-media';

function client(): SupabaseClient {
  if (!supabase) throw new CommunityError('network', 'Accounts aren’t set up in this build.');
  return supabase;
}

/** Run a Supabase call and return its data, or throw a CommunityError. A null result (no such row) is `not_found`. */
async function ok<T>(call: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await call;
  if (error) throw toCommunityError(error);
  if (data === null || data === undefined) throw new CommunityError('not_found');
  return data as NonNullable<T>;
}

/** Like `ok`, but "no row" is a normal answer (`maybeSingle`, or writes where we don't read back). */
async function okMaybe<T>(call: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw toCommunityError(error);
  return data;
}

/**
 * Run `primary` (which selects a column added by a recent migration); if the database doesn't have that column yet, run
 * `fallback` without it, so a build that is ahead of the database degrades (no avatars, no timeouts shown) instead of breaking.
 */
async function withColumnFallback<T>(primary: () => PromiseLike<{ data: T; error: unknown }>, fallback: () => PromiseLike<{ data: T; error: unknown }>) {
  const first = await primary();
  if (first.error && isMissingColumn(first.error)) return fallback();
  return first;
}

/**
 * Optional `profiles` columns, newest migration first. A database that lacks one answers "column does not exist"; we then drop
 * the newest optional column still in use and ask again (links → avatar_path), and remember it, so a build that is ahead of
 * the database asks once instead of failing on every lookup.
 */
const PROFILE_BASE = 'id, username, display_name, designation, bio';
const profileOptional = ['avatar_path', 'links'];
let missingProfileCols = 0; // how many of `profileOptional`, from the newest, this database doesn't have

/** The ids go into the request's address, which has a limit: a big community's members are asked for this many at a time. */
const PROFILES_PER_REQUEST = 100;

async function selectProfiles(ids: string[]) {
  for (;;) {
    const cols = [PROFILE_BASE, ...profileOptional.slice(0, profileOptional.length - missingProfileCols)].join(', ');
    const res = await client().from('profiles').select(cols).in('id', ids);
    if (res.error && isMissingColumn(res.error) && missingProfileCols < profileOptional.length) {
      missingProfileCols += 1;
      continue;
    }
    return res;
  }
}

/** Storage's answer to an object that is already there (same content, same path): the upload is already done. */
function isAlreadyStored(error: unknown): boolean {
  const e = (error ?? {}) as { statusCode?: string | number; message?: string };
  return String(e.statusCode) === '409' || /already exists|duplicate/i.test(e.message ?? '');
}

async function imageSize(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bmp = await createImageBitmap(file);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  } catch {
    return null;
  }
}

export function createSupabaseApi(me: string): CommunityApi {
  const signed = new Map<string, { url: string; expires: number }>();
  const signing = new Map<string, Promise<string | null>>();
  const now = () => new Date().toISOString();
  // Postgres hides rows you may not update (0 rows, no error), which surfaces here as "no such row" — to the person it's "not allowed".
  const updateMessage = async (id: string, patch: Record<string, unknown>) => {
    try {
      return toMessage(await ok(client().from('messages').update(patch).eq('id', id).select(MESSAGE_COLS).single()));
    } catch (err) {
      if (err instanceof CommunityError && err.code === 'not_found') throw new CommunityError('not_allowed');
      throw err;
    }
  };

  /** Only the admin may delete things that take files with them — checked here before any file is touched (RLS checks again). */
  const requireAdmin = async (communityId: string) => {
    const row = await okMaybe(client().from('community_members').select('role').eq('community_id', communityId).eq('user_id', me).maybeSingle());
    if (row?.role !== 'admin') throw new CommunityError('not_allowed');
  };

  /** Remove files from the bucket. Best effort: a file that can't be removed must not block deleting the rows. */
  const removeFiles = (paths: string[]) => removeInBatches((batch) => client().storage.from(MEDIA_BUCKET).remove(batch), paths);

  /** Every file path mentioned by a channel's messages (or, with `others`, by the community's other channels) and by their moderation originals. */
  const channelFilePaths = async (communityId: string, channelId: string, others = false): Promise<Set<string>> => {
    const paths = new Set<string>();
    const op = others ? 'neq' : 'eq';
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const rows = await ok(
        client()
          .from('messages')
          .select('attachments')
          .eq('community_id', communityId)
          [op]('channel_id', channelId)
          .neq('attachments', '[]')
          .order('id')
          .range(from, from + PAGE - 1),
      );
      for (const p of attachmentPaths(rows)) paths.add(p);
      if (rows.length < PAGE) break;
    }
    for (let from = 0; ; from += PAGE) {
      const rows = await ok(
        client()
          .from('message_originals')
          .select('attachments, messages!inner(channel_id)')
          .eq('community_id', communityId)
          [op]('messages.channel_id', channelId)
          .order('message_id')
          .range(from, from + PAGE - 1),
      );
      for (const p of attachmentPaths(rows)) paths.add(p);
      if (rows.length < PAGE) break;
    }
    return paths;
  };

  return {
    me,

    async listCommunities() {
      const rows = await ok(client().from('community_members').select('role, communities(id, name, description, hue, created_at)').eq('user_id', me));
      return (rows as unknown as Array<{ role: Role; communities: { id: string; name: string; description: string; hue: number; created_at: string } | null }>)
        .filter((r) => r.communities)
        .map((r): Community => {
          const c = r.communities as NonNullable<typeof r.communities>;
          return { id: c.id, name: c.name, description: c.description, hue: c.hue, role: r.role, createdAt: c.created_at };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async createCommunity(input) {
      const id = crypto.randomUUID(); // chosen here so we don't need to read the row back before we're a member
      await okMaybe(client().from('communities').insert({ id, name: input.name.trim(), description: input.description.trim(), hue: input.hue }));
      return id;
    },
    async updateCommunity(id, patch) {
      await okMaybe(
        client()
          .from('communities')
          .update({
            ...(patch.name !== undefined && { name: patch.name.trim() }),
            ...(patch.description !== undefined && { description: patch.description.trim() }),
          })
          .eq('id', id),
      );
    },
    async deleteCommunity(id) {
      await requireAdmin(id);
      // Files first: once the community row is gone nobody is a member any more, so Storage's rules would refuse the cleanup.
      const bucket = client().storage.from(MEDIA_BUCKET);
      const files = await listAllFiles(async (folder, offset, limit) => {
        const { data, error } = await bucket.list(folder, { limit, offset });
        if (error) throw toCommunityError(error);
        return (data ?? []).map((f) => ({ name: f.name, id: f.id }));
      }, id);
      await removeFiles(files);
      await okMaybe(client().from('communities').delete().eq('id', id));
    },
    async leaveCommunity(id) {
      // A timed-out member can't leave (the database raises `timed_out`); the admin matches no row.
      const rows = await ok(client().from('community_members').delete().eq('community_id', id).eq('user_id', me).select('user_id'));
      if (!rows.length) throw new CommunityError('not_allowed');
    },

    async previewInvite(code) {
      const rows = (await okMaybe(client().rpc('preview_invite', { p_code: code }))) as Array<{
        community_id: string;
        name: string;
        description: string;
        hue: number;
        members: number;
      }> | null;
      const r = rows?.[0];
      return r ? { communityId: r.community_id, name: r.name, description: r.description, hue: r.hue, members: Number(r.members) } : null;
    },
    async joinCommunity(code) {
      return ((await okMaybe(client().rpc('join_community', { p_code: code }))) as string | null) ?? null;
    },
    async listInvites(communityId) {
      const rows = await ok(client().from('invites').select(INVITE_COLS).eq('community_id', communityId).order('created_at', { ascending: false }));
      return rows.map(toInvite);
    },
    async createInvite(communityId, opts) {
      const expires = opts.expiresInHours ? new Date(Date.now() + opts.expiresInHours * 3_600_000).toISOString() : null;
      return toInvite(
        await ok(client().from('invites').insert({ community_id: communityId, max_uses: opts.maxUses, expires_at: expires }).select(INVITE_COLS).single()),
      );
    },
    async revokeInvite(code) {
      await okMaybe(client().from('invites').delete().eq('code', code));
    },

    async listChannels(communityId) {
      return (await ok(client().from('channels').select(CHANNEL_COLS).eq('community_id', communityId).order('created_at'))).map(toChannel);
    },
    async createChannel(communityId, name, topic) {
      return toChannel(await ok(client().from('channels').insert({ community_id: communityId, name, topic }).select(CHANNEL_COLS).single()));
    },
    async deleteChannel(channelId) {
      const ch = await okMaybe(client().from('channels').select('community_id').eq('id', channelId).maybeSingle());
      if (!ch) return;
      const communityId = ch.community_id as string;
      await requireAdmin(communityId);
      const files = await channelFilePaths(communityId, channelId);
      if (files.size) {
        // the same picture posted in two channels is one file (its path comes from its content): the other channel keeps it
        const kept = await channelFilePaths(communityId, channelId, true);
        await removeFiles([...files].filter((p) => !kept.has(p)));
      }
      await okMaybe(client().from('channels').delete().eq('id', channelId));
    },
    async setSlowmode(channelId, seconds) {
      // RLS lets moderators and the admin through (a trigger keeps moderators to this one column); anyone else matches no row.
      const rows = await ok(client().from('channels').update({ slowmode_seconds: seconds }).eq('id', channelId).select(CHANNEL_COLS));
      const row = rows[0];
      if (!row) throw new CommunityError('not_allowed');
      return toChannel(row);
    },

    async listMembers(communityId): Promise<Member[]> {
      const q = (cols: string) => client().from('community_members').select(cols).eq('community_id', communityId).order('joined_at');
      const { data, error } = await withColumnFallback(
        () => q('user_id, role, joined_at, timeout_until'),
        () => q('user_id, role, joined_at'),
      );
      if (error) throw toCommunityError(error);
      return ((data ?? []) as unknown as Array<Record<string, unknown>>).map(toMember);
    },
    async getProfiles(ids): Promise<Profile[]> {
      if (!ids.length) return [];
      const read = async (from: number) => {
        const { data, error } = await selectProfiles(ids.slice(from, from + PROFILES_PER_REQUEST));
        if (error) throw toCommunityError(error);
        return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => toProfile(r, avatarUrl));
      };
      // the first one alone: it may learn that this database lacks a column (see selectProfiles), and the others then know
      const out = await read(0);
      const rest: Array<Promise<Profile[]>> = [];
      for (let from = PROFILES_PER_REQUEST; from < ids.length; from += PROFILES_PER_REQUEST) rest.push(read(from));
      return out.concat(...(await Promise.all(rest)));
    },
    async setRole(communityId, userId, role) {
      const rows = await ok(client().from('community_members').update({ role }).eq('community_id', communityId).eq('user_id', userId).select('user_id'));
      if (!rows.length) throw new CommunityError('not_allowed');
    },
    async kickMember(communityId, userId) {
      const rows = await ok(client().from('community_members').delete().eq('community_id', communityId).eq('user_id', userId).select('user_id'));
      if (!rows?.length) throw new CommunityError('not_allowed');
    },
    async banMember(communityId, userId, reason) {
      // One statement: a database trigger removes the membership as part of the ban, so it can't half-happen.
      await okMaybe(
        client()
          .from('community_bans')
          .insert({ community_id: communityId, user_id: userId, banned_by: me, reason: reason.slice(0, 200) }),
      );
    },
    async listBans(communityId) {
      const rows = await ok(
        client()
          .from('community_bans')
          .select('user_id, banned_by, reason, created_at')
          .eq('community_id', communityId)
          .order('created_at', { ascending: false }),
      );
      return rows.map(toBan);
    },
    async unbanMember(communityId, userId) {
      // The policy lets the admin (any ban) or the moderator who issued it through; otherwise no row matches.
      const rows = await ok(client().from('community_bans').delete().eq('community_id', communityId).eq('user_id', userId).select('user_id'));
      if (!rows.length) throw new CommunityError('not_allowed');
    },
    async timeoutMember(communityId, userId, seconds) {
      const until = await okMaybe(client().rpc('timeout_member', { p_community: communityId, p_user: userId, p_seconds: Math.max(0, Math.floor(seconds)) }));
      return typeof until === 'string' ? until : null;
    },
    async transferAdmin(communityId, userId) {
      try {
        await okMaybe(client().rpc('transfer_admin', { p_community: communityId, p_new_admin: userId }));
      } catch (err) {
        if (err instanceof CommunityError && err.code === 'banned') throw new CommunityError('banned', 'That person is banned from this community.');
        throw err;
      }
    },
    async getMessageAuthor(messageId) {
      const r = await okMaybe(client().from('messages').select('author_id').eq('id', messageId).maybeSingle());
      return typeof r?.author_id === 'string' ? r.author_id : null;
    },

    async listMessages(channelId, opts) {
      let q = client()
        .from('messages')
        .select(MESSAGE_COLS)
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(opts.limit);
      if (opts.before) {
        // These two values go into a PostgREST filter string: they come from server rows today, but refuse anything that isn't a timestamp and a uuid.
        if (!/^[0-9T:.+\-Z ]{10,40}$/.test(opts.before.createdAt) || !/^[0-9a-fA-F-]{36}$/.test(opts.before.id))
          throw new CommunityError('unknown', 'Bad page marker.');
        q = q.or(`created_at.lt.${opts.before.createdAt},and(created_at.eq.${opts.before.createdAt},id.lt.${opts.before.id})`);
      }
      return (await ok(q)).map(toMessage);
    },
    async sendMessage(input) {
      const row = await ok(
        client()
          .from('messages')
          .insert({
            community_id: input.communityId,
            channel_id: input.channelId,
            body: input.body.trim(),
            attachments: input.attachments,
            reply_to: input.replyTo,
          })
          .select(MESSAGE_COLS)
          .single(),
      );
      return toMessage(row);
    },
    editMessage: (id, body) => updateMessage(id, { body: body.trim() }),
    deleteMessage: (id) => updateMessage(id, { deleted_at: now() }),
    hideMessage: (id, reason) => updateMessage(id, { hidden_at: now(), hidden_reason: reason.slice(0, 200) }),
    restoreMessage: (id) => updateMessage(id, { hidden_at: null }),
    stripLinks: (id) => updateMessage(id, { links_removed_at: now() }),
    async getOriginal(id) {
      const r = await okMaybe(client().from('message_originals').select('body, attachments').eq('message_id', id).maybeSingle());
      return r ? { body: String(r.body ?? ''), attachments: toMessage({ attachments: r.attachments }).attachments } : null;
    },

    async listReactions(messageIds) {
      if (!messageIds.length) return [];
      return (await ok(client().from('message_reactions').select('message_id, user_id, emoji').in('message_id', messageIds))).map(toReaction);
    },
    async addReaction(message, emoji) {
      const { error } = await client().from('message_reactions').insert({ message_id: message.id, community_id: message.communityId, emoji });
      if (error && (error as { code?: string }).code !== '23505') throw toCommunityError(error); // already reacted: fine
    },
    async removeReaction(messageId, emoji) {
      await okMaybe(client().from('message_reactions').delete().eq('message_id', messageId).eq('user_id', me).eq('emoji', emoji));
    },

    async uploadAttachment(communityId, file): Promise<Attachment> {
      if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) throw new CommunityError('bad_type');
      if (file.size > ATTACHMENT_MAX_BYTES) throw new CommunityError('too_large');
      // Pictures are shrunk here (WebP, 1600 px, metadata stripped; animated GIFs untouched but capped) before anything is sent.
      let upload: File = file;
      let dims: { width: number; height: number } | null = null;
      if (file.type.startsWith('image/')) {
        try {
          const r = await resizeImage(file, CHAT_IMAGE_PRESET);
          upload = r.file;
          dims = r.width && r.height ? { width: r.width, height: r.height } : await imageSize(r.file);
        } catch (err) {
          if (err instanceof ImageResizeError) throw new CommunityError('unknown', err.message);
          throw err;
        }
      }
      // The path comes from the content (pictures) or is random (videos): a path never changes what it holds, so it can be cached for a year,
      // and the same picture sent twice is stored once.
      const stem = upload.type.startsWith('image/') ? await contentName(upload) : crypto.randomUUID();
      const ext = upload.type === 'video/mp4' ? 'mp4' : upload.type === 'video/webm' ? 'webm' : extensionFor(upload.type);
      const path = `${communityId}/${me}/${stem}.${ext}`;
      const { error } = await client()
        .storage.from(MEDIA_BUCKET)
        .upload(path, upload, { contentType: upload.type, cacheControl: UPLOAD_CACHE_SECONDS, upsert: false });
      if (error && !isAlreadyStored(error)) {
        // Storage reports a refused insert as a row-level-security error; for an upload by a member it means the per-person quota.
        const err = toCommunityError(error);
        throw err.code === 'not_allowed' ? new CommunityError('upload_limit') : err;
      }
      return { path, name: renamedFor(file.name, upload.type).slice(0, 120), type: upload.type, size: upload.size, ...dims };
    },
    attachmentUrl(path, opts) {
      const hit = signed.get(path);
      if (!opts?.fresh && hit && hit.expires > Date.now()) return Promise.resolve(hit.url);
      // A channel full of pictures asks for each file's address as it scrolls into view: the same file asked for twice at once is one request.
      const running = signing.get(path);
      if (running) return running;
      const request = (async () => {
        const { data, error } = await client().storage.from(MEDIA_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
        if (error || !data?.signedUrl) return null;
        signed.delete(path);
        signed.set(path, { url: data.signedUrl, expires: Date.now() + (SIGNED_URL_SECONDS - SIGNED_URL_MARGIN_SECONDS) * 1000 });
        while (signed.size > SIGNED_URLS_KEPT) {
          const oldest = signed.keys().next().value;
          if (oldest === undefined) break;
          signed.delete(oldest);
        }
        return data.signedUrl;
      })().finally(() => {
        if (signing.get(path) === request) signing.delete(path);
      });
      signing.set(path, request);
      return request;
    },
    async fetchLinkPreview(url): Promise<LinkPreview | null> {
      const { data, error } = await client().functions.invoke('link-preview', { body: { url } });
      if (error || !data?.ok) return null;
      return { url: String(data.url), title: data.title ?? null, description: data.description ?? null, site: data.site ?? null, image: data.image ?? null };
    },

    async unreadCounts() {
      return ((await ok(client().rpc('unread_counts'))) as Array<Record<string, unknown>>).map(toUnread);
    },
    async markRead(channel, upTo) {
      await okMaybe(
        client()
          .from('channel_reads')
          .upsert({ user_id: me, channel_id: channel.id, community_id: channel.communityId, last_read_at: upTo }, { onConflict: 'user_id,channel_id' }),
      );
    },
    subscribeActivity(onMessage, onResume) {
      // No filter: Realtime applies Row Level Security per subscriber, so this only ever delivers messages from communities you are in.
      // Optional (shared "core" channel): closed while the page has been hidden for a minute, `onResume` re-reads the unread counts.
      return realtimeHub.listen<{ new: Record<string, unknown> }>(
        'core',
        { event: 'INSERT', table: 'messages' },
        (p) => {
          const e = toActivityEvent(p.new);
          if (e) onMessage(e);
        },
        { onResume },
      );
    },
    subscribeTyping(communityId, onTyping): TypingChannel {
      // One private broadcast channel per community, shared by whoever listens. Re-creating a channel with the same topic
      // right after removing it (switching communities back and forth) can hand back the still-closing old one, which then
      // can't take new listeners — so the channel is reused, and only dropped a while after the last listener has left.
      // It is also closed while the page has been hidden for a minute (nobody is typing at a hidden page) and reopened on return.
      let shared = typingShared.get(communityId);
      if (shared) {
        clearTimeout(shared.drop);
        shared.drop = undefined;
      } else {
        shared = openTyping(client(), communityId);
        typingShared.set(communityId, shared);
      }
      const mine = shared;
      mine.listeners.add(onTyping);
      return {
        announce: (channelId) => void mine.channel?.send({ type: 'broadcast', event: 'typing', payload: { channelId, userId: me } }),
        stop: () => {
          mine.listeners.delete(onTyping);
          if (mine.listeners.size > 0) return;
          mine.drop = setTimeout(() => {
            if (mine.listeners.size === 0 && typingShared.get(communityId) === mine) {
              typingShared.delete(communityId);
              mine.close();
            }
          }, TYPING_KEEP_MS);
        },
      };
    },
    searchGifs(query, opts): Promise<GifPage> {
      const q = query.trim().toLowerCase();
      const next = opts?.next ?? null;
      return requestCache(`gif:${me}:${q}:${next ?? ''}`, GIF_CACHE_MS, async () => {
        const { data, error } = await client().functions.invoke('gif-search', { body: { q: query, next } });
        if (error) throw toCommunityError(error);
        if (!data?.ok) throw new CommunityError(data?.error === 'not_configured' ? 'not_configured' : 'unknown', 'GIF search isn’t available right now.');
        return { gifs: data.gifs ?? [], next: typeof data.next === 'string' ? data.next : null } satisfies GifPage;
      });
    },

    subscribe(communityId, onEvent: (e: CommunityEvent) => void) {
      const filter = `community_id=eq.${communityId}`;
      // The open community's streams ride on the shared "core" channel (with notes sync and the unread stream) and are optional:
      // closed while the page has been hidden for a minute, then `resync` tells the store to re-read the open channel once.
      const opts = { onResume: () => onEvent({ type: 'resync' }) };
      const offs = [
        realtimeHub.listen<{ new: Record<string, unknown> }>(
          'core',
          { event: '*', table: 'messages', filter },
          (p) => p.new && 'id' in p.new && onEvent({ type: 'message', message: toMessage(p.new) }),
          // The stream takes a moment to open (the shared channel is rebuilt to carry it), and the channel's first page is read in
          // that moment: a message written between the two is in neither. When the stream is live, re-read once.
          { ...opts, onOpen: opts.onResume },
        ),
        realtimeHub.listen<{ new: Record<string, unknown> }>(
          'core',
          { event: 'INSERT', table: 'message_reactions', filter },
          (p) => onEvent({ type: 'reaction-added', reaction: toReaction(p.new) }),
          opts,
        ),
        realtimeHub.listen<{ old: Record<string, unknown> }>(
          'core',
          { event: 'DELETE', table: 'message_reactions', filter },
          (p) => onEvent({ type: 'reaction-removed', reaction: toReaction(p.old) }),
          opts,
        ),
        realtimeHub.listen('core', { event: '*', table: 'community_members', filter }, () => onEvent({ type: 'members-changed' }), opts),
        realtimeHub.listen('core', { event: '*', table: 'channels', filter }, () => onEvent({ type: 'channels-changed' }), opts),
      ];
      return () => {
        for (const off of offs) off();
      };
    },
  };
}

type TypingShared = {
  /** null while the page is hidden and the channel is closed. */
  channel: ReturnType<SupabaseClient['channel']> | null;
  listeners: Set<(t: TypingEvent) => void>;
  drop?: ReturnType<typeof setTimeout>;
  close(): void;
};
const typingShared = new Map<string, TypingShared>();
const TYPING_KEEP_MS = 15_000;

function openTyping(c: SupabaseClient, communityId: string): TypingShared {
  const listeners = new Set<(t: TypingEvent) => void>();
  const open = () =>
    // A private topic: the policies on realtime.messages only admit members of this community.
    c
      .channel(`typing:${communityId}`, { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const { channelId, userId } = (payload ?? {}) as { channelId?: unknown; userId?: unknown };
        if (typeof channelId === 'string' && typeof userId === 'string') for (const l of listeners) l({ channelId, userId });
      })
      .subscribe();
  const shared: TypingShared = {
    channel: open(),
    listeners,
    close() {
      off();
      const ch = shared.channel;
      shared.channel = null;
      if (ch) void c.removeChannel(ch);
    },
  };
  const off = pageGate.subscribe({
    park() {
      const ch = shared.channel;
      shared.channel = null;
      if (ch) void c.removeChannel(ch);
    },
    resume() {
      shared.channel ??= open();
    },
  });
  return shared;
}

// One API object per signed-in user.
let cached: { id: string; api: CommunityApi } | null = null;
export function communityApiFor(userId: string): CommunityApi {
  if (!cached || cached.id !== userId) cached = { id: userId, api: createSupabaseApi(userId) };
  return cached.api;
}
