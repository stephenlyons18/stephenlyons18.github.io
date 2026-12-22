# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**stephenlyons.dev**: Stephen Lyons' personal cybersecurity portfolio. A static **Astro 7** site with one
**React 19** island (the **d3-force** skill graph; nothing else needs React) and two
vanilla-TS bundles (site interactivity + a working in-browser **terminal**). Deployed to GitHub Pages from the
`build` branch. The look is **ANSI/ASCII art crossed with NY/SF/LA graffiti** (wildstyle, bubble letters,
pixel drips, 3D block shading) layered over a terminal that still really works.

All site code lives in `astro-portfolio/`. The pre-Astro site is archived on the `archive/old-html` branch (never
merged, never edited; don't port work into it).

One developer (**stephenlyons18**), any number of agents. There are no lock files, no "players" and no
hand-offs. The board and PRs are the coordination layer.

## Docs, in precedence order

| Source                                        | Authority                                                                                                                                                                    |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/ART_DIRECTION.md`                       | **The look.** Palette, glyph rules, reference pieces, and what art may never do. Outranks any prose here about style.                                                        |
| The [portfolio board][board] + its PRs        | **The work list.** One card per work item; the card body (draft) or PR body is its spec. See *Tracking work*.                                                                |
| `CLAUDE.md` (this file)                       | How to work: workflow, toolchain, testing bar, non-negotiables.                                                                                                              |
| `.github/copilot-instructions.md`             | A pointer back here for Copilot. Keep it short; if it disagrees with this file, this file wins and you fix the pointer.                                                     |
| `README.md`                                   | Public-facing overview. Update it when commands, pages or features change.                                                                                                   |

[board]: https://github.com/users/stephenlyons18/projects/2

## Branches

- `main`: release. A push to `main` builds and deploys to the `build` branch (GitHub Pages serves `build`). A
  ruleset (R63) blocks direct pushes, force-pushes and deletion, and needs a PR whose **Test, build, e2e** check
  passed, with no bypass. CI skips PRs that touch neither `astro-portfolio/` nor workflows, so for one of those
  run `gh workflow run ci.yml --ref <head-branch>` to put the check on its head commit.
- `dev`: integration. Default base for normal work.
- `epic/<name>`: an **epic branch**, cut from `dev` for a group of related items. **Open now:** none.
  The last one, `epic/polish-v2` (R109–R121 and R91: site audit, readability, layout and motion), merged into `dev`.
  While an epic exists, work-item branches are cut from
  it and PR into it. When the epic is done, it PRs into `dev` as one grouped PR (that's where the user signs off),
  and the branch is deleted after merge. With no epic open, items branch from and PR into `dev`.
- Archive and media branches are never merged: `archive/old-html` (the pre-Astro site), `pr-media` (PR screenshots).
- Work-item branches: `<feat|fix|chore|docs|perf|test>/R<n>-<slug>`, one per board item (or a tight cluster).

## Tracking work: the board, PRs, and (security-only) issues

The repo is **public**, so development is not tracked in public issues. Instead:

- **Work items are draft items on the private board.** Their titles keep ids (`R7 — …`) so branches, commits and
  PRs stay greppable. New ids: `tools/board.sh next-id`.
- **A PR fulfils an item.** When the PR opens, `tools/board.sh link R<n> <pr#>` adds the PR to the board (In
  review), copies Priority/Size, and archives the draft. From then on the **PR is the card**, so put the spec and the
  verified/inferred report in its body.
- **Repo issues are only for security findings**: Dependabot / code scanning / secret scanning / `pnpm audit` /
  anything with a vulnerability angle. Label `security`, then `tools/board.sh add-issue <#>`. Fixing PRs say `Fixes #N`.
  Closing keywords only fire on the default branch (`main`), so **close the issue by hand** (`gh issue close
  <#> -c "Fixed in #PR"`) when the fixing PR merges into the epic branch or `dev`.
