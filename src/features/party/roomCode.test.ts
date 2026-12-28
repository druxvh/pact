import { describe, expect, it } from 'vitest';
import { findRoomCode, isValidRoomCode, normalizeRoomCode } from './roomCode';
import { extractRoomCode, inviteText } from './vibeparty/invite';

describe('room codes people make up themselves', () => {
  it('a long one that is cut right after a dash is still a valid code', () => {
    const code = normalizeRoomCode(`${'x'.repeat(31)} friends`);
    expect(code).toBe('x'.repeat(31));
    expect(isValidRoomCode(code)).toBe(true);
  });

  it('a code with many short words is found whole in an invite, never cut to another room', () => {
    const code = 'we-are-so-back-for-more-fun';
    expect(findRoomCode(inviteText(code, null))).toBe(code);
    expect(extractRoomCode(`room code: ${code}`)).toBe(code);
  });

  it('ordinary words after "room code:" are not a code', () => {
    expect(findRoomCode('room code: please send it')).toBeNull();
  });
});
