import { DEMO_DIRECTORY } from '@/store/useUserStore';
import type { Conversation } from './types';

/**
 * The friends in Direct messages (Alex, Jordan, Sam, Riley and chats with them) are a simulation that lives on this device: they answer with canned
 * lines and nothing reaches another person. Real conversation is Communities and the private replies about notes and songs. Everything that shows
 * one of these friends says so, in the same small tag, so nobody mistakes them for people (and a store reviewer does not either).
 */
const SAMPLE_IDS: ReadonlySet<string> = new Set(DEMO_DIRECTORY.map((p) => p.id));

export const isSamplePerson = (id: string | null | undefined): boolean => id != null && SAMPLE_IDS.has(id);

/** A chat is a sample when everyone in it other than you is one (a group of only simulated friends). */
export function isSampleConversation(c: Pick<Conversation, 'participantIds'>, meId: string): boolean {
  const others = c.participantIds.filter((id) => id !== meId);
  return others.length > 0 && others.every(isSamplePerson);
}

/** The small "Sample" tag. */
export function SampleTag({ className }: { className?: string }) {
  return (
    <span
      title="A simulated friend: replies are made up on your device and nothing is sent to anyone."
      className={`inline-flex h-4 shrink-0 items-center rounded-sm border px-1 align-middle text-[9.5px] font-medium uppercase leading-none tracking-wide text-subtle-foreground ${className ?? ''}`}
    >
      Sample
    </span>
  );
}
