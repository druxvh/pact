import { describe, expect, it, vi } from 'vitest';
import { scrollDelta, scrollToElement } from './scroll';

const box = { top: 100, bottom: 500, height: 400 };
const at = (top: number, height = 50) => ({ top, bottom: top + height, height });

describe('scrollDelta', () => {
  it('start: brings the element to the top of the container (minus an offset)', () => {
    expect(scrollDelta('start', at(400), box)).toBe(300);
    expect(scrollDelta('start', at(400), box, 16)).toBe(284);
    expect(scrollDelta('start', at(60), box)).toBe(-40);
  });
  it('center: centres it', () => {
    expect(scrollDelta('center', at(400), box)).toBe(125);
  });
  it('nearest: does nothing when it is already visible, otherwise the shortest move', () => {
    expect(scrollDelta('nearest', at(200), box)).toBe(0);
    expect(scrollDelta('nearest', at(480), box)).toBe(30);
    expect(scrollDelta('nearest', at(60), box)).toBe(-40);
  });
});

describe('smooth scrolling follows Settings → Animations', () => {
  const behavior = (motion: string | undefined, osReduced: boolean) => {
    const root = document.documentElement;
    if (motion) root.dataset.motion = motion;
    else delete root.dataset.motion;
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: osReduced } as MediaQueryList);
    const box = document.createElement('div');
    const row = document.createElement('p');
    box.append(row);
    document.body.append(box);
    box.style.overflowY = 'auto';
    Object.defineProperties(box, { scrollHeight: { value: 900 }, clientHeight: { value: 100 } });
    row.getBoundingClientRect = () => ({ top: 400, bottom: 420, height: 20 }) as DOMRect;
    const scrollTo = vi.fn();
    box.scrollTo = scrollTo as never;
    scrollToElement(row, { block: 'start', behavior: 'smooth' });
    box.remove();
    delete root.dataset.motion;
    vi.restoreAllMocks();
    return (scrollTo.mock.calls[0] as [ScrollToOptions])[0].behavior;
  };
  it('"Reduced" jumps, "Full" glides whatever the system asks, "System" follows the system', () => {
    expect(behavior('reduced', false)).toBe('auto');
    expect(behavior('full', true)).toBe('smooth');
    expect([behavior('system', true), behavior('system', false), behavior(undefined, true)]).toEqual(['auto', 'smooth', 'auto']);
  });
});
