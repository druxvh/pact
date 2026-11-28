/**
 * What is wrong with the video wallpaper right now, if anything. The wallpaper layer reports it, Settings shows it (once, as a line of
 * text under the wallpaper — not a toast, which would come back on every new tab). Not persisted: it is re-found each time a page opens.
 */
import { create } from 'zustand';

export type VideoProblem = 'missing' | 'unplayable';

export const VIDEO_PROBLEM_TEXT: Record<VideoProblem, string> = {
  unplayable: 'This video couldn’t be played here, so its still frame is shown instead. Choose another file; an H.264 mp4 or a webm is the safest.',
  missing: 'The video file isn’t on this device any more (videos are never part of a backup). Choose it again, or pick another wallpaper.',
};

/** The short form for the one-line summary in Settings. */
export const VIDEO_PROBLEM_SHORT: Record<VideoProblem, string> = {
  unplayable: 'can’t play here, showing its poster',
  missing: 'file not found on this device',
};

export const useVideoWallpaperStatus = create<{ problem: VideoProblem | null; report: (p: VideoProblem) => void; clear: () => void }>((set) => ({
  problem: null,
  report: (problem) => set((s) => (s.problem === problem ? s : { problem })),
  clear: () => set((s) => (s.problem === null ? s : { problem: null })),
}));
