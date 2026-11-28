/**
 * Counting what people do with the two real backends — Activity and Communities — without touching their stores: each API object is
 * wrapped once, and a call that SUCCEEDED is counted (a failed one is not). Nothing about the call but its kind is recorded: not the
 * text, not who it was to, not which community.
 */
import type { ActivityApi } from '@/features/activity/api';
import type { CommunityApi } from '@/features/community/api';
import { track } from './index';

type Counted<T> = Partial<Record<keyof T, (args: unknown[], result: unknown) => void>>;

/** `api` with the listed methods counting after they resolve. Cached per object, so `getApi() === getApi()` still holds. */
function counting<T extends object>(api: T, counted: Counted<T>, cache: WeakMap<object, object>): T {
  const hit = cache.get(api);
  if (hit) return hit as T;
  const wrapped = new Proxy(api, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      const after = counted[prop as keyof T];
      if (typeof value !== 'function' || !after) return value;
      return async (...args: unknown[]) => {
        const result = await (value as (...a: unknown[]) => unknown).apply(target, args);
        try {
          after(args, result);
        } catch {
          /* counting must never turn a success into a failure */
        }
        return result;
      };
    },
  });
  cache.set(api, wrapped);
  return wrapped;
}

const activityCache = new WeakMap<object, object>();
const communityCache = new WeakMap<object, object>();

export const trackedActivityApi = (api: ActivityApi): ActivityApi =>
  counting<ActivityApi>(
    api,
    {
      postNote: () => track('note_posted'),
      like: ([ref]) => {
        const kind = (ref as { kind?: unknown } | undefined)?.kind;
        if (kind === 'note' || kind === 'listening') track('heart_sent', { kind });
      },
      addComment: () => track('comment_sent'),
      sendReply: () => track('reply_sent'),
    },
    activityCache,
  );

export const trackedCommunityApi = (api: CommunityApi): CommunityApi =>
  counting<CommunityApi>(
    api,
    {
      createCommunity: () => track('community_created'),
      // `null` = the code didn't open a community
      joinCommunity: (_args, id) => {
        if (id !== null && id !== undefined) track('community_joined');
      },
      sendMessage: () => track('message_sent', { surface: 'community' }),
    },
    communityCache,
  );
