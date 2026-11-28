import { isUserId } from '@/features/nowplaying/api';
import { useAuthStore } from '@/store/useAuthStore';
import type { SafetyApi } from './api';
import { safetyApiFor } from './supabaseApi';
import { SafetyError } from './types';

/** Test / dev-harness override. Production never sets this. */
let override: SafetyApi | null = null;
export const setSafetyApiForTesting = (api: SafetyApi | null) => {
  override = api;
};

/** The data layer for whoever is signed in, or null for a guest (a guest can't report and has no account to delete). */
export function getSafetyApi(): SafetyApi | null {
  if (override) return override;
  const user = useAuthStore.getState().user;
  return user ? safetyApiFor(user.id) : null;
}

/** Like `getSafetyApi`, but rejects when there is no account. */
export function requireSafetyApi(): SafetyApi {
  const api = getSafetyApi();
  if (!api) throw new SafetyError('not_signed_in');
  return api;
}

/**
 * Can this thing be reported by the person using the app right now? Not by a guest, not by the one it belongs to, and only things that
 * are real (a simulated demo friend has an id like `alex`, which no server knows). Not a hook: for code that runs outside React.
 */
export function canReport(target: { target: string; ownerId?: string | null }): boolean {
  const state = useAuthStore.getState();
  const me = state.status === 'signedIn' ? (state.user?.id ?? null) : null;
  if (!me || !target.target || !isUserId(target.target)) return false;
  if (target.ownerId && target.ownerId.toLowerCase() === me.toLowerCase()) return false;
  if (target.ownerId !== undefined && target.ownerId !== null && !isUserId(target.ownerId)) return false;
  return true;
}

/** Hook form of `canReport`: re-renders on sign-in / sign-out. */
export function useCanReport(target: { target: string; ownerId?: string | null }): boolean {
  const me = useAuthStore((s) => (s.status === 'signedIn' ? (s.user?.id ?? null) : null));
  void me; // subscribes this component to sign-in changes; `canReport` reads the same store
  return canReport(target);
}
