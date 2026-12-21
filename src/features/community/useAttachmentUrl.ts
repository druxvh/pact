import { useCallback, useEffect, useRef, useState } from 'react';
import { useOnlineEpoch } from '@/lib/offlineHooks';
import { getCommunityApi } from './useCommunityStore';

/** An address that failed again this soon after a new one was asked for is not an expired address: give up instead of asking in a loop. */
export const FRESH_URL_GAP_MS = 60_000;

type State = { url: string | null; failed: boolean };

export type AttachmentUrl = State & {
  /**
   * The picture or video failed to load at `url`. Asks for a new address (they expire an hour after being made, and a tab can stay open
   * for days) and returns true; false means this is not worth another try — the caller shows its fallback.
   */
  onMediaError(): boolean;
};

/** A member-only file's temporary address, renewed when the one in use has expired, and asked for again when the connection comes back. */
export function useAttachmentUrl(path: string): AttachmentUrl {
  const [state, setState] = useState<State>({ url: null, failed: false });
  const epoch = useOnlineEpoch();
  /** Which file the answers in flight are for — an answer for a file that is no longer shown is dropped. */
  const current = useRef(path);
  const freshAt = useRef(0);
  const asking = useRef(false);
  const seenEpoch = useRef(epoch);
  const latest = useRef(state);
  latest.current = state;

  const request = useCallback((file: string, fresh: boolean) => {
    asking.current = true;
    if (fresh) freshAt.current = Date.now();
    getCommunityApi()
      .attachmentUrl(file, fresh ? { fresh: true } : undefined)
      .catch(() => null)
      .then((url) => {
        if (current.current !== file) return;
        asking.current = false;
        // (a failed renewal keeps the old address: the picture's own fallback decides what to show, and a reconnect asks again)
        setState((s) => (url ? { url, failed: false } : { url: fresh ? s.url : null, failed: true }));
      });
  }, []);

  useEffect(() => {
    current.current = path;
    freshAt.current = 0;
    asking.current = false;
    setState({ url: null, failed: false });
    request(path, false);
    return () => {
      current.current = '';
    };
  }, [path, request]);

  // The connection came back: a file that could not be had (or whose renewal failed) gets another try, with a new address.
  useEffect(() => {
    if (seenEpoch.current === epoch) return;
    seenEpoch.current = epoch;
    if (!latest.current.failed) return;
    setState({ url: null, failed: false });
    request(current.current, true);
  }, [epoch, request]);

  const onMediaError = useCallback((): boolean => {
    if (asking.current) return true; // a new address is already on its way
    if (Date.now() - freshAt.current < FRESH_URL_GAP_MS) return false;
    request(path, true);
    return true;
  }, [path, request]);

  return { ...state, onMediaError };
}
