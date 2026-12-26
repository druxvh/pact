# pact's landing page

One page, built with Next.js 16, React 19, GSAP and Lenis. It is a browser: every section is a tab, and scrolling opens the next one.

```bash
cd site
bun install
bun run dev        # http://localhost:3020
bun run build && bun run start
```

It has its own `package.json` and lockfile, but it runs pact's real code straight from `../src` (the animated wallpapers, the search-bar effects, the answer
engine), so it needs the whole repository around it. It does not need the extension's own `node_modules`.

## Before it goes live

| What | Where |
| --- | --- |
| Store links | `lib/site.ts`, or `NEXT_PUBLIC_CHROME_URL`, `NEXT_PUBLIC_EDGE_URL`, `NEXT_PUBLIC_FIREFOX_URL`. While one is empty its button leads to the list of stores on the last screen, which says "Listing opens soon". |
| The page's own address | `NEXT_PUBLIC_SITE_URL` (link previews, `sitemap.xml`, the "Send it to my laptop" button on phones) |
| Privacy, terms, guidelines | The footer links to the files on GitHub (`lib/site.ts`). They still have `TODO(owner)` marks in them. |

On Vercel: set *Root Directory* to `site` and leave "Include files outside the root directory" on. Every page is static, so any static-friendly Next.js host will do.

## What is where

- `lib/tabs.ts` the tabs, in order · `lib/stage.ts` pinning, the strip's numbers, in-page links, keyboard focus · `lib/scene.ts` one tab's scroll choreography
- `components/<tab>/` each tab, with its own stylesheet · `components/shell/` the strip · `components/ui/` the install button, clips, pictures
- `lib/facts.ts` what the page claims about pact. `scripts/site/facts.test.ts` (run by the repository's `bun run test`) compares it with the extension: the
  tools, the styles, the effects, the browser versions, and **what works without an account**.
- `lib/prefs.ts` light and dark, and motion on or off. Both follow the system until someone uses the switch. With motion off, or on a very short window, the page is
  an ordinary long page: nothing pins, nothing moves by itself.

Without WebGL the wall and the dot board fall back to a still picture and ordinary letters.

## The pictures and clips

They are the real app, photographed: `scripts/capture/harness.tsx` fills it with a made-up friend group (no backend, nothing real), and Puppeteer's headless Chrome
takes the pictures. Clips are recorded one frame at a time on a clock the script controls (`vtime.js`) and turned into MP4 by macOS's own encoder
(`encode.swift`), so making clips needs a Mac.

```bash
bunx vite --config site/scripts/capture/vite.config.ts    # from the repository root; leave it running

cd site
bun scripts/capture/shots.ts              # public/shots: Home in every style, every tool (ONLY=qr,home-dusk for a few)
bun scripts/capture/films.ts all          # public/clips (or: films.ts home dark)
bun scripts/capture/share.ts              # app/opengraph-image.jpg and app/apple-icon.png (needs `bun run dev`)
```

Take them again when pact's look changes.

## Other people's work

GSAP is under GreenSock's free "standard" licence, Lenis under MIT, the fonts (Mona Sans, Doto, Big Shoulders Stencil, Nunito, Fraunces, Oswald) under the SIL Open
Font License. The Chrome and Firefox marks come from Simple Icons (CC0) and belong to their owners. The bust is from a public-domain picture; see
`src/features/stylewall/credits.ts`. The rooftop cat is drawn in code (`components/watch/film.ts`).
