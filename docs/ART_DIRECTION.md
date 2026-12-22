# Art direction: "ANSI wall"

The site is a **terminal painted on a wall**. It keeps everything that makes it a hacker's portfolio (the real
interactive terminal, monospace type, prompts, `ls`/`cd`), but the visual language moves from Fallout-green
phosphor to **ANSI/ASCII art crossed with NY/SF/LA graffiti**. Every art element is made of **text-mode
glyphs** (block elements, shades, box drawing) coloured per cell, the way BBS-era ANSI packs and
terminalart.club pieces are. Art is generated at build time, not drawn as images.

This doc outranks prose elsewhere on style. Change it deliberately, with the user's OK.

## References (what we take from each)

| Reference                                                         | Take                                                                                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **DEFCON 9 ANSI** (Pinky / eXiled, 2001)                          | 3D block letters shaded with `█▓▒░` in **blue → steel → grey** ramps; small CP437 detail text as captions.  |
| **"Church of Malware"** pixel title                               | Chunky pixel letters whose bottoms **drip** into dithered `▓▒░` columns that fade out: our signature drip. |
| **"i LOVE YOU" 3D pixel mural** (mint/teal, grey extrusion)       | Isometric **extrusion**: letters cast a stepped block shadow down-right; **mint** accent; red pixel confetti. |
| **"BOND" grey 3D pixel piece**                                    | Monochrome grey-ramp extrusion for secondary pieces; restraint: one colour family per piece.               |
| **Wildstyle burner** (magenta / cyan / lavender / orange)         | The **core palette**; white highlight strokes and "shine" glints; arrows and interlocking forms as accents. |
| **Bubble letters** ([graffitibible][bubble])                      | Letters "blown up like a balloon": one **equal-width rounded outline** around all letters, overlapping into a single silhouette; glossy highlight top-left. |
| **terminalart.club** (`tac` plugin)                               | Art as a grid of cells (glyph + 24-bit colour). We use the technique statically; the plugin itself (animated pieces) is not used. |

[bubble]: https://graffitibible.com/how-to-do-bubble-letters/

## Palette (CSS tokens in `astro-portfolio/src/styles/global.css`)

**Roles (user direction, 2026-10-12):** the site is mostly **blues and greens** on a navy/teal wall.
**Pink is the accent**, used sparingly: the typed cursor, text selection, the active-nav mark, the scroll bar,
the primary CTA's hover, and title art. Never use it for body text, borders or large fills.

**Title pieces (user direction, 2026-10-13): palettes borrowed from the reference burners, minus yellow.** A
five-stop fill (ice → cyan → royal blue → violet → magenta), lime accent cuts, a dark ink line, a white outline
that wraps every letter, deep indigo 3D. Don't change the headers without asking.

Contrast is measured against `--bg-primary` `#070b12` / `--bg-card` `#0e1724`. Every text colour passes WCAG AA.

| Token              | Hex       | Role                                                     | on bg / card |
| ------------------ | --------- | -------------------------------------------------------- | ------------ |
| `--bg-primary`     | `#070b12` | navy-black wall                                          | —            |
| `--bg-card`        | `#0e1724` | panels, cards, terminal body                             | —            |
| `--bg-elevated`    | `#142233` | inputs, chips, bars                                      | —            |
| `--border`         | `#1e3247` | hairlines                                                | —            |
| `--white`          | `#eef6ff` | headings                                                 | 18.1 / 16.5  |
| `--text-primary`   | `#cfdcea` | body                                                     | 14.2 / 12.9  |
| `--text-secondary` | `#96aac0` | secondary copy                                           | 8.3 / 7.6    |
| `--text-muted`     | `#7590ab` | captions, hints                                          | 5.9 / 5.4    |
| `--ui`             | `#3cc4ff` | **primary UI**: links, labels, buttons, borders on focus  | 9.9 / 9.0    |
| `--ui-2`           | `#36e2c6` | aqua: secondary labels, success                          | 12.1 / 11.0  |
| `--ui-3`           | `#4cc38a` | forest: tertiary accents (timeline, tags)                | 8.9 / 8.1    |
| `--ansi-blue`      | `#4d9dff` | blue fills / graph category                              | 7.1 / 6.5    |
| `--accent`         | `#ff3d9a` | **pink accent: sparingly** (list above)                  | 6.0 / 5.5    |
| `--title-top` · `--title-hi` · `--title-mid` · `--title-lo` · `--title-bottom` | `#9ff0ff` · `#22c7ff` · `#2f6bff` · `#8a3ffc` · `#ff3d9a` | title fill, top → bottom (10 bands) | — |
| `--title-cut`      | `#9dff6a` | lime accent cuts in wildstyle letters                    | —            |
| `--title-ink`      | `#060914` | the dark line round each letter; counters                | —            |
| `--title-outline`  | `#eef6ff` | the white outline round each letter                      | —            |
| `--title-x1/x2`    | `#7b3fe4` / `#3b2385` | UI shadows; piece 3D is `--title-x2` and a deeper mix with ink | — |

Skill-graph categories: languages sky `#3CC4FF`, frameworks aqua `#36E2C6`, cloud blue `#4D9DFF`, security
skills forest `#4CC38A`, security tools lavender `#B99CFF`.

Themes (terminal `theme <name>`, persisted, applied before first paint): **`wildstyle`** (default, above),
**`bubble`** (aqua UI, aqua→cyan titles with a pink outline), **`ansi`** (steel/blue, DEFCON), **`sunset`**
(orange/yellow), **`green`** (the original phosphor). A theme swaps the `--ui*`, `--accent` and `--title-*`
slots only; the wall and text stay.

