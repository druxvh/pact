/** The still pictures made by scripts/capture/shots.ts: `home-<style>-<theme>` (1440 × 848) and `tool-<id>-<theme>` (960 × 651). */
export type StyleId = 'default' | 'dotmatrix' | 'ultramarine' | 'dusk' | 'grind' | 'petal' | 'stark';

export const shot = (name: string, big = false): string => `/shots/${name}${big ? '@2x' : ''}.avif`;
export const shotFallback = (name: string): string => `/shots/${name}.webp`;

/** Decodes a picture for a canvas, at exactly the size asked for. AVIF first, WebP where that fails. */
export async function bitmap(name: string, w: number, h: number): Promise<ImageBitmap> {
  const get = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const b = await createImageBitmap(await r.blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none' });
    if (b.width === w && b.height === h) return b;
    // a browser that ignored the size: scale it by hand
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(b, 0, 0, w, h);
    b.close();
    return createImageBitmap(c);
  };
  try {
    return await get(shot(name));
  } catch {
    return get(shotFallback(name));
  }
}
