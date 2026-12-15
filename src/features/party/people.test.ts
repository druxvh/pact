import { describe, expect, it } from 'vitest';
import { describeMembers, watching } from './people';

const names = (...n: string[]) => n.map((name) => ({ name }));

describe('who is in a party, in words', () => {
  it('names everyone when there are few, and counts the rest when there are many', () => {
    expect(describeMembers([])).toBe('Nobody yet');
    expect(describeMembers(names('Alex'))).toBe('Alex');
    expect(describeMembers(names('Alex', 'Sam'))).toBe('Alex and Sam');
    expect(describeMembers(names('Alex', 'Sam', 'Riley'))).toBe('Alex, Sam and Riley');
    expect(describeMembers(names('Alex', 'Sam', 'Riley', 'Dana'))).toBe('Alex, Sam, Riley and 1 other');
    expect(describeMembers(names('Alex', 'Sam', 'Riley', 'Dana', 'Eli'))).toBe('Alex, Sam, Riley and 2 others');
    expect(describeMembers(names('Alex', 'Sam', 'Riley', 'Dana'), 2)).toBe('Alex, Sam and 2 others');
  });

  it('counts watchers', () => {
    expect(watching(1)).toBe('1 watching');
    expect(watching(12)).toBe('12 watching');
  });
});