**Heading style and colours are the user's (R30, user direction 2026-10-20).** The Accessibility menu
has a **Heading style** pair (Bubble, the default, or Wildstyle) and a **Colours** picker of the five themes,
shown by label so they never share a name with a style: Burner (`wildstyle`), Mint (`bubble`), DEFCON
(`ansi`), Sunset, Phosphor (`green`). The terminal's `style` and `theme` set the same things and take ids,
labels or aliases (`src/data/themes.ts`). Every art title (hero, subheader, page titles, 404) is drawn in
both styles at build time; `<html data-title-style>` shows one by CSS, so a switch never re-renders. A small
preview box in the menu (a gradient of the title ramp plus a mini "SL" in the chosen style) is painted from
the live tokens, and a hovered or focused colour previews there before it is picked. The decorative "SL"
avatar stays bubble.

## Glyph rules

- **Fills:** `█` solid; shading ramp `█ ▓ ▒ ░` (dark→light or core→fade). Half-pixel edges `▀ ▄ ▌ ▐`.
- **Pixels are 2 cells wide** (`██`) so a pixel is close to square in a monospace cell (≈0.6em × 1.2em ÷ 2).
- **Drips** hang only from the bottom edge of fills: 1–4 cells, `▓` → `▒` → `░`, seeded so every build is
  identical (no `Math.random` at runtime; the wall pieces' per-visit seed, R32, is the one exception).
- **Extrusion** goes down-right, 1–2 cells, in the theme's shading ramp (`--ansi-blue` → `--ansi-steel`).
- **Outline (bubble)**: a 1-pixel dilation of the letter mask in ink or white, shared across letters so they
  merge into one silhouette.
- **Highlight**: a short white `▀` glint on the top-left of a bowl or stem, at most one per letter.
- **Pieces (titles, R25) work on half-block units**: one unit is one cell wide and half a cell tall (an ANSI
  `▀`/`▄`), so units are square and a font pixel is 2 × 2 units. Per letter, back to front: fill → 1-unit dark
  ink line (counters and slots go dark, so letters stay readable) → 1-unit white outline that wraps the letter.
  A later letter paints over an earlier one, so in wildstyle the front letter's outline bites into the one
  behind. Then 3D extrusion (down-right, 3–4 units), thin 1-unit drips, 4-point sparkles and fine overspray.
  - **The site draws one look per style since R108**: bubble `ansi` and wildstyle `clean` (below, under
    Lettering v2). The originals described next (wildstyle v3, the R28/R33 bubble) and the unpicked v2 looks
    were removed from the code, and are kept at the git tag **`lettering-original`**. What they taught
    stays here, because the current looks build on it.
  - **Wildstyle** (v3, R29, from the reference burners in the user's examples: MUSTER, SHAPER, TALE, SENK):
    chamfered leading corners, a lean, letters butted up so each one's outline bites into the last
    (interlock), tapered blades off top-right corners, a long tapered **swoosh** off the first letter's foot,
    and an arrow off the last letter.
    - **Rules (R37, from wildstyle guides; user direction 2026-10-28):** a readable block skeleton first,
      one baseline (bounce ≤ 1 unit), each letter overlapping the next with the first letter in front (R35),
      all caps (R36), extensions and arrows growing from strokes without covering the next letter's
      identifying part, and nothing that cuts a bowl, leg or bar. No bar-to-bar connectors: at gap 0 the
      letters already butt, and a bridge would fuse them. Test: the three-second read.
    - **Breaks/splits:** a 1-unit dark break line across each letter's lower third (below the H, A and E bars,
      so letters stay readable), leaning alternately; below it the letter is one solid second tone (the
      ramp's foot), so it reads as two-tone segments. Letters with a counter low down (B, D, O, Q, 6, 8,
      0) or legs that identify them (A, R, K, X) keep the colour split but no dark line, which would cut
      the bowl or leg (R37).
    - A bevel shine under each top edge and a highlight dot.
    - **Striped 3D:** 5 units deep, in 2-unit bands of near/far.
    - **Backdrop cloud:** a scalloped blob 3–5 units round the piece with bubbles spraying off it, a thin
      coat of `--title-hi` (24%) so the wall shows through. It gives the piece depth, sitting it in front of
      the wall. It uses a chamfer distance transform, which is linear and cheap enough for the browser.
      Wall pieces skip it for now.
  - **Bubble** (user direction, 2026-10-20: "the heading as it looks on stephenlyons.dev is the bubble style",
    `bubble.ts`): the original R6/R7 generator's look, kept exactly. Font pixels are 2 cells wide and 1 tall,
    with a lean of 1 pixel per 4 rows, a 0–1 pixel bounce, a 1-pixel white outline (4-neighbour, so corners
    notch round), 2-pixel violet 3D, one white glint per letter, thin pink drips and lavender mist, on a 2-stop
    ramp (`--bubble-top` → `--bubble-bottom`, per theme). Its random draws are made in the original's order,
    so drips land where they always did. Units are drawn 0.6em × 0.5em, as the original text cells were.
    **Overlap** (bubble convention, references STKES / HONK / PIMO): letters are painted last → first, so each
    letter lies over the one after it, the first letter of a word in front. Each letter tucks 1 cell under the
    one before, so the front letter's white outline runs over the next letter's edge. (R28 also drew a 1-unit
    dark seam there; R34 dropped it on the user's review: it looked off in places, and the overlap reads
    without it, as on the live site.) Words never overlap across a space. Counters and slots stay bare wall.
    **Legibility (R33, user direction and review 2026-10-28):** the original keeps every outline out of a
    letter's whole glyph box, which suits most letters (S, T, P keep their dark corners and undersides, as
    live) but left the **Y**'s stem without an outline, so it melted into its neighbours: the Y alone now
    keeps dark only what lies between its strokes, and its stem is outlined. Outlining every letter's open
    sides was tried and rejected (white blocks under the T's bar and the P's bowl, squared S corners). The
    **I** is a full-width capital (serifs as wide as a letter): the old 4-wide I read as a lump, a plain
    bar as an l.
  - **Lettering v2 (R106, user request 2026-12-15:** clearer, more readable lettering in both styles,
    options to choose from). Every title, the hero, the 404, the menu's "SL", the wall pieces and `og.png`
    use it. The user picked bubble `ansi` and wildstyle `clean` (2026-12-16); R108 removed the originals
    (`classic`) and the looks not picked (bubble `block` / `round`, wildstyle `burner`), along with the
    switch between them (`src/data/lettering.ts`). They are at the tag `lettering-original`. Both looks
    share a font:
    - **Font** (`font.ts`, `font2.ts` until R108): 10 rows, 2-pixel stems, counters at least 3 pixels wide, a wide T (so it never
      reads as an I), and look-alikes kept apart (0/O, 1/I, 5/S). Drawn at 2 units a pixel on square units.
    - **Shared** (by every v2 look): letters painted last → first, so the first letter's ink line and white outline lie over
      the next (the overlap); a dark ink line round each letter and in the slots between its strokes (open
      notches stay dark, never white); drips only off a letter's true bottom edge, never into a counter or
      side by side; sparkles; and **the wildstyle backdrop cloud on both styles** (the user found
      wildstyle's shading much better than bubble's and asked for them to match).
    - **Bubble `block` / `round`** (not picked, removed in R108): lean 1 per 8 rows, a 0–1 bounce, each letter's whole glyph box dark like
      its counters (so the T's underside and the 4's corner never show the cloud; user review 2026-12-15)
      inside a 2-unit white outline, 4-unit violet 3D kept out of the glyph boxes too, a glint per letter,
      and the original's `--bubble-top` → `--bubble-bottom` ramp under a lifted top band. `round` cuts every corner twice and softens
      the inside ones. A cast shadow from one letter onto the next was tried and dropped: it read as dirt.
    - **Bubble `ansi` (the site's bubble, `bubble.ts`; user review 2026-12-15:** "more ANSI styled like the original with
      bigger pixel blocks", "a more legible version of the original in the same style", and the shading
      behind the letters the same for every letter). It is the original generator made legible, not the
      wildstyle engine: its 2-cell pixel blocks, notched corners, lean, bounce, white outline and drips, with no
      ink line. What changed:
      - **Letters:** the font's letters, with bubble's own E and F (`BUBBLE_GLYPHS`) (a short middle bar; a near-full one
        read as B), G (a longer spur), N (its diagonal runs corner to corner; the lean stood font2's short
        one upright and it read as H) and an open 4 (404 read as A0A). User review 2026-12-16.
      - **Spacing and overlap:** 3 pixels between letters less 1 tucked under.
        The front letter casts its 3D onto the next one's **outline only**: the purple step where its
        silhouette lands, and all of the next letter's outline on the side facing it. So the overlap
        reads as depth, a front letter's open side (an E's notches, a C's mouth, the I's waist) faces
        shade instead of a white edge that closes it, and every letter keeps all its fill wherever it
        sits (the second C of CONTACT looked thinner than the first when the cast ate its stem).
      - **Drips** only off a letter's bottom row: with the lean, a bar's underside could
        sit just outside its glyph box and drip into a C's mouth.
      - **Shading, one rule:** outlines on every letter's open sides, so no letter
        has a dark box the others lack; wildstyle's cloud and sparkles **round the outside of the word
        only**; inside a letter (counters, a C's mouth, an E's notches) and any pocket shut in between
        letters is bare dark wall, as the original's counters were. Wildstyle keeps the same
        rule (user, 2026-12-16): their cloud no longer fills pockets between letters
        (`finish.ts` `outsideOf` / `keepOutside`).
      - **Themes** (verified in all five, 2026-12-16): bubble may set `--bubble-outline`, `--bubble-x1`
        and `--bubble-x2`, falling back to the shared title tokens. DEFCON uses a deeper blue ramp under
        a near-white outline (the steel outline melted into the pale fill), Phosphor the phosphor green
        under a white outline (its pale top band merged with the outline), and Sunset a plum 3D (the
        orange 3D matched the middle of its ramp). Wildstyle and Mint are unchanged.
      - **Tried and dropped:** the cloud in the counters (the white outline and the pastel fill lost
        their contrast and the words stopped reading); 1 pixel between letters (outlines closed the C into
        an O); rounding every outer corner (the B read as 8); the original 8-row font with the new
        spacing (less clear than 10 rows).
      - **Cost** against the epic: the home page +31 KB raw (+7 KB gzipped), the wall pool +19 KB (+4 KB),
        the CSS +0.5 KB (the three bubble tokens and their rules).
    - **Wildstyle `clean` (the site's wildstyle, `wild.ts`) / `burner` (not picked, removed in R108):** chamfered corners, lean 1 per 6, a 1-unit white ring per letter, 5-unit
      striped 3D, a swoosh off the first letter and an arrow off the last. `clean` splits letters by tone
      only; `burner` adds the dark break lines (same R37 rules) and blades, which grow only off a stem's top
      (H, N, U), never off a bar (E, T, S), where they read as accents.
    - **Cost**, with `round` + `clean`: the home page +25 KB raw (+6 KB gzipped), other pages +3–4 KB, the
      wall pool +18 KB (+4 KB gzipped). Bubble reuses the original's ramp classes one band down (the
      lifted top band is `p-f9`), so the CSS grows by two rules. Snapping the cloud to 2×2 blocks saved a third of it but left a
      ragged, patchy edge, so it was dropped. Budgets were raised in R106. R108's clean-up saved little on
      the page (70–390 bytes a page, 0.3 KB of CSS), because the removed looks drew nothing the site showed;
      it removed about 1,400 lines of generator and test code.
