/**
 * Scene "Day Grid": today as 1,440 squares, one per minute, read like text from midnight. The minutes gone are solid, the hour you are in
 * burns (solid ink on bone, a glow of the accent on black), the minute you are in blinks between the accent and ink (a dark gap on black), and every
 * minute still to come is an outline. The first square of each hour is marked. Nothing else moves: no drift, no parallax, no weather.
 *
 * Technique. The whole grid is painted once a minute (a single path per colour: one `fill` or `stroke` each, ~1 ms) and left on the canvas;
 * a frame in between touches at most the one square that blinks, so the steady-state cost is a single `fillRect`. The canvas is half the
 * viewport in each direction and scaled up pixelated, so a one-pixel gap is a crisp 2px line like the UI's own frames. It runs at 4 fps (the
 * blink is 2 Hz on / off) and the shared loop stops by itself while the tab is hidden. Under reduced motion the engine draws one frame (the
 * square lit, never blinking) and then again every 30 s (`stillRefresh`), so the grid keeps today's time without anything moving.
 */
import { DAY_SQUARES, dayState } from '@/lib/dayClock';
import type { SceneFactory } from '../../types';
import { hourStart, pickLayout, squareOrigin } from './layout';
import { type DayGridColors, dayGridColors } from './palette';

/** CSS pixels per canvas pixel. */
export const DAYGRID_SCALE = 2;

export const create: SceneFactory = ({ ctx, options }) => {
  let W = 0;
  let H = 0;
  let layout = pickLayout(1, 1);
  let colors: DayGridColors = dayGridColors(1, options.accent);
  /** What the canvas shows, apart from the blink; '' = nothing yet (after a resize the canvas is blank). */
  let baked = '';
  /** Whether the current square is drawn bright (true) or blinked off (false); null = not drawn yet. */
  let lit: boolean | null = null;

  const side = () => layout.cell - layout.gap;

  const paintNow = (square: number, bright: boolean) => {
    const o = squareOrigin(layout, square);
    ctx.fillStyle = bright ? colors.now : colors.off;
    ctx.fillRect(o.x, o.y, side(), side());
  };

  const bake = (square: number) => {
    colors = dayGridColors(options.dark, options.accent);
    const s = side();
    const hs = hourStart(square);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, H);

    // the minutes that are over: solid
    ctx.fillStyle = colors.past;
    ctx.beginPath();
    for (let i = 0; i < hs; i++) {
      const o = squareOrigin(layout, i);
      ctx.rect(o.x, o.y, s, s);
    }
    ctx.fill();

    // the hour in progress
    ctx.fillStyle = colors.burn;
    ctx.beginPath();
    for (let i = hs; i < square; i++) {
      const o = squareOrigin(layout, i);
      ctx.rect(o.x, o.y, s, s);
    }
    ctx.fill();

    // what is still to come: outlines, one stroke (half-pixel offsets keep every line a crisp pixel)
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.future;
    ctx.beginPath();
    for (let i = square + 1; i < DAY_SQUARES; i++) {
      const o = squareOrigin(layout, i);
      ctx.rect(o.x + 0.5, o.y + 0.5, s - 1, s - 1);
    }
    ctx.stroke();

    // the hour marks: a small pip in the first square of every hour, in the squares that are over and in the ones still to come alike
    const pip = s >= 6 ? Math.max(2, Math.round(s / 3)) : s;
    const inset = Math.floor((s - pip) / 2);
    ctx.fillStyle = colors.tick;
    ctx.beginPath();
    for (let i = 0; i < DAY_SQUARES; i += 60) {
      if (i >= hs && i <= square) continue; // the hour in progress is burning, not marked
      const o = squareOrigin(layout, i);
      ctx.rect(o.x + inset, o.y + inset, pip, pip);
    }
    ctx.fill();

    paintNow(square, true);
    lit = true;
  };

  return {
    fps: 4,
    stillTime: 0,
    stillRefresh: 30_000,
    size: (vw, vh) => ({ w: Math.max(8, Math.ceil(vw / DAYGRID_SCALE)), h: Math.max(8, Math.ceil(vh / DAYGRID_SCALE)), smooth: false }),
    resize(w, h) {
      W = w;
      H = h;
      layout = pickLayout(w, h);
      baked = '';
      lit = null;
    },
    frame(t) {
      if (W === 0) return;
      const day = dayState();
      // `dark` eases between 0 and 1 when the theme flips: re-bake a few times as it moves, once more when it has landed (the page's own colour,
      // not one a hair short of it), then never again
      const shade = options.dark <= 0 || options.dark >= 1 ? `=${options.dark}` : Math.round(options.dark * 16);
      const key = `${W}x${H}|${day.square}|${shade}|${options.accent}`;
      if (key !== baked) {
        bake(day.square);
        baked = key;
      }
      const bright = options.still || Math.floor(t * 2) % 2 === 0;
      if (bright !== lit) {
        paintNow(day.square, bright);
        lit = bright;
      }
    },
    dispose() {
      baked = '';
      lit = null;
    },
  };
};
