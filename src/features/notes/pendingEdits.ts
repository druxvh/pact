/**
 * Text that is still in the editor. It is saved a moment after the last keystroke, and until then the store holds the version from before it —
 * so another device's version arriving in that moment would be merged as if nothing had been edited here, and then be overwritten by the save.
 * The editor registers its save here, and sync has it run before it merges: the edit is in the store first, and both versions are kept.
 */
const savers = new Set<() => void>();

/** `save` runs right before another device's changes are merged. Returns the remover. */
export function onBeforeRemoteMerge(save: () => void): () => void {
  savers.add(save);
  return () => savers.delete(save);
}

export function savePendingEdits(): void {
  for (const save of savers) save();
}