: one `<path>` per colour class,
    `crispEdges`), not as text: the art font's blocks are 1.32em tall on a 1em row, so half blocks can't land
    on the grid as glyphs. Same cells, exact halves, no seams, and about 20 paths instead of thousands of spans.
    Still build-time, `aria-hidden` and themed by class.
- Frames and UI chrome use box drawing (`╔═╗ ║ ╚═╝ ┌─┐`) and CP437-style separators (`─▬═`); prompts keep `$`
  and `>`.
- Art font: self-hosted **JetBrains Mono**, subset to the art's cells only (space, `·`, U+2580–259F; ~1 KB,
  `--font-art`). Never rely on a fallback font for block glyphs, because widths drift and the art shears.

## Typography (user decision, 2026-10-12)

| Token            | Face                  | Used for                                                                    |
| ---------------- | --------------------- | --------------------------------------------------------------------------- |
| `--font-display` | **Press Start 2P**    | Headings, nav, buttons, labels, stats, plain-mode headings                  |
| `--font-body`    | **Departure Mono**    | Paragraphs, terminal, captions, chips, small UI text, skill-graph labels    |
| `--font-art`     | JetBrains Mono (cells) | ANSI art only                                                              |

- All three are self-hosted and subset, ~22 KB in total.
- Pixel faces have one weight. `font-synthesis: none` stops a faux bold from smearing them; use colour or size
  for emphasis instead.
