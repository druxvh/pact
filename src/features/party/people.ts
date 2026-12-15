/** Small, pure helpers for how VibeParty shows people. */

/** "Alex", "Alex and Sam", "Alex, Sam and Riley", "Alex, Sam, Riley and 2 others" — the names of who is in a party. */
export function describeMembers(members: ReadonlyArray<{ name: string }>, max = 3): string {
  const names = members.map((m) => m.name);
  if (names.length === 0) return 'Nobody yet';
  if (names.length === 1) return names[0] ?? '';
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`;
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** "3 watching" / "1 watching". */
export const watching = (n: number): string => `${n} watching`;
