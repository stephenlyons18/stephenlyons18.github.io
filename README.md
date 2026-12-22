# stephenlyons.dev

Stephen Lyons' cybersecurity portfolio: a working in-browser terminal painted onto an **ANSI-art graffiti wall**.

**Live:** [stephenlyons.dev](https://stephenlyons.dev)

## Stack

- **Astro 7** static site (`astro-portfolio/`), deployed to GitHub Pages from the `build` branch
- A **React 19** island only where interaction needs it: the **d3-force** skill graph. The project lightbox is a native `<dialog>`
- Vanilla TypeScript (bundled with esbuild) for site interactivity and the terminal
- Build-time ANSI/ASCII art: wildstyle and bubble pieces (titles and original pieces painted in the wall's whitespace) with ink outlines, 3D shading and paint drips, zero runtime JS
- Pixel type, self-hosted and subset (~22 KB): **Press Start 2P** for display, **Departure Mono** for body. A tiny JetBrains Mono subset sets the art's cells
- Play, all compositor-only: paint drips that pour out of cards and dividers on hover, cards that tilt toward the cursor, art you can grab and fling (on Motion springs), and pixel-wipe page transitions. All of it stops under reduced motion
- **Spray paint**: tap the can in the bottom-right corner (or press **P**) and paint over the site in its own
  ANSI style: dithered `░▒▓█` spray, real graffiti cap styles (needle, skinny, soft, fat, jumbo, chisel,
  splatter, block pen), theme or custom colours, paint that layers over paint, and drips that run when you hold the
  can still. Paint fades by default, or keep it for the visit. In paint mode the
  cursor is a hollow ring the size of the spray (**Shift + scroll** resizes it); on touch, one finger sprays and two
  scroll. Off under reduced motion
- **Canvas** (`/canvas/`): from the paint menu, dissolve into a full-screen canvas and paint a pixel-art graffiti spot (a brick wall,
  cracked concrete, a freight boxcar, a subway car, a storm channel or a roll-down gate) in the theme's colours.
  The art is kept per spot until you clear it, and **Export PNG** saves it as a crisp image
- A pixel-block scroll progress strip, and on touch screens a grip on the right edge to drag through long pages
- SEO and AI-search ready, all generated from the typed data:
  - canonical URLs, Open Graph/Twitter cards, and an OG image drawn from the ANSI art;
  - JSON-LD (Person, WebSite, ProfilePage, project ItemList);
  - `sitemap.xml`, `robots.txt`, and `llms.txt` / `llms-full.txt`.
- A security policy: [`SECURITY.md`](SECURITY.md) and an RFC 9116 `/.well-known/security.txt`, both pointing at GitHub's private vulnerability reporting
- A security and performance audit against the OWASP Top 10:2025, with live checks: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md)
- A Content-Security-Policy on every page (a meta tag with a hash for each inline script and style, added at build time), so injected scripts don't run
- An **accessibility menu** in the header (heading style: bubble, wildstyle or plain; colours; reduce motion, readable font, larger text, high contrast, hide texture), applied before first paint
- Tests: **Vitest** (data integrity, generators) and **Playwright** (desktop, laptop, mobile)

## Pages

| Route       | What's there                                                                 |
| ----------- | ---------------------------------------------------------------------------- |
| `/`         | Hero piece, interactive terminal, featured projects, capabilities            |
| `/about`    | Bio, work history, interactive skill graph / list, education                 |
| `/projects` | Project write-ups with photo galleries                                       |
| `/contact`  | `mailto:` contact form and profiles                                          |
| `/canvas`   | Spray paint a graffiti spot and export it (from the paint menu, not the nav) |
| `/404`      | ANSI error piece                                                             |

## The terminal

Press **Ctrl+K** / **⌘K** (or the `>_` button) on any page; the homepage hero terminal is live too.

`help` · `whoami` · `ls pages` · `cd <page>` · `skills` · `projects` · `experience` · `education` · `contact` ·
`theme <burner|mint|defcon|sunset|phosphor>` · `style <bubble|wildstyle|plain>` · `matrix` · `clear` · `exit` · and `sudo`, if you must. Tab completes and
↑/↓ walks history.

## Spray paint

The can in the bottom-right corner (or **P**) switches paint mode on; **Esc**, **P** or the can again switch it off.
The sliders button beside it opens the menu: colour (the theme's palette, a colour wheel or a hex), cap, width
(each cap's real line width, like distance from the wall), drips (off / some / lots), flow (thick / normal /
thin paint), keep paint, and clear. Drips taper as they run and pick up wet paint on the way. Paint builds up:
one pass is a light coat, and holding on (or going over it again) deepens it through a second coat to the colour
picked, in about a quarter of a second with the default cap and well before it runs on **Some**. Each cap builds at
its own rate: a needle, chisel or splatter lands rich almost at once, a fat cap's wider mist takes longer, and the
block pen is opaque straight away.
**Shift + scroll** or **[ ]** change the width; the chisel's nib turns with the menu's dial, **Alt + scroll** or
**Shift + [ ]** (or a pen's barrel rotation). A pen's pressure sets the flow. On touch, one finger
sprays and two fingers scroll; with paint off, nothing you do paints.
**Ctrl + Z** (Cmd + Z) undoes one stroke at a time, drips and all, and **Ctrl + Shift + Z** or **Ctrl + Y**
redoes; **Clear** can be undone too. The undo button beside the kit (and in the canvas bar) does the same by
tap. Undo is for the visit; a text field keeps its own Ctrl + Z.

**Open canvas** (in the menu) goes to the canvas page, `/canvas/`, the page dissolving into it in ordered dither,
coarse to fine (no animation under reduced motion). The canvas paints a graffiti spot: pick the spot, its wear (fresh / worn /
wrecked) and a new variant from **Spot**; the paint menu works the same inside it; paint is kept per spot (in
localStorage, gzipped) until you clear it; **Export PNG** downloads the spot and your paint at 4 px per dither dot.
**Zoom** up to 800%: the **scroll wheel**, **+** and **−** zoom toward the pointer and **0** fits; **Space +
drag**, the middle button or a sideways trackpad scroll moves around, and so do the arrow keys when zoomed. The zoom bar (−, slider, +, Fit)
and a map of the whole canvas sit bottom right: drag on the map to move the view. On a phone one finger sprays,
two fingers pinch to zoom and move, and the bar and map work by tap. Ctrl + scroll is still the browser's zoom,
Shift + scroll the width. Zoom is only a view: paint lands under the pointer at any zoom, and the cells, the kept
paint and the export never change with it.
✕ goes back to the page you came from. The header's **Colours** and **Accessibility** menus work there as
everywhere, and the spot re-colours with the theme. Under reduced motion the spot still shows and exports, and
the page says how to turn painting back on.
Paint feels the spot: it sticks less in mortar, cracks and grooves, porous masonry soaks it (fewer, shorter
drips than on a train, and it takes longer to build up), runs slow on the channel's slope and end at its water, and a can held down for long cools,
weakens and sputters until you let go for a moment.

## Develop

Requires Node ≥ 22.23.4 and pnpm (version pinned in `package.json` → `corepack enable`).

```bash
cd astro-portfolio
pnpm install
pnpm dev            # http://localhost:4321
pnpm test           # unit tests
pnpm lint           # Oxlint
pnpm typecheck      # astro sync + tsc --noEmit
pnpm build          # → dist/
pnpm e2e            # Playwright against the build (run `pnpm exec playwright install chromium` once)
pnpm format         # Prettier
```

## CI/CD

| Workflow           | When                              | What                                                        |
| ------------------ | --------------------------------- | ----------------------------------------------------------- |
| `ci.yml`           | PRs to `main`                     | audit (high fails), lint, typecheck, unit tests, format check, build, e2e on 3 devices (cached) |
| `deploy.yml`       | push to `main`                    | build and publish `dist/` to the `build` branch (with rollback) |
| `health-check.yml` | after deploy                      | probe every live page                                       |
| `trufflehog.yml`   | after deploy                      | secret-scan `main` and `build` history                      |

Contributor/agent guide: [`CLAUDE.md`](CLAUDE.md). Visual language: [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md).

## License

© 2026 Stephen Lyons. All rights reserved. JetBrains Mono is used under the SIL Open Font License 1.1.