- Press Start 2P carries its own wide spacing, so keep `letter-spacing` at about 0.02em. It is too wide for
  paragraphs and never sets body copy.
- The accessibility menu's **Readable font** swaps `--font-display`/`--font-body` for the platform sans. Art keeps its
  cells.

## Reading and controls (R120, user OK 2026-12-22)

The house rules for everything that isn't art. `readability.spec` checks the first three in every theme.

- **Text is never under 12px**, at any width, tags and captions included. Body copy is larger.
- **Text is at least 4.5:1** against what's behind it. Placeholders, footers and "dim" text count; only `aria-hidden`
  art is exempt. Never dim text with `opacity`: pick a text token that passes. (One exception: skills unrelated to the one
  you're pointing at fade back until you let go.)
- **Controls are at least 44 × 44px.** An icon-only control has an `aria-label` and, on wide screens, its word.
- **One header colour.** The bar, the phone menu and the canvas share the page's navy, opaque. A page never tints it.
- **Icons are pixel bitmaps** on a small grid (about 11 × 11), one colour, drawn in `src/lib/pixelIcons.ts`. No emoji
  as an icon: they look different on every device. The tab icon is the same kind of drawing.
- **Block shadow** marks something you can press, or a panel that floats: solid, down-right, no blur, in
  `--title-x2`. 2–3px on controls, 4px on floating cards, 6–7px on large panels.
- **Floating controls** (the paint kit, the zoom bar) keep to a corner, use icons alone on phones, and never cover a
  focused control: a list that scrolls under a sticky foot gets `scroll-margin`.
- **Pictures carry their caption in view,** under the picture, not only on hover or in `alt`.
- **Two columns wrap in their own column.** In the terminal, `name<tab>text` makes such a row; never pad with spaces,
  which break on a phone.

## Site-wide pieces (all build-time, zero JS)

- **Wall** (`AnsiWall.astro`, `wallPixels`): a running-bond brick wall of `▓`/`░`/`▒` behind every page
  at 7% strength. It **scrolls with the content**, like paint on a real wall. The cells are drawn as a seamless
  80 × 30-cell tile, where each shade glyph becomes its 2 × 2 dither, baked per theme into a ~2 KB PNG
  (`/art/wall-<theme>.png`) and tiled with `image-rendering: pixelated`. There are no glyphs in the DOM and no
  masks: a tiled bitmap is nearly free to raster, and the old theme-coloured masks cost most of a phone's raster
  time while scrolling (R22). It replaced the matrix rain, which ran a rAF loop forever. The `matrix` terminal
  command still plays the rain once, as an easter egg.
- **Drips** (`AnsiDrips.astro`, `renderDripStrip`): a 1-cell stem ending in a **teardrop** of quadrant blocks
  (`▗█▖` / `▟█▙` / `▜█▛`). It is 2-4-4-6-6-4 half-cell pixels wide: a gentle taper from the stem, then a
  rounded bottom. **Title drips don't get the teardrop** (user direction, 2026-10-12): they stay thin 1-cell
  runs fading `█` → `▓` → `▒` → `░`, as in the original pieces. Strips only.
  - **Like spray paint running down a wall** (user direction, 2026-10-12): paint runs out of the edge, catches,
    runs again and creeps to a stop. It never detaches, falls or splats. The "catch" is a slow-down, never a
    stop: the easing (`--drip-ease`) is sampled from a speed curve that swells and eases without ever hitting
    zero or jumping, because a dead stop followed by a lurch reads as stutter (R22).
  - **The whole strip animates together, never drip by drip.** Drips are dealt into 4 runs (`.drip-run`).
    On hover/focus every run slides out at its own pace (a beat later and a little slower than the last), so
    the strip pours without moving in step. Each run is one compositor layer: CSS transitions, no JS.
  - **Divider** (`AnsiDivider.astro`): drips under a sprayed `▄` bar, **always visible**, about halfway out.
    Stems are 2–6 cells. Hover (on touch: the divider crossing the middle of the screen) runs them all out to
    full length; they creep back slowly
    after. Dividers below the fold start tucked in the bar and run out on first view. Used under page headers
    and between home sections.
  - **Card drips** (`.card-drips`): **only while the card is hovered or focused** (user direction,
    2026-10-12).
    - At rest every run is hidden and tucked fully inside the clip, so not a pixel shows. On hover they pour,
      and on leave they pull back quickly and hide.
    - Fixed 7px cells and 1–4-cell stems. Grids with drip cards get a wider row gap so the drips stay inside
      it (e2e checks this).
    - Under reduced motion they simply appear on hover.
  - **Terminal drips** (`terminal.ts` `termDrips`, user direction 2026-10-13): the same 7px strip runs off the
    terminal window's bottom edge when it opens, a beat after the window lands, and hangs there until it
    closes. They're below the frame, never over the terminal's text.
  - **Touch: focus follows the scroll, not the finger** (user direction, 2026-10-13). Phones have no hover,
    so the card or divider crossing the middle 30% of the screen gets its hover state (`.is-focus`: lift, skin,
    drips pouring) as it arrives and lets go as it leaves (`fx.ts`, one IntersectionObserver). Taps don't
    trigger it.
- **Headers** (`AnsiTitle.astro`, `piece.ts` → `bubble.ts` / `wild.ts`): bubble for the hero, its subheader, the
  page titles, the 404 and the "SL" avatar. Long titles stack into 2 (or up to `lines`) balanced lines by container query when one line
  would drop below a legible unit size; only the last line keeps the arrow.
  **Plain** is the third heading style (R114, user pick 2026-12-22), one tap from Bubble and Wildstyle: the art
  hides and its real heading shows. White Press Start 2P (never a gradient fill, which cost contrast), a two-step
  block shadow in `--title-x1`/`--title-x2`, and under an `h1` a bar in the bubble ramp. A tagline is smaller, in
  `--ui`, with no bar. With **Readable font** it turns into a heavier sans with no shadow. It must read at a glance
  in every theme and at 320px.
- **Wall pieces** (`wall.ts`, R32; user direction 2026-10-20 replacing R27's fixed spots): original leet
  pieces painted on the brick wall, **different on every visit**. Words: PWN, PWN3D, H4CK, CV3, LY0NS, SL,
  r00t, 0DAY, SUD0, 1337 (slashed `0`, lowercase `r`).
  - **Random, on purpose:** each page load draws a seed, and from it each piece's word, style (bubble or
    wildstyle), colour variant, size and tilt. It is the one place art is random at runtime; titles never
    are. The wall changes only on a new load or a new theme (which re-rolls it), never on a heading-style
    switch. A layout change keeps the same pieces and moves only one that content now covers. A width
    change places the same pieces again.
  - **Colour:** always the current theme's, in one of six variants: as is, upside down, cool (the UI's
    blues and greens), dark-ink outline, accent outline, or the ramp rotated one stop.
  - **Where:** only free wall. Every text line, control, card, art title, divider and image is measured
    once and kept 20px clear (an occupancy grid with a summed-area table). Pieces keep 28px apart, sit
    inside one section each so they move with it, and never push the page sideways. e2e `wall.spec`
    checks every page at every size.
  - **Depth:** small pieces are further back (dimmer, painted first); big ones nearer (up to 62%
    strength). All of them sit behind content (`z-index: -1`), are never interactive, and are
    `aria-hidden`. Wildstyle pieces bring their backdrop cloud.
  - **Cost:** the pieces are drawn at build time (every word in both styles, `wallPool.ts` →
    `/art/wall-pieces.json`, ~17 KB gzipped, fetched once and cached across pages). `wall.js` (~5 KB) only
    picks, colours and places them on idle, after fonts settle: measuring is one idle slice, tries run while
    a slice has time, and one piece is added per slice. Rendering them in the browser instead cost
    100–170 ms tasks on a throttled phone. No rAF, nothing per frame.
  - **Motion:** each piece sprays on **once**, when first seen (six stepped coats, transform/opacity).
    Reduced motion: simply there. **Hide wall texture**: not even loaded.
