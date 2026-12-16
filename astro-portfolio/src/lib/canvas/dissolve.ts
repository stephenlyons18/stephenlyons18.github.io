/**
 * The dither dissolve into the canvas (R99). The page going away is masked by an ordered (Bayer)
 * dither that loses one more cell of every 4 × 4 block each step, █ to ▓ to ▒ to ░ to gone, so the
 * canvas shows through it cell by cell. Pure: canvas.astro renders it into the canvas page's own
 * <style> at build time, so no other page carries it.
 *
 * Built from CSS gradients, not images: an image mask (even a data URI) isn't decoded in time for
 * a view transition's first frames, and the old page would vanish at once. A 4 × 4 Bayer level is
 * two 2 × 2 Bayer patterns at two scales (threshold = 4 × fine + coarse), and a 2 × 2 pattern is
 * one conic-gradient with hard quadrants; mask-composite joins them.
 */

/** The 2 × 2 Bayer matrix, row-major: top-left 0, top-right 2, bottom-left 3, bottom-right 1. */
export const BAYER2 = [0, 2, 3, 1] as const;
/** The 4 × 4 one it builds (4 × fine + coarse), row-major: the step each cell drops out at. */
export const BAYER4 = Array.from({ length: 16 }, (_, i) => {
    const x = i % 4;
    const y = i >> 2;
    return 4 * BAYER2[(y % 2) * 2 + (x % 2)]! + BAYER2[(y >> 1) * 2 + (x >> 1)]!;
});

const FULL = 'linear-gradient(#000,#000)';
const NONE = 'linear-gradient(transparent,transparent)';
/** Quadrants of a conic-gradient from 12 o'clock, clockwise, as 2 × 2 cells: TR, BR, BL, TL. */
const QUAD_CELL = [1, 3, 2, 0] as const;

/** A tile showing the cells of a 2 × 2 block whose Bayer value passes `keep`. */
export function quads(keep: (b: number) => boolean): string {
    const on = QUAD_CELL.map((cell) => keep(BAYER2[cell]!));
    if (on.every(Boolean)) return FULL;
    if (!on.some(Boolean)) return NONE;
    const c = (k: number) => (on[k] ? '#000' : 'transparent');
    return `conic-gradient(${c(0)} 0% 25%,${c(1)} 25% 50%,${c(2)} 50% 75%,${c(3)} 75% 100%)`;
}

/** Is cell i (row-major in a 4 × 4 block) still shown at `level` (0 all, 16 none)? */
export const kept = (i: number, level: number) => BAYER4[i]! >= level;

/**
 * The mask at `level` (0–16) for `cell`-px cells: cells whose fine value is past q, plus those at q
 * whose coarse value reaches r (level = 4q + r). Layers top first, composited bottom up.
 */
export function levelMask(level: number, cell: number): string {
    if (level <= 0) return `mask-image:${FULL};mask-size:auto`;
    if (level >= 16) return `mask-image:${NONE};mask-size:auto`;
    const q = level >> 2;
    const r = level & 3;
    const fine = `${cell * 2}px ${cell * 2}px`;
    const coarse = `${cell * 4}px ${cell * 4}px`;
    if (!r) return `mask-image:${quads((b) => b >= q)};mask-size:${fine};mask-composite:add`;
    return (
        `mask-image:${quads((b) => b > q)},${quads((b) => b >= r)},${quads((b) => b === q)};` +
        `mask-size:${fine},${coarse},${fine};mask-composite:add,intersect,add`
    );
}

/**
 * Keyframes `name` stepping through all 17 levels: out (shown → gone) or, reversed, in. Each
 * keyframe holds until the next (step-end), so it steps rather than cross-fading the gradients.
 */
export function dissolveKeyframes(name: string, cell: number, out = true): string {
    const frames: string[] = [];
    for (let k = 0; k <= 16; k++)
        frames.push(
            `${((k / 16) * 100).toFixed(2)}%{${levelMask(out ? k : 16 - k, cell)};animation-timing-function:step-end}`,
        );
    return `@keyframes ${name}{${frames.join('')}}`;
}

/** Seconds the dissolve takes, and the cell it dissolves in (CSS px). */
export const DISSOLVE_S = 0.68;
export const DISSOLVE_CELL = 8;

/**
 * The canvas page's transition CSS. With a cross-document view transition (typed `canvas` by the
 * page's pagereveal script) the canvas dissolves in over the old page, the header staying put.
 * Without one (a browser that doesn't do them), the canvas itself dissolves in (`html.canvas-enter`).
 */
export function dissolveCss(): string {
    const c = DISSOLVE_CELL;
    const run = `${DISSOLVE_S}s linear both`;
    return [
        dissolveKeyframes('canvas-dither-in', c, false),
        // The new page is drawn over the old one: it dissolves in, cell by cell, as the old one
        // dissolves out under it; no blending, so a cell is one page or the other. :root outranks
        // the site's own html:…(page) rules, which load after this.
        `:root:active-view-transition-type(canvas)::view-transition-new(root){animation:canvas-dither-in ${run};mask-repeat:repeat;mix-blend-mode:normal}`,
        `:root:active-view-transition-type(canvas)::view-transition-old(root){animation:none;mix-blend-mode:normal}`,
        `:root:active-view-transition-type(canvas)::view-transition-group(site-header){animation:none}`,
        `html.canvas-enter .canvas{animation:canvas-dither-in ${run};mask-repeat:repeat}`,
        `html[data-reduce-motion].canvas-enter .canvas{animation:none}`,
    ].join('\n');
}
