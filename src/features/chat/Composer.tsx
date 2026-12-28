import { ImagePlus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconButton } from '@/components/ui';
import { ComposerFrame, typedSince } from '@/features/chat/ComposerFrame';
import { putBlob } from '@/features/chat/idb';
import { useChatStore } from '@/features/chat/store';
import { type Attachment, MAX_ATTACHMENT_BYTES, MAX_MESSAGE_LENGTH } from '@/features/chat/types';
import { formatBytes, uid } from '@/lib/format';
import { isImeEvent } from '@/lib/hotkeys';
import { CHAT_IMAGE_PRESET, ImageResizeError, resizeImage } from '@/lib/imageResize';
import { spring } from '@/lib/motion';
import { notify } from '@/lib/toast';
import { sendMessage } from '@/store/demoServer';
import { snippet } from './gif';

const MAX_FILES = 4;

type Pending = { key: string; file: File; url: string };

function replyLabel(body: string, hasAttachment: boolean) {
  return snippet(body.trim()) || (hasAttachment ? 'Attachment' : '');
}

export function Composer({
  conversationId,
  replyAuthor,
  disabledHint,
  registerAddFiles,
}: {
  conversationId: string;
  replyAuthor?: string;
  disabledHint?: string;
  /** The thread hands us a function so drag-and-drop over the whole thread can attach files. */
  registerAddFiles: (fn: (files: File[]) => void) => void;
}) {
  const draft = useChatStore((s) => s.drafts[conversationId] ?? '');
  const setDraft = useChatStore((s) => s.setDraft);
  const replyId = useChatStore((s) => s.replyingTo[conversationId] ?? null);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const replyMsg = useChatStore((s) => (replyId ? s.messages.find((m) => m.id === replyId) : undefined));

  const [text, setText] = useState(draft);
  const [pending, setPending] = useState<Pending[]>([]);
  const [sending, setSending] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  /** Typed but not yet saved to the store (the save is debounced). */
  const unsaved = useRef<string | null>(null);
  /** What the box holds now — a send that takes a while (a picture being shrunk) looks here for what was typed meanwhile. */
  const latest = useRef({ text, pending });
  latest.current = { text, pending };

  // New conversation → load its draft; focus the box.
  useEffect(() => {
    setText(useChatStore.getState().drafts[conversationId] ?? '');
    setPending((p) => {
      for (const x of p) URL.revokeObjectURL(x.url);
      return [];
    });
    taRef.current?.focus();
  }, [conversationId]);

  // Leaving the conversation (or the page) within the debounce window must not lose the last few keystrokes: save them now.
  useEffect(
    () => () => {
      window.clearTimeout(saveTimer.current);
      if (unsaved.current !== null) useChatStore.getState().setDraft(conversationId, unsaved.current);
      for (const x of latest.current.pending) URL.revokeObjectURL(x.url);
    },
    [conversationId],
  );

  const persistDraft = (value: string) => {
    window.clearTimeout(saveTimer.current);
    unsaved.current = value;
    saveTimer.current = window.setTimeout(() => {
      unsaved.current = null;
      setDraft(conversationId, value);
    }, 350);
  };

  const addFiles = useCallback((files: File[]) => {
    const ok: Pending[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
        notify.error('Unsupported file', `${file.name} isn’t an image or video.`);
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        notify.error(
          'File too large',
          `${file.name} is ${formatBytes(file.size)} — the limit is ${formatBytes(MAX_ATTACHMENT_BYTES)}. Try the Image tool to shrink it.`,
        );
        continue;
      }
      ok.push({ key: uid('p'), file, url: URL.createObjectURL(file) });
    }
    setPending((prev) => {
      const merged = [...prev, ...ok];
      if (merged.length > MAX_FILES) {
        notify.info(`Up to ${MAX_FILES} attachments per message`);
        for (const x of merged.slice(MAX_FILES)) URL.revokeObjectURL(x.url);
      }
      return merged.slice(0, MAX_FILES);
    });
    taRef.current?.focus();
  }, []);

  useEffect(() => registerAddFiles(addFiles), [registerAddFiles, addFiles]);

  const removePending = (key: string) =>
    setPending((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return p.filter((x) => x.key !== key);
    });

  const canSend = (text.trim().length > 0 || pending.length > 0) && !sending && text.length <= MAX_MESSAGE_LENGTH;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const attachments: Attachment[] = [];
      for (const p of pending) {
        const id = uid('att');
        const isVideo = p.file.type.startsWith('video/');
        // Pictures are stored shrunk (WebP, 1600 px, no metadata); animated GIFs as they are.
        let file = p.file;
        let dims: { width: number; height: number } | null = null;
        if (!isVideo) {
          try {
            const r = await resizeImage(p.file, CHAT_IMAGE_PRESET);
            file = r.file;
            if (r.width && r.height) dims = { width: r.width, height: r.height };
          } catch (err) {
            notify.error(`${p.file.name} wasn’t sent`, err instanceof ImageResizeError ? err.message : 'That image couldn’t be read.');
            continue;
          }
        }
        await putBlob(id, file);
        if (!isVideo && !dims) {
          dims = await createImageBitmap(file)
            .then((b) => {
              const d = { width: b.width, height: b.height };
              b.close();
              return d;
            })
            .catch(() => null);
        }
        attachments.push({ id, kind: isVideo ? 'video' : 'image', name: file.name, size: file.size, mime: file.type, ...dims });
      }
      if (pending.length > 0 && attachments.length === 0 && text.trim().length === 0) return;
      sendMessage({ conversationId, body: text, attachments, replyTo: replyId ?? undefined });
      for (const p of pending) URL.revokeObjectURL(p.url);
      setPending((cur) => cur.filter((x) => !pending.includes(x)));
      const rest = typedSince(text, latest.current.text);
      setText(rest);
      window.clearTimeout(saveTimer.current);
      unsaved.current = null;
      if (rest) setDraft(conversationId, rest);
    } catch {
      notify.error('Couldn’t send', 'Your browser blocked storing the attachment.');
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  };

  /** A GIF goes out at once as a message of its own; what you were typing stays in the box (and in the draft). */
  const sendGif = (url: string) => {
    sendMessage({ conversationId, body: url, replyTo: replyId ?? undefined });
    if (text) setDraft(conversationId, text);
    taRef.current?.focus();
  };

  return (
    <ComposerFrame
      value={text}
      onValueChange={(next) => {
        setText(next);
        persistDraft(next);
      }}
      onGif={sendGif}
      onSend={() => void send()}
      canSend={canSend}
      textareaRef={taRef}
      placeholder={disabledHint ?? 'Message…'}
      limit={MAX_MESSAGE_LENGTH}
      warnWithin={500}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !isImeEvent(e.nativeEvent)) {
          e.preventDefault();
          void send();
        } else if (e.key === 'Escape' && replyId) {
          e.preventDefault();
          setReplyingTo(conversationId, null);
        }
      }}
      onPaste={(e) => {
        const files = [...e.clipboardData.files];
        if (files.length) {
          e.preventDefault();
          addFiles(files);
        }
      }}
      above={
        <AnimatePresence initial={false}>
          {replyMsg && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={spring.soft}
              className="overflow-hidden"
            >
              <div className="mb-2 flex items-center gap-2 rounded-lg border-l-2 border-brand bg-muted/60 py-1.5 pl-3 pr-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-brand-text">Replying to {replyAuthor}</p>
                  <p className="truncate text-muted-foreground">{replyLabel(replyMsg.body, Boolean(replyMsg.attachments?.length))}</p>
                </div>
                <IconButton label="Cancel reply" size="icon-xs" tooltip={false} onClick={() => setReplyingTo(conversationId, null)}>
                  <X />
                </IconButton>
              </div>
            </motion.div>
          )}
          {pending.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={spring.soft}
              className="overflow-hidden"
            >
              <div className="mb-2 flex flex-wrap gap-2">
                {pending.map((p) => (
                  <motion.div
                    key={p.key}
                    layout
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="group relative size-16 overflow-hidden rounded-lg border bg-muted"
                  >
                    {p.file.type.startsWith('video/') ? (
                      <video src={p.url} className="size-full object-cover" muted />
                    ) : (
                      <img src={p.url} alt={p.file.name} className="size-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => removePending(p.key)}
                      aria-label={`Remove ${p.file.name}`}
                      className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      }
      tools={
        <>
          <IconButton label="Attach image or video (max 5 MB)" size="icon" className="shrink-0" onClick={() => fileRef.current?.click()}>
            <ImagePlus />
          </IconButton>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            multiple
            className="sr-only"
            aria-label="Attach files"
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </>
      }
      hint={
        <>
          <kbd className="font-mono">Enter</kbd> to send · <kbd className="font-mono">Shift+Enter</kbd> for a new line · images &amp; video up to 5 MB
        </>
      }
    />
  );
}