- **Components**: buttons and cards carry the art's hard down-right offset shadow (`--title-x2`); section
  labels start with a `▓▒░` ramp; the timeline is a sprayed sky→forest stripe with square pixel markers; the
  terminal banner uses the title gradient.

## Spray paint (R53, user direction 2026-10-30)

Visitors can paint over the site in its own style. It is the one place art goes **over content**, and only because
the visitor puts it there.

- **Off until switched on**: the corner can (bottom right, every device), the menu's switch, or **P**. Off, the
  site and its cursor behave exactly as before: no ring, no captured pointer, no engine loaded. **Esc**, **P** or
  the can switch it off. The header stays usable while painting.
- **Cursor (paint mode, mouse and pen):** a hollow ring of dither dots the size of the spray (round, or square for
  the block pen). Dots run paint colour, ink, gap, so it reads on the wall, on paint and on its own colour, and
  fresh paint shows through it (user direction 2026-10-30: transparent with a dotted outline). Over the header, the
  kit, menus and text fields the normal cursor comes back.
- **Look:** cells are square (~6px, snapped so a dither dot is whole device pixels), each a 2 × 2 dither of the
  wall's ramp: `░` `▒` `▓` `█` as 1–4 dots. Spray builds up by time, not distance: a quick pass leaves a `░▒`
  speckle, a slow one a solid coat.
- **Layers (R75, user direction 2026-12-10):** paint over paint always shows on top. A new colour builds from `░`
  over the old; the old shows only through the dots the new coat hasn't reached, in the complementary dither order,
  so two half coats read as a mix and a solid coat covers. Kept paint keeps both layers.