- **A finding that is still exploitable or still exposed** (a live secret, an open misconfiguration) starts as a
  private board draft, not a public issue, so the issue doesn't advertise it. Open the issue once it's fixed, if
  at all, and keep secret values, key hashes and exact locations out of every card, PR and issue.
- Dependabot PRs land on the board by themselves. `.github/dependabot.yml` asks for security updates only, grouped
  per ecosystem (version updates are off). Supersede them with a real upgrade PR and close them with a comment.

| Column      | Means                                                                              |
| ----------- | ---------------------------------------------------------------------------------- |
| Backlog     | Needs a decision (title says so), blocked, or not scoped yet.                      |
| Ready       | Scoped and unblocked; take it.                                                     |
| In progress | A branch exists; the item's `> **State …` line says what's done and what's left.   |
| In review   | PR open (waiting on local checks, CI for PRs into `main`, or the user's sign-off). |
| Done        | Merged into the epic/integration branch.                                           |

`tools/board.sh` wraps every gh call (needs `gh auth refresh -s project`): `list [column]`, `show <item>`,
`new <column> <P0|P1|P2> <XS..XL> <title> [body-file]`, `move`, `state <item> <column> <text>`, `link`,
`add-issue`, `next-id`. `<item>` is an id (`R7`), `#<n>` for a PR/issue, or a `PVTI_…` id. It spends one small
GraphQL query per call, so don't loop it. If gh hits a rate limit, keep coding and do the card moves after
`gh api rate_limit` resets.

**Session start:** `tools/board.sh list`, then take the item the user names (otherwise the top **Ready** P0).
`tools/board.sh show R<n>` and read the whole body. Then `git switch -c <type>/R<n>-<slug> origin/dev` (or
`origin/epic/<name>` while an epic is open), `git push -u origin HEAD`, and `tools/board.sh state R<n> "In progress"
"<plan>"`.

**During:** found more work? `tools/board.sh new Backlog …`. Don't grow the branch silently. Keep the State
line true when you stop mid-item.

**Finishing:** meet *Done means* (bottom), push, then `gh pr create --base dev` (or the open epic branch) with the board id in the
title, the spec, and a **Verified by running / Inferred** report with screenshots or videos attached (never
committed). Then `tools/board.sh link R<n> <pr#>`. Once the bar is met locally, merge your own PR:
`gh pr merge <#> --merge --delete-branch`, then `tools/board.sh move '#<pr>' Done`. **Exception:** visual /
art-direction PRs wait for the user's sign-off on the screenshots unless the user said to go ahead. Inside an
epic, item PRs (screenshots attached) merge into the epic branch so the grouped PR shows the whole change, and the
**grouped epic → `dev` PR** is the one that waits for the sign-off.

**CI runs only on PRs into `main`** (the release gate), and deploy builds once per merge to `main`. PRs into
`dev` or an epic branch trigger no Actions, which saves the user's minutes. Your local run of the full bar *is* the check
for them, so paste its results into the PR's report. Never add `dev`/epic/push triggers back to a workflow
that builds or tests.

## Toolchain

Node ≥ 22.23.4, which Astro 7 requires (CI uses the latest 22; newer works locally), **pnpm** (version pinned by `packageManager`; use `corepack
enable` or a matching global pnpm), `gh` with `repo`, `workflow` and `project` scopes. Never use npm or yarn
here, and never commit a `package-lock.json`. Install scripts are allow-listed in `pnpm-workspace.yaml`
(`onlyBuiltDependencies`, with `strictDepBuilds` failing the install on an unlisted one), which also holds security
`overrides` (each names its parent and advisories; drop it once the parent ships the fix) and the supply-chain policy:
a version must be a day old (`minimumReleaseAge`), keep its provenance (`trustPolicy: no-downgrade`), and come from
the registry unless it's a direct dependency (`blockExoticSubdeps`).

Playwright needs Chromium: `pnpm exec playwright install chromium`. On a Linux/WSL box without sudo, Chromium
can fail with `libnspr4.so`/`libnss3.so` missing. Unpack those `.deb`s to a local dir and export
`LD_LIBRARY_PATH`. Keep the machine-specific path in your memory file, not here.

## Commands and the testing bar (all from `astro-portfolio/`)

All of these are cheap, so run them. Don't hand back unverified work.

```bash
pnpm install --frozen-lockfile  # ~5s
pnpm test           # Vitest unit tests, <1s. Data integrity + build-time art generators.
pnpm lint           # Oxlint (.oxlintrc.json), warnings fail. A disable comment names its rule and says why.
pnpm typecheck      # astro sync (Astro's generated types), then tsc --noEmit over every .ts/.tsx (astro check doesn't support TypeScript 7 yet).
pnpm build          # ~4s. esbuild scripts → astro build → postbuild.mjs (relative paths, CSP meta)
pnpm e2e            # Playwright vs the built site, 3 device projects (desktop/laptop/mobile). Build first.
pnpm format         # Prettier (config: .prettierrc.json). CI runs format:check.
pnpm shots          # full-page screenshots of every page + interaction videos, 3 devices → test-results/
pnpm dev            # http://localhost:4321
pnpm preview        # serve dist/
```

- **Unit tests** (`src/**/*.test.ts`) cover every data file in `src/data/` and every pure generator in
  `src/lib/`. Add tests for any new data file or generator.
- **E2E** (`e2e/*.spec.ts`) runs at desktop 1920×1080, laptop 1366×768 and mobile 390×844 (touch). It covers: no console errors or failed requests, no horizontal overflow, nav and mobile menu,
  terminal, and skill-graph hover/tap cards anchored to their element. A UI change isn't done until it passes at
  all three.
- **See it, don't assume it.** For any visual change, run `pnpm shots` (or take targeted screenshots) at all
  three viewports, plus a short video for interactions or animation, and look at them before saying it works.
  Media never goes on a code branch (`test-results/` is ignored). To embed it in a PR, downscale it (JPEG ≤ 1000px
  wide, H.264 MP4) and commit it to the orphan **`pr-media`** branch under `R<n>/`, then reference
  `https://github.com/stephenlyons18/stephenlyons18.github.io/blob/pr-media/R<n>/<file>?raw=true`. That branch
  is never merged.
- **Suites:** `smoke` (load, console, overflow, art fits its box), `skill-graph` (card anchoring, 0 label
  overlaps), `terminal` (incl. window drips), `scroll` (progress strip, touch scrubber drag), `drips` (incl. touch
  focus), `urls` (clean directory URLs, nested 404), `wall` (pieces never over content, spray once), `motion`
  (tilt, draggable art), `accessibility-menu`, `headings` (style/colour switching, both styles fit and pass axe),
  `seo`, `gallery`, `paint` (paint mode, fade, drips, Shift + wheel, kept paint, touch), `readability` (all text ≥ 12px and ≥ 4.5:1 in every theme, menus and terminal included; 44px controls),
  `ux` (axe WCAG 2.2 AA, nav, mobile menu, keyboard, reduced motion, no idle rAF),
  `resilience` (storage blocked: no errors, nav, menus, terminal and paint still work),
  `canvas` (open from the menu, paint, kept per spot across reloads, a new colour covering the old and undo leaving
  nothing behind, build-up shades, spot/wear/variant, theme and reduced motion
  from the header menus, PNG export, Clear, axe, Back returns to the page, zoom/pan by keys, the wheel, Space,
  middle button, bar, map and pinch with paint landing under the pointer, touch),
  `budget` (bytes per page by kind vs `e2e/budget.json`, plus LCP/CLS/blocking time on a throttled phone) and
  `perf` (scroll frame timing, composited layers at rest).
  - The last two run after the functional tests, in the `budget-*` and then `perf-*` projects, so they measure
    the site rather than other tests' CPU. `perf-*` runs one device at a time.
  - Raising a budget needs a reason in the PR; lower it when a PR wins bytes back.
- **Measure feel with numbers:** frame-interval p95 from rAF during scroll and graph interaction, JS bytes per
  page from `dist/`, and Lighthouse for LCP/accessibility. Quote before/after in perf PRs.

## Architecture

- `src/layouts/BaseLayout.astro` wraps every page (`fixedFooter`, `fullFooter`, `showHeader`,
  `showScrollProgress` props; the last also gives touch screens the right-edge scrub grip). Pages: `index`, `about`, `projects`, `contact`, `canvas` (R99; a tool page: no footer, not in the nav, in `ROUTES` with `nav: false`), `404`.
- `src/scripts/site.ts`, `terminal.ts`, `fx.ts`, `wall.ts` and `paint.ts` are bundled by **esbuild** (not Astro) into IIFEs at
  `public/scripts/` (generated, git-ignored).
  - Only `site.js` is in the page (`<script is:inline defer>`).
  - It loads `terminal.js` on idle or first use.
  - It loads `wall.js` (random wall pieces, R32) on idle, unless the wall is hidden.
  - It loads `paint.js` (spray paint, R53) on first use of the corner kit, its menu or the P key, or on idle
    when the page has kept paint. Never under reduced motion. Its rAF loop runs only while a can is held, a drip
    runs or paint fades, then stops. Paint logic (caps, surface, drips) is pure and unit-tested in
    `src/lib/paint/`; options in `src/data/paint.ts`; the kit and menu are static in `PaintKit.astro`.
    Undo (R98): the surface journals each cell a step (a stroke and its drips, or a Clear) first changes,
    and undo/redo swap those back (`src/lib/paint/undo.ts`). Anything that changes paint cells must go
    through `Surface` methods, or undo won't see it. A run still going when a new stroke is kept paints
    into that stroke (R102), so each cell's journal stays in time order. A cell is redrawn when its dots,
    colours or shades change (`Chunk.shown`); add any new per-cell visual to that key. Paint builds up
    (R103): each cell's `build` picks one of three shades of its colour (`src/lib/paint/build.ts`).
  - The canvas (R93) is its own page since R99, `src/pages/canvas.astro`, which the menu's **Open canvas**
    links to. It links `canvas.css` and runs `canvas.js` parser-blocking after its markup, so the spot is drawn
    before first paint (`<link rel="expect" blocking="render">`); a cross-document view transition typed
    `canvas` dissolves it in over the old page (an ordered-dither mask from `src/lib/canvas/dissolve.ts`,
    gradients, not images, which aren't decoded in time). canvas.ts asks site.js for paint.js by firing the
    paint menu's `toggle` event, and paint.ts fires `sl-paint-ready` once loaded. paint.ts paints the board through `window.slPaint.board()`
    (types in `src/scripts/paintApi.ts`, type-only, so `site.js` gains no bytes), keeping each spot's paint in
    localStorage (`sl-canvas-art:<spot>`, gzipped by `src/lib/paint/pack.ts`). Canvas styles live in
    `src/styles/canvas.css`, not `global.css`, so pages don't carry them. Wall pieces skip the canvas page
    (no pool fetched), and `ART_PAGES` in `e2e/pages.ts` leaves it out of the title-art and wall checks.
    Zoom and pan (R100; the plain wheel zooms since R104) are one transform on `.canvas__view` (maths in `src/lib/canvas/view.ts`), which holds
    the spot and the paint: paint.ts maps the pointer back through `BoardOpts.view()` and measures the
    layout box (`offsetWidth`), so cells never change with the zoom. Spots are drawn by `src/lib/canvas/` (below).
  - It loads `fx.js` (Motion's `spring` curves played by the browser's own `element.animate`, not Motion's
    `animate`, which costs 8 KB more: card tilt, draggable art, touch focus) on idle,
    only on pages with something to animate and never under reduced motion. Animation code goes in `fx.ts`
    or CSS, compositor-only (transform/opacity), and stops under `data-reduce-motion`.
  - **Smooth hover and scroll are rules, not luck** (perf traces in R17):
    - Hover never repaints a card. The lift is a transform, the hover skin is a pre-painted `::after` that
      fades, and `::before` is a still hit area so a moving card can't flicker under a resting pointer.
    - One transform function list per element across all its states (mixed lists interpolate on the main
      thread).
    - Many small moving things move as a few grouped layers (drip runs), never one animation each.
    - Every composited layer is GPU tile memory (×9 on a DPR-3 phone). No `will-change` on content that's
      waiting (e.g. unrevealed `.reveal`); the entrance animation promotes it briefly. `perf.spec` caps
      layers at rest.
    - Big repeating textures are baked bitmaps tiled as a background (the wall PNGs), never CSS masks or
      SVG patterns, which re-rasterise for every tile that scrolls in.
    - Heavy JS work (the skill graph's 1200-tick settle) is time-sliced so it never lands as one long task
      mid-scroll.
    - Easing curves never stop dead and then lurch: a slow-down reads as motion, and a stop-start reads as
      stutter.
    - No forced reflow in pointer handlers, and no style writes on every scroll frame (flip a class on change).
    - No `backdrop-filter` or full-screen fixed overlays.
    - Scroll-linked UI uses CSS scroll-driven animations. Write `animation-timeline` in its own rule: the CSS
      minifier folds it into the `animation` shorthand, which browsers reject.
  - **Storage never throws (R81).** Read and write localStorage/sessionStorage only through
    `src/scripts/storage.ts` (`readStore`/`writeStore`): with site data blocked, even touching `localStorage`
    throws. `site.ts` starts each feature in its own try, so one failure can't stop the rest.
  `terminal.ts` exposes `window.openTerminal` and `window.runInElement` (the hero terminal reuses the same
  command engine). New commands go in `terminal.ts` only.
- **React islands** only where interaction warrants it: `SkillGraph.tsx` (about, `client:visible`) is the
  only one. Its model, camera, simulation and canvas drawing are pure modules in `src/lib/skillGraph/` (unit-tested,
  including a settled layout with 0 label overlaps); `ListView.tsx` and `SkillCard.tsx` sit beside it. Effects call
  ref-reading functions through `useEffectEvent`, not suppressed dependency lists. The project lightbox is a native `<dialog>` (`Lightbox.astro`). Everything else is static HTML. Reach for vanilla TS or
  CSS before adding an island, and never hydrate on every page.
- **Content is typed data**, one source per concept: `src/data/projects.ts`, `src/data/skills.ts` (weight 1–10
  → node radius; `connections` must be **bidirectional**, which tests enforce), and job history. Pages, the
  terminal and the graph all read from these, so never hand-copy content into a second place.
- **Canvas surfaces** (R92) are pure generators in `src/lib/canvas/` (cells, dither, tooth; any size, seeded),
  with the spots, wear and colour slots in `src/data/canvas.ts`. They run in the browser (the canvas draws a
  spot once per open, resize or theme change), so keep them linear in cells.
- **Build-time art** lives in `src/lib/` (pure TS, unit-tested). It is rendered by Astro components into
  static, `aria-hidden` art with a real text equivalent, so art costs zero runtime JS. Title pieces
  (`src/lib/ansi/piece.ts`, `bubble.ts`) are inline SVG on a half-block grid, drips and dividers are text
  cells, and the wall is a baked PNG tile. `renderPiece` draws bubble with `bubble.ts` and wildstyle with
  `wild.ts`, both on `font.ts` (R106; one look per style since R108, and the titles' cells are locked by
  `pieces.test.ts`, so a visible change fails a test until its lock is updated). The original looks are at the
  git tag `lettering-original`.
  Wall pieces (R32) are random per visit: drawn at build time
  into a pool (`wallPool.ts` → `/art/wall-pieces.json`), then `src/scripts/wall.ts` picks, colours and
  places them on idle, only in free wall. Never run the renderer in the browser (long tasks on phones).
  `wall.spec` fails if one overlaps any visible text or control, at any size.
- **The home terminal's intro (R91)** is static HTML from `src/data/hero.ts` (lines and pace). `.is-intro` covers each
  line until its turn (CSS only, so it's the largest text from first paint and never shifts), and `site.ts` drops
  the class at the end and shows the input. Terminal rows written as `name\ttext` lay out as two columns.
- **Pixel icons** (contact links, tab icon) are bitmaps in `src/lib/pixelIcons.ts`, drawn as SVG by
  `PixelIcon.astro` and `src/pages/favicon.svg.ts`. Add an icon there; don't use emoji.
- **SEO and AI search** come from data, so they can't drift:
  - `src/data/site.ts` (`SITE`, `ROUTES`) drives canonical URLs and Open Graph/Twitter tags in `BaseLayout`
    (every page passes `kind`), plus JSON-LD (`src/lib/seo.ts`: WebSite + Person + a page type).
  - Endpoints in `src/pages/` build `sitemap.xml`, `robots.txt` (AI crawlers welcome), `llms.txt`,
    `llms-full.txt` (llmstxt.org) and `.well-known/security.txt` (RFC 9116, from `SECURITY` in `site.ts`; its
    Expires moves forward with each deploy, so a year without a deploy lets it lapse).
  - `og.png` is the hero piece (`src/lib/ansi/piece.ts` → `pieceToSvg` with fixed colours) rasterised by sharp.
  - A new page needs a `ROUTES` entry and its llms.txt line in `BLURBS` (kept out of `ROUTES`, which the
    terminal bundles; a unit test checks every route has one); `seo.spec` checks the meta, JSON-LD, sitemap and one `<h1>` with no
    skipped heading levels.
- `scripts/postbuild.mjs` rewrites absolute URLs in `dist/*.html` to relative ones, and links pages by their
  **directory URL** (`../about/`), so the address bar never shows `index.html`. It finds routes on disk; a new page
  needs only its `ROUTES` entry and `BLURBS` line (nav, terminal `cd`, sitemap and llms.txt read them).
- **Content-Security-Policy (R69)** is a `<meta>` tag (GitHub Pages can't send headers) that `postbuild.mjs` adds last,
  from `scripts/csp.mjs`: the policy plus a sha256 for each inline `<script>` and `<style>` the page ships, so an
  injected script never runs. It isn't Astro's `security.csp`, which hashes before postbuild edits inline styles.
  New inline code is hashed for you; a new third-party origin (script, image, connect) needs a `POLICY` entry.
  `smoke.spec` fails on any violation, and checks that an injected script is blocked.
- **`.nojekyll` must reach the `build` branch**, or GitHub Pages strips `_astro/` (all CSS/JS). `deploy.yml`
  enforces it; never remove that check or `include-hidden-files: true`.

| Workflow           | Trigger                        | Does                                                                         |
| ------------------ | ------------------------------ | ---------------------------------------------------------------------------- |
| `ci.yml`           | PRs to main (site/workflow changes) | audit (high fails), lint, typecheck, unit tests, format check, build, e2e ×3 devices; pnpm + Chromium cached |
| `deploy.yml`       | push to main, manual           | build → `build` branch via git worktree; rolls back on failure               |
| `health-check.yml` | after a successful deploy      | curls every page on stephenlyons.dev                                         |
| `trufflehog.yml`   | after a successful deploy      | secret scan of `main` and `build` history                                    |

Workflow rules: pin third-party actions to a **SHA with a version comment**; set `permissions:` least-privilege
(`{}` at the top, a job asks for what it needs); `persist-credentials: false` on any checkout that never pushes;
every job has a `timeout-minutes`; formatting is enforced by CI's `format:check`, never by a bot pushing to `main`;
**never expand `${{ github.event.* }}` (or any untrusted value) inside `run:`**. Pass it through `env:`.

## Non-negotiables

- **Mobile-first, every device smooth.** Design at 320–430px first. Touch targets ≥ 44px. Every hover has a
  tap/focus equivalent; on touch, cards and dividers take their hover state from scroll focus (the middle of
  the screen, `fx.ts` `.is-focus`), not from taps. Keyboard-only hints (Ctrl+K) are wrapped in `.only-kbd` with an `.only-touch` wording
  beside them; touch screens hide the native scrollbar because the pixel scrubber replaces it. No horizontal scroll at any width (e2e checks this). Canvas work degrades on small
  screens.
- **Art enhances, never obstructs.** ANSI/graffiti art never sits behind body copy, never blocks navigation or
  focus, never moves under the pointer, and is `aria-hidden` with a real text equivalent (an `sr-only` heading
  for every art title). Body text meets **WCAG AA**. Animation is opt-in, subtle, and off under
  `prefers-reduced-motion`. Full rules: `docs/ART_DIRECTION.md`.
- **Performance is budgeted, not vibes.** Static first; JS only where it earns its place. No framework JS on pages
  that don't need it. Nothing may run a rAF loop forever: pause when the tab is hidden, when offscreen, and under
  reduced motion. No per-frame `getComputedStyle`/allocation in draw loops. Self-hosted fonts with `preload`, no
  render-blocking third-party CSS. Responsive images from `astro:assets`.
- **Floating cards anchor to what they describe.** Tooltips and hover cards track their anchor (every frame for
  canvas nodes, on scroll/resize for DOM), are clamped to the viewport, and flip instead of overflowing.
- **Theme via tokens.** Colours come from the CSS custom properties in `global.css`:
  - `--ui*` for site elements and `--accent` for the sparing pink;
  - `--title-*`, `--spray-*`, `--bg-*`, `--text-*`;
  - fonts from `--font-display`/`--font-body`/`--font-art`.

  The terminal `theme` command switches them (persisted in `localStorage`). Never hard-code a palette colour
  or font in a component. Canvas code reads tokens once per theme change, not per frame.
- **The accessibility menu is a contract.** The header popover sets `data-accessibility-<key>` on `<html>`
  (motion, font, large, contrast, wall), persisted in `localStorage` (`sl-accessibility`) and re-applied before first
  paint.
  - `data-reduce-motion` is the single motion switch, set by the OS preference or the menu. JS checks that
    attribute, never `matchMedia` alone. Every new animation must stop under it.
  - Every new art heading must keep its real heading (`AnsiTitle` does this) so the **Plain** heading style works.
  - `accessibility-menu.spec` checks each mode with axe.
  - It also holds **Heading style** and **Colours** (R30): radio groups that set `data-title-style`
    (`wild`, `plain`, or none for bubble) and `data-theme` on `<html>`, saved as `sl-title-style` / `sl-theme`,
    shared with the terminal's `style` and `theme` (names in `src/data/themes.ts`). Titles carry both
    styles; never add a title that renders only one unless it is decorative (`style` pins it).
- **Terminal UX:** `scrollTop = scrollHeight` goes inside `requestAnimationFrame`; use a `MutationObserver` for
  streamed output. Escape every user-supplied string before it touches `innerHTML`.

## Never publish

The repo, PRs, issues, board cards and the site are public or shareable. Never write in any of them:
- Claude/agent session URLs (no `Claude-Session:` trailers or session links in PR footers);
- tokens, passwords or keys;
- local machine paths or usernames;
- anything else not needed to understand the change.

Commits end with only the `Co-Authored-By:` line. Grep a PR body for `claude.ai/code/session` before posting it.
Editing a slip out afterwards doesn't remove it: GitHub keeps every revision of a PR, issue or comment
(anyone can read them under **edited**), and a pushed commit stays in the PR's read-only `refs/pull/<n>/head`
after a force-push. Check commit messages and bodies **before** the first push or post.

## Security (OWASP Top 10, applied to a static site)

- **A03 Injection:** never `innerHTML` untrusted input (the terminal echoes user commands, so escape them). Build
  DOM with `textContent` wherever possible.
- **A05 Misconfiguration / A08 Integrity:** least-privilege workflow tokens, SHA-pinned actions, no `${{ }}` in
  `run:`, no third-party runtime scripts or CDN CSS (fonts are self-hosted). The one exception is the
  Cloudflare Web Analytics tag (end of `BaseLayout`), kept verbatim as Cloudflare gives it and built only by
  `deploy.yml` (`CF_ANALYTICS=1`), so local builds, dev, e2e and PR CI never load it. The CSP
  (`scripts/csp.mjs`) allows only that beacon's two origins beyond `'self'`; keep it that way.
- **A06 Vulnerable components:** `pnpm audit --audit-level high` before every PR. New advisories become a
  `security` issue on the board.
- **A02/A09:** no secrets in the repo (TruffleHog scans history), no `console.log` of anything sensitive in
  production. The contact form only builds a `mailto:`. Keep it that way, and don't add a third-party form backend
  without asking.

## Internet and docs

Astro 7, Vite 8, React 19.3, Motion, Vitest 5 and Playwright 1.64 all move fast and may post-date
your training data. **Before using an unfamiliar API or config key, fetch the docs or run a 10-second
experiment.** Don't assert library behaviour from memory. Prefer the specific sub-page:

| Tech                              | Docs                                                                    |
| --------------------------------- | ----------------------------------------------------------------------- |
| Astro (components, assets, islands) | https://docs.astro.build/en/reference/directives-reference/ · https://docs.astro.build/en/guides/images/ |
| d3-force                          | https://d3js.org/d3-force/simulation                                    |
| React 19                          | https://react.dev/reference/react                                       |
| Motion                            | https://motion.dev/docs/react-quick-start                               |
| CSS scroll-driven animations      | https://developer.mozilla.org/en-US/docs/Web/CSS/animation-timeline     |
| Vitest / Playwright               | https://vitest.dev/guide/ · https://playwright.dev/docs/test-configuration |
| pnpm settings                     | https://pnpm.io/settings                                                |
| GitHub Actions security           | https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions |
| OWASP Top 10                      | https://owasp.org/www-project-top-ten/                                  |

For art references beyond `docs/ART_DIRECTION.md`, search the web for ANSI art (16colo.rs packs) and graffiti
technique (wildstyle, bubble letters, drips) and record anything you adopt in that doc. The terminalart.club
`tac` Claude plugin renders **animated** cell art. It is not installed, and running it needs the user's explicit
OK, with the planned use written down first.

## When the road forks, ask

If two readings of a task would produce materially different work (art direction, palette, content wording, a
data change, which tool name a job used, scope), **stop and ask one concrete question with the options**. Don't
pick silently and don't build both. Art passes are expensive to throw away: show a sample (screenshots at 3
viewports) before applying a new look site-wide. If the user is away, do the parts that don't depend on the answer,
leave the item in Backlog with `needs decision` in its State line, and say so.

**Done means:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e` and `pnpm format:check` are green; screenshots or video at
all three viewports for anything visual; `pnpm audit --audit-level high` reviewed; `README.md`/this file updated
if a command, convention or page changed; a PR into the epic branch (or `dev`) naming its board id with a report that
separates **what you verified by running** from **what you inferred**; the board card linked and moved; any
fixed security issue closed by hand.