- **Caps (R76, user direction 2026-12-10)**, after the common cap styles. Caps are named by style only: never a
  brand or product name, here, in the code or in the menu. One centimetre of real line is one cell of radius:
  **Needle** 0.4–1.5 cm (hard 1-cell line), **Skinny** 1–4 cm (crisp outline line), **Soft** 3–10 cm (soft edge),
  **Fat** 2–6 cm (even, clean edge), **Jumbo** 5–24 cm (huge output, misty overspray), **Chisel** 1.5–8 cm (a
  flat slot, `/` at 45° until turned: thick or thin with the stroke), **Splatter** (flecks) and
  **Block** (the square pixel pen that lays `█` at once, for pixel letters).
  - **Width** is a 1–10 step through the cap's own range, read out as the line it makes ("4 cm line"). It acts like
    distance from the wall: paint per cell goes as 1/width (a stroke's coat is output ÷ width × speed), so a thin cap
    lays a solid line, and the same cap held wider is lighter and mists a little past its ring. The wet load (what
    drips) grows only as √ of that, so a needle covers at a normal speed but runs only if you linger.
  - Pen pressure scales the flow. The cursor ring follows the cap's real shape (round, square or chisel).
  - **The chisel's nib turns (R101):** a pixel dial in the menu (drag it, or arrow keys), **Alt + scroll** (15° a
    notch, pairing with Shift + scroll for width) and **Shift + [ / ]** (15°). A pen that reports barrel rotation
    (`PointerEvent.twist`) turns it as the pen turns. The angle is kept with the other paint settings, and the
    cursor ring and the menu's test patch show the nib at its angle. Physics unchanged: a nib across the stroke
    sweeps a band ~4.5× wider, so it lands lighter unless you slow down, as a real slot does.
  - Menu icons are a short stroke sprayed with each cap at build time, in dither dots, coloured by the paint.
- **Colour:** the theme's own tokens by default (`--title-hi` first, then the title ramp, accent, cut, white, ink),
  so paint follows the colour theme; a colour wheel or hex sets a custom one. Paint already on the wall keeps its
  colour when the theme changes.
- **Fade:** by default paint holds 1.4s, then steps down the ramp `█ ▓ ▒ ░` and is gone over 1.2s: an ANSI
  dissolve, never an alpha fade. **Keep paint** keeps it for the visit, per page (sessionStorage); a reload clears it.
- **Drips** (`src/lib/paint/drips.ts`), thin-film flow simplified, following the drip rules above (runs, catches,
  creeps to a stop; never detaches, falls or splats):
  - Wet paint dries over time; a cell sags when its wet load passes a threshold (**Some** 2.4 coats, **Lots** 1.3,
    or **Off**). Holding the can still is what drips: a quick pass never does.
  - The excess feeds the run in that column (paint flows down its own channel), so a longer hold makes more runs,
    and longer, faster, fatter ones: about 4–20 cells for a 1s hold, ~30 for 2s, ~65 for 4s.
  - Head speed ≈ K·(paint − pin)^⅔, capped at ~130px/s, eased (no jumps), slowed by smooth wall roughness at
    "catches" without stopping; every row of stem costs paint; below the pin it creeps to a stop.
  - The stem ends in the site's teardrop bead (`▗█▖` / `▟█▙` / `▜█▛`), sized by the paint left.
  - **Drips v2 (R77, user direction 2026-12-10):** runs **taper** with the paint they carry: a fat run leaves a
    1½-cell stem, then one cell, then a one-dot thread (cheaper per row, so tails run on) before the bead. A run
    through **wet paint** takes some along (it grows) and slides faster than over dry wall, which catches it. Drips
    run in their own colour, over other paint (layers). **Flow** sets the viscosity: **Thick** (creeps, stops short),
    **Normal**, **Thin** (faster, further). The menu's test patch holds the can at three points and runs the drips to
    rest, so Drips and Flow show what they do before you paint.
- **Touch:** scrolling never paints. In paint mode one finger sprays and two fingers scroll.
- **Exceptions (user OK, 2026-10-30):** paint may sit over body copy and controls (the visitor painted it; it fades
  by default and Clear wipes it). Its rAF loop is allowed only while a can is held, a drip runs or paint fades, and
  it stops by itself. Under reduced motion there is no paint at all: no kit, no cursor, no engine.
- **Cost:** `paint.js` (~12 KB gzipped) loads on first use, not with the page; the canvas (`canvas.js` + `.css`,
  ~9 KB gzipped) only when it's opened. Paint is canvas chunks of 64 cell rows
  that exist only where there is paint, written as dirty rectangles; the page never widens.

## Canvas (R92–R94, user direction 2026-12-10)

A place to paint for its own sake: the visitor picks a **graffiti spot**, paints it with the same spray engine,
keeps it, and exports it as an image. Opened from the paint menu, never from the header nav.

**Spots (R92), from research on where graffiti is actually painted:**

| Spot | Why it's a spot | What's drawn |
| --- | --- | --- |
| **Brick wall** | The default wall of every city; the site's own wall is brick. | Running bond (7 × 2-cell bricks, 1-cell recessed mortar), chips, crumbled mortar; worn walls get **buff** patches (flat grey rolled over old tags). |
| **Concrete** | Freeway noise walls and underpasses are now the most common walls to find graffiti on. | Board-formed, poured in lifts (a lift line every 36 rows, a control joint every 96 cells), form-tie holes on a 12-cell grid (some plugged, some bleeding rust), aggregate and bug holes. Cracks start at ties and lift lines, wander down, branch and taper, and stop at control joints; worn walls craze (a fine polygon net), spall (a hollow lit from above, rebar and its rust in the deep ones) and grow white efflorescence under cracks; buffs are flat coats. |
| **Boxcar** | Freight cars sit on sidings for long periods and carry pieces for years; boxcar monikers predate spray graffiti. | The **whole car** where the screen is wide enough (the neighbours' ends either side): ribbed sides (each post lit and shadowed), a sliding door on its tracks with latch rods, made-up stencils (five-letter marks, so never a real railroad's), capacity data, a black data panel, reflective squares, ladders and stirrups, the brake wheel, the air reservoir, three-piece trucks with their spring nests, knuckle couplers. Wear: rust patches and streaks, a repainted patch behind the marks, ghosts of buffed tags. |
| **Subway car** | The canvas of the 1970s–80s yards, until the clean-train programme ended it in 1989. | The **whole car** where it fits: a curved roof with its rain gutter, four door pairs (rubber edges, door windows), windows lit from inside (ceiling lights, seat backs, grab poles, glare), a route bullet and destination sign, car numbers, fluted steel under the belt rail, equipment boxes, trucks with springs, the gangway, chains and coupler. Wear: grime toward the bottom, scratched glass, ghosts of buffed tags. |
| **Storm channel** | The concrete flood channels of Los Angeles, lined in the 1930s after the 1938 flood: miles of sloped grey wall. | A chain-link fence and coping, the sloped wall with joints, outfall pipes with stains, a waterline band, the floor and a trickle of water. |
| **Roll-down gate** | Storefront shutters, down after closing, long a canvas (and the reason New York phased out solid gates). | Slats (a lit lip, the face, a groove), guide rails, a lock bar, brick piers between storefronts, rust, grime. |

- **Wear** (Fresh, Worn, Wrecked) adds cracks, rust, stains, buff patches and missing bits; **New variant**
  re-seeds the spot. Masonry hangs off a fixed grid from the top left, so a resize never moves a brick; vehicles
  and the channel are laid out to the board's height, wheels and track always on screen.
- **Same look as the site:** cells are the paint's square cells, each a 2 × 2 dither of `░ ▒ ▓ █`. Colours are
  **theme tokens mixed into `--bg-primary`** (`SLOT_TOKENS` in `src/data/canvas.ts`): `--ui` faces, `--ui-3`
  mortar and rails, `--ui-2` chips and water, `--title-x1` rust, `--title-x2` shadow and glass, `--title-ink`
  cracks, `--white` glints. So a spot is dark and moody (paint pops on it) and re-colours with the theme.
  Pink (`--accent`) is never used in a spot.
- **Tooth:** each cell records how much spray sticks: mortar ~0.6, cracks 0.15, gate grooves 0.55, water 0.
  Light coats let the texture show through; more passes cover it.

**Spots v2 (R95, user direction 2026-12-10: "not immediately clear that it is a train"):** vehicles stand on a
track in a night yard (a skyline with lit windows and water tanks, yard lights on poles, ballast, a weed or two),
with the car's end, the coupler gap and the car before always in view. **R96 (user direction 2026-12-10: more
canvas, less sky):** the car is sized from the board's height, at a real car's proportions: about a quarter of the
board is sky (the skyline stays), a thin strip is track, the rest is the car and its trucks. It runs off the right
edge, so the side is as big as the screen allows, the way a whole-car piece fills a car. Shading uses
**tone ramps** (`STEEL`, `GREY`, `FREIGHT`): a shade lands between two neighbouring slots at one of the dither's
levels, with a little noise per cell, so curved roofs, wheels and sheen are gradients in `░ ▒ ▓ █`, still only the
theme's tokens. Text is a 3 × 5 stencil font at cell size. A wheel is a bright tread round a dark plate, which
reads at any size.

**Synthwave sunset (R97, user direction 2026-12-10):** over the train spots the sky is about a **fifth** of the
board. In themes whose colours suit it, **Burner** and **Sunset**, a synthwave sun sets behind the skyline and the
car:
- The low sky glows with a haze.
- The sun is yellow at the top, then orange, then magenta, cut by horizontal stripes that thicken toward the
  horizon. The buildings are silhouetted in front of it, and the yard lights stay clear of it.
- It's kept small: a radius of at most 10% of the board's width (14% on a phone), against the half-screen suns of
  the genre. Every part is still `░ ▒ ▓ █` cells.

Its colours are the tokens `--sun-top`, `--sun-mid`, `--sun-bottom` and `--sun-haze`, set from the spray palette
in `canvas.css` (so pages don't carry them), and only for those two themes. A theme without them (Mint, DEFCON,
Phosphor) keeps the plain night sky: blue, cyan or green under a magenta sun would fight the palette. A theme change
redraws the spot.

**Paint physics v3 (R94):** the paint feels the spot. All of it is pure code in `src/lib/paint/` (unit-tested);
the page's paint is a smooth wall that soaks nothing, so it keeps its feel.
- **Tooth:** a coat lands × the cell's tooth: a mortar joint takes ~60% of a pass, a crack 15%, water nothing.
  Spray across brick and the joints stay lighter until more passes fill them, as on a real wall.
- **Absorb:** porous surfaces drink the wet load (brick .35, concrete .45, channel .4; steel ~0, subway 0), so
  the same hold drips less and shorter on masonry than on a train. Shown in the R94 shots.
- **Runs feel the surface:** head speed × slip × slope (the channel's sloped wall .7, smooth steel 1.1–1.2), and
  it catches crossing a recess (× 0.45 + 0.55·tooth): slower across each mortar joint or gate groove. A run that
  meets running water (the channel's stream, tooth 0) ends there: the water carries it off.
- **Can pressure:** a can's propellant cools as it boils off, and a cold can has less pressure. After 2.5s of
  continuous spray the output falls 6% a second, to 62%, and it **sputters**: droplets drop out of the pass and
  now and then come out as a heavy spit (a dot in `█`). Letting go warms it back (time constant 1s), so pulsing the
  cap, as writers do, keeps it strong. The first time it gets cold the status says so. The block pen is a marker,
  not a can: no pressure. This applies on the page too, but a 2.5s grace means a normal stroke never feels it.
- **Kept paint** is restored as it was sprayed: the texture isn't applied a second time.
- **Cost:** a stamp's cells and distances are cached per cap, width and mist, so a stamp no longer computes a
  distance for every cell of its box: a full-width jumbo stamp 318 → 175 µs, a chisel 9 → 2 µs (Node, same
  cells and random draws as before: a test checks every cap at every width).

**Canvas mode (R93):**
- **Paint menu → Open canvas** opens a full-screen dialog: a bar (spot, **Paint**, **Export PNG**, ✕) over the
  spot. Paint goes on with the page's engine: same caps, colours, drips and menu. In the canvas the menu hides
  "Paint on the page" and "Open canvas".
- **Kept by default** (the page's paint fades by default): each spot keeps its own paint in localStorage, so a
  visitor can come back to a piece. Keep paint off makes it fade, as on the page. Clear wipes the spot's paint.
- **Spot menu:** a live thumbnail of each spot, its description, wear, and **New variant**.
- **Export:** the spot and the paint, nearest-neighbour at 4 px per dither dot (1920 × 1080 screen → a
  2560 × 1352 PNG), named `graffiti-<spot>-<date>.png`. No watermark: the art is the visitor's.
- Under reduced motion there's no paint, so no canvas (it closes if motion is turned off while open).

Sources (research, 2026-12-10): [Graffiti in New York City](https://en.wikipedia.org/wiki/Graffiti_in_New_York_City),
[Clean Trains (99% Invisible)](https://99percentinvisible.org/episode/clean-trains/),
[Getting Up, Staying Up: graffiti in the L.A. River (PBS SoCal)](https://www.pbssocal.org/confluence/getting-up-staying-up-history-of-graffiti-in-the-la-river),
[Los Angeles River](https://en.wikipedia.org/wiki/Los_Angeles_River),
[New York's metal gates as street art (Fast Company)](https://www.fastcompany.com/3054281/artists-are-turning-new-york-citys-ugly-metal-gates-into-stunning-street-art),
[Railroading and graffiti (Trains)](https://www.trains.com/trn/videos-photos/photos/photo-galleries/railroading-and-the-illegal-art-of-graffiti).

## What art may never do

- Sit behind body copy, form fields or the terminal text. Art lives in headers, margins, separators and the
  hero, on its own rows. (The one exception is paint the visitor sprays themselves, above.)
- Move under the pointer on its own, or shift layout after load. No CLS from art. Movement the user starts is
  fine: grabbing `[data-drag]` art, hovering a card or a divider to pour its drips.
- Animate when motion is off. Every animation stops under `data-reduce-motion` (the OS setting or the accessibility
  menu).
  - Allowed (user OK, 2026-10-12): drips pouring on hover/focus (R12, R17), page transitions, card
    tilt/press, and draggable art (R13).
  - Nothing ambient: no drops recur on their own.
  - Never a rAF loop: compositor-only transforms/opacity via CSS or WAAPI (Motion).
- Hijack touch scrolling. Large art is draggable with a mouse only (`data-drag="fine"`); only small pieces
  (the avatar) take touch drags.
- Be the only carrier of meaning. Every art title is `aria-hidden` with a real `<h1>/<h2>` (sr-only) next to it.
- Overflow. Art scales to fit its container (`--cols`-based font-size) down to 320px wide; below its legible
  minimum it falls back to a smaller piece or plain styled text.

## Interactive motion (R13)

- **Springs:** Motion's `spring()` is rendered to CSS `linear()` easings (`--spring-snappy`, `--spring-bouncy`
  in `global.css`). CSS-only motion and `fx.ts` therefore share one feel.
- **Page transitions:** cross-document View Transitions, typed `page`. The header stays put, the old page
  drops back and fades, and the new page is sprayed on with a 10-step wipe. Off under reduced motion.
- **Cards:**
  - Up to 760px wide, they tilt toward the mouse (≤ 5°/7°) and spring back level.
  - Wider cards only lift.
  - All cards squash on press, and buttons squash too.
- **Draggable art** (`[data-drag]`): the hero name, the 404 piece (mouse only) and the avatar (any pointer).
  They stretch against a rubber band and snap home on a Motion spring. In the Plain style the title stays
  put and selectable.
- **Entrances (R117, R118):** once per page view, short, and only transform or opacity.
  - Things in a set arrive one after another, about 90ms apart (`--i` sets the order): stat tiles and featured cards
    stamp in, phone menu rows slide in.
  - The job stripe is drawn by scrolling (a CSS scroll timeline), so it follows the reader and never runs ahead.
  - On anything that also lifts or tilts, use the `translate` and `scale` properties and leave `transform` alone.
  - Text that types itself out is in the page from the first paint and is only uncovered (R91), so nothing moves and
    it reads without JavaScript.
- **Photo viewer:** previous and next buttons, the arrow keys, and a sideways swipe do the same thing.

## Future (not built)

The `tac` plugin from terminalart.club could produce an **animated** hero piece (e.g. a spray can tagging the
name, rendered as cell frames). Out of scope for now. If it's ever wanted: plan the piece and frame budget first,
ask the user, run it outside the repo, and ship frames as a static, reduced-motion-aware asset, never as a
runtime Python/uv dependency.
