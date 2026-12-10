/**
 * Canvas surfaces (R92): pixel-art graffiti spots, drawn as cells of the site's ANSI dither.
 *
 * A surface is a grid of square cells (the same cells paint lands on). Each cell has a shade level
 * (0 none, ░ ▒ ▓ █ as 1–4 lit dots of a 2 × 2 dither, the wall's own ramp), a colour slot for the lit
 * dots, a slot for the unlit ones, and a **tooth**: how much of a coat of spray sticks there (0–1).
 * Recessed mortar, cracks, pits and gate grooves have less tooth, so light coats let the texture show
 * through, as on a real wall; water has none.
 *
 * Pure and deterministic: the same id, size, seed and wear always give the same cells. Masonry
 * features hang off a fixed grid from the top left, so a resize never moves a brick; vehicles and the
 * channel are laid out to the board's height, so they fit any screen.
 */
import { SLOT, SLOT_TOKENS, type Slot, type SurfaceId } from '../../data/canvas';
import { BL, BR, LEVEL_MASK, TL, TR } from '../paint/spray';
import { rng } from '../ansi/grid';

export interface SurfaceMap {
    cols: number;
    rows: number;
    /** Shade level per cell, 0–4. */
    level: Uint8Array;
    /** Slot of the lit dots, and of the unlit ones. */
    dot: Uint8Array;
    base: Uint8Array;
    /** How much spray sticks, 0–255 (255 = all of it). */
    tooth: Uint8Array;
}

/** A hash of a cell and a seed → [0, 1). */
export function hash3(x: number, y: number, s: number): number {
    let t =
        Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
    t = Math.imul(t ^ (t >>> 15), 0x85ebca6b);
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
    return ((t ^ (t >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth value noise in [0, 1): `scale` cells per lattice step. */
export function noise(x: number, y: number, scale: number, s: number): number {
    const fx = x / scale;
    const fy = y / scale;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const u = fx - ix;
    const v = fy - iy;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const a = hash3(ix, iy, s);
    const b = hash3(ix + 1, iy, s);
    const c = hash3(ix, iy + 1, s);
    const d = hash3(ix + 1, iy + 1, s);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Writes cells, ignoring any outside the grid. */
class Painter {
    readonly m: SurfaceMap;
    constructor(cols: number, rows: number) {
        const n = cols * rows;
        this.m = {
            cols,
            rows,
            level: new Uint8Array(n),
            dot: new Uint8Array(n),
            base: new Uint8Array(n),
            tooth: new Uint8Array(n).fill(255),
        };
    }
    put(x: number, y: number, level: number, dot: Slot, base: Slot = SLOT.bg, tooth = 1): void {
        const { cols, rows } = this.m;
        if (x < 0 || y < 0 || x >= cols || y >= rows) return;
        const i = y * cols + x;
        this.m.level[i] = level;
        this.m.dot[i] = dot;
        this.m.base[i] = base;
        this.m.tooth[i] = Math.round(clamp(tooth, 0, 1) * 255);
    }
    /** Fill a box (inclusive of x0/y0, exclusive of x1/y1). */
    box(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        level: number,
        dot: Slot,
        base: Slot = SLOT.bg,
        tooth = 1,
    ): void {
        for (let y = Math.max(0, y0); y < Math.min(this.m.rows, y1); y++)
            for (let x = Math.max(0, x0); x < Math.min(this.m.cols, x1); x++)
                this.put(x, y, level, dot, base, tooth);
    }
    /** A shade `t` (0–1) on `ramp`, dithered per cell (`jitter` in quarter levels). */
    tone(x: number, y: number, t: number, ramp: Ramp, tooth = 0.97, jitter = 0.8): void {
        const n = ramp.length - 1;
        const v = clamp(
            Math.round(clamp(t, 0, 1) * n * 4 + (hash3(x, y, 77) - 0.5) * jitter),
            0,
            n * 4,
        );
        const i = Math.min(n - 1, v >> 2);
        this.put(x, y, v - i * 4, ramp[i + 1]!, ramp[i]!, tooth);
    }
    /** Stencil text, `scale` cells per font pixel; only the lit pixels are written. Returns its width. */
    text(x: number, y: number, str: string, dot: Slot, scale = 1, tooth = 0.97): number {
        let cx = x;
        for (const ch of str) {
            const g = FONT[ch] ?? 0;
            for (let r = 0; r < 5; r++)
                for (let c = 0; c < 3; c++)
                    if (g & (1 << (14 - r * 3 - c)))
                        for (let k = 0; k < scale * scale; k++)
                            this.put(
                                cx + c * scale + (k % scale),
                                y + r * scale + Math.floor(k / scale),
                                4,
                                dot,
                                dot,
                                tooth,
                            );
            cx += 4 * scale;
        }
        return cx - x - scale;
    }
    /**
     * A crack: a jagged walk mostly downward from (x, y), `len` cells, an occasional branch. Paint
     * barely gets into it, so it shows through every coat.
     */
    crack(x: number, y: number, len: number, rand: () => number, depth = 0): void {
        let dx = rand() < 0.5 ? -1 : 1;
        for (let k = 0; k < len; k++) {
            this.put(x, y, k % 5 === 4 ? 3 : 4, SLOT.ink, SLOT.bg, 0.15);
            if (rand() < 0.3) dx = -dx;
            if (rand() < 0.55) x += dx;
            else y += 1;
            if (rand() < 0.35) y += 1;
            if (depth < 1 && rand() < 0.05)
                this.crack(x, y, Math.floor(len * 0.4), rand, depth + 1);
        }
    }
}

// ── Shading (R95) ────────────────────────────────────────────────────────────────────────────────
/**
 * A ramp of slots, dark to light. `Painter.tone` places a value 0–1 on it: between two neighbouring
 * slots at one of the dither's levels, so a ramp of four slots has 13 steps, and a little noise per
 * cell turns banded steps into a dithered gradient (curved roofs, wheels, sheen).
 */
type Ramp = readonly Slot[];
/** Stainless and painted steel, glass. */
const STEEL: Ramp = [SLOT.bg, SLOT.faceLo, SLOT.face, SLOT.glint];
/** Concrete, ballast, poles: the neutral greys. */
const GREY: Ramp = [SLOT.bg, SLOT.body, SLOT.glint];
/** A freight car's paint. */
const FREIGHT: Ramp = [SLOT.bg, SLOT.deep, SLOT.rust, SLOT.glint];

/** A 3 × 5 stencil font (rows top to bottom, 3 bits each) for car numbers and reporting marks. */
const FONT: Record<string, number> = {};
for (const [ch, bits] of Object.entries({
    '0': '111101101101111',
    '1': '010110010010111',
    '2': '111001111100111',
    '3': '111001011001111',
    '4': '101101111001001',
    '5': '111100111001111',
    '6': '111100111101111',
    '7': '111001010010010',
    '8': '111101111101111',
    '9': '111101111001111',
    A: '010101111101101',
    B: '110101110101110',
    C: '011100100100011',
    D: '110101101101110',
    E: '111100110100111',
    F: '111100110100100',
    G: '011100101101011',
    H: '101101111101101',
    I: '111010010010111',
    J: '001001001101010',
    K: '101101110101101',
    L: '100100100100111',
    M: '101111111101101',
    N: '110101101101101',
    O: '010101101101010',
    P: '110101110100100',
    Q: '010101101110011',
    R: '110101110101101',
    S: '011100010001110',
    T: '111010010010010',
    U: '101101101101111',
    V: '101101101101010',
    W: '101101111111101',
    X: '101101010101101',
    Y: '101101010010010',
    Z: '111001010100111',
    '-': '000000111000000',
    '.': '000000000000010',
}))
    FONT[ch] = parseInt(bits, 2);

// ── Brick ────────────────────────────────────────────────────────────────────────────────────────
/** A brick is 7 × 2 cells plus a cell of mortar each way (about a real brick's 3.5 : 1). */
export const BRICK_W = 8;
export const BRICK_H = 3;

function brick(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const course = Math.floor(y / BRICK_H);
            const off = course % 2 ? BRICK_W / 2 : 0;
            const r = hash3(x, y, s);
            if (y % BRICK_H === BRICK_H - 1 || (x + off) % BRICK_W === BRICK_W - 1) {
                // Mortar is recessed: less spray reaches it. Some has crumbled out.
                if (r < 0.06 + 0.06 * wear) p.put(x, y, 0, SLOT.bg, SLOT.ink, 0.4);
                else p.put(x, y, 1, SLOT.line, SLOT.bg, 0.62);
                continue;
            }
            const b = hash3(Math.floor((x + off) / BRICK_W), course, s + 1);
            if (b < 0.012 * wear) p.put(x, y, r < 0.4 ? 1 : 0, SLOT.deep, SLOT.ink, 0.45);
            else if (r < 0.03 + 0.04 * wear) p.put(x, y, 2, SLOT.chip, SLOT.bg, 0.8);
            else p.put(x, y, b < 0.22 ? 2 : 3, b > 0.82 ? SLOT.faceLo : SLOT.face, SLOT.bg, 0.95);
        }
    buffs(p, s, wear);
}

/**
 * Buff patches: flat rectangles of grey where someone rolled paint over old tags. A smooth coat, so
 * spray takes on it evenly.
 */
function buffs(p: Painter, s: number, wear: number, ramp?: Ramp): void {
    if (!wear) return;
    const R = 48;
    for (let ry = 0; ry * R < p.m.rows; ry++)
        for (let rx = 0; rx * R < p.m.cols; rx++) {
            if (hash3(rx, ry, s + 7) > 0.22 * wear) continue;
            const rand = rng(Math.floor(hash3(rx, ry, s + 8) * 2 ** 32));
            const w = 10 + Math.floor(rand() * 22);
            const h = 5 + Math.floor(rand() * 12);
            const x0 = rx * R + Math.floor(rand() * (R - w));
            const y0 = ry * R + Math.floor(rand() * (R - h));
            for (let y = y0; y < y0 + h; y++)
                for (let x = x0; x < x0 + w; x++) {
                    // A roller leaves a ragged edge.
                    const edge = x === x0 || x === x0 + w - 1 || y === y0 || y === y0 + h - 1;
                    if (edge && hash3(x, y, s + 9) < 0.5) continue;
                    // On concrete, a flat coat a shade off the wall, no texture through it.
                    if (ramp) p.tone(x, y, edge ? 0.55 : 0.6, ramp, 1, 0.2);
                    else p.put(x, y, edge ? 3 : 4, SLOT.body, SLOT.bg, 1);
                }
        }
}

// ── Concrete ─────────────────────────────────────────────────────────────────────────────────────
/**
 * A board-formed retaining wall, poured in lifts: a horizontal lift line every PANEL_H rows (the
 * cold joint between pours), a tooled control joint every PANEL_W cells, form-tie holes on a grid,
 * the faint grain of the form boards. Cracks start at ties and joints, wander down, branch, taper
 * and stop at the next joint (that's what control joints are for). Wear adds map cracking,
 * spalls with rusting rebar, rust bleed from the ties, water stains and white efflorescence.
 */
export const PANEL_W = 96;
export const PANEL_H = 36;
const TIE = 12;

function concrete(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    const shade = new Float32Array(cols * rows);
    // Base: pour-to-pour tone, the form boards' grain, mottling, aggregate and bug holes.
    for (let y = 0; y < rows; y++) {
        const lift = Math.floor(y / PANEL_H);
        const board = Math.floor(y / 6);
        for (let x = 0; x < cols; x++) {
            const bay = Math.floor(x / PANEL_W);
            const r = hash3(x, y, s);
            let t =
                0.66 +
                (hash3(bay, lift, s + 1) - 0.5) * 0.08 +
                (noise(x, y, 22, s + 2) - 0.5) * 0.16 +
                (hash3(x >> 1, y >> 1, s + 3) - 0.5) * 0.07 +
                (hash3(Math.floor(x / 24), board, s + 4) - 0.5) * 0.05;
            if (y % 6 === 5 && noise(x, board, 7, s + 5) > 0.45) t -= 0.05; // board seam
            if (r < 0.02)
                t += 0.1; // a pale stone in the aggregate
            else if (r > 0.985) t -= 0.14; // a bug hole
            shade[y * cols + x] = t;
        }
    }
    const at = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < cols && y < rows ? y * cols + x : -1;
    const add = (x: number, y: number, d: number) => {
        const i = at(x, y);
        if (i >= 0) shade[i]! += d;
    };
    const tooth = new Float32Array(cols * rows).fill(0.92);
    const crackAt = new Uint8Array(cols * rows); // 0 none, 1 hairline, 2 open, 3 wide

    // Map cracking (crazing): a fine polygon net where the surface dried too fast. A jittered
    // point per 7 × 7 block (computed once); a cell on the border between two points' regions.
    const craze = 0.78 - 0.1 * wear;
    const G = 7;
    const gw = Math.ceil(cols / G) + 2;
    const gh = Math.ceil(rows / G) + 2;
    const ptX = new Float32Array(gw * gh);
    const ptY = new Float32Array(gw * gh);
    for (let gy = -1; gy < gh - 1; gy++)
        for (let gx = -1; gx < gw - 1; gx++) {
            const k = (gy + 1) * gw + gx + 1;
            ptX[k] = (gx + hash3(gx, gy, s + 7)) * G;
            ptY[k] = (gy + hash3(gx, gy, s + 8)) * G;
        }
    let crazeOn = -1;
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const gx = Math.floor(x / G);
            const gy = Math.floor(y / G);
            // Where it crazes is smooth and slow, so one look per block is enough.
            if (x % G === 0 || crazeOn < 0)
                crazeOn = noise(gx * G + 3, gy * G + 3, 30, s + 6) < craze ? 0 : 1;
            if (!crazeOn) continue;
            let d1 = 1e9;
            let d2 = 1e9;
            for (let j = 0; j <= 2; j++)
                for (let i = 0; i <= 2; i++) {
                    const k = (gy + j) * gw + gx + i;
                    const d = (x - ptX[k]!) ** 2 + (y - ptY[k]!) ** 2;
                    if (d < d1) [d1, d2] = [d, d1];
                    else if (d < d2) d2 = d;
                }
            if (Math.sqrt(d2) - Math.sqrt(d1) < 0.9) {
                shade[y * cols + x]! -= 0.16;
                tooth[y * cols + x] = 0.7;
            }
        }

    // Cracks, per bay and lift, clipped to it: they stop at the joints.
    const bays = Math.ceil(cols / PANEL_W);
    const lifts = Math.ceil(rows / PANEL_H);
    const per = [0.9, 1.8, 3][wear]!;
    for (let ly = 0; ly < lifts; ly++)
        for (let bx = 0; bx < bays; bx++) {
            const rand = rng(Math.floor(hash3(bx, ly, s + 9) * 2 ** 32));
            const x0 = bx * PANEL_W + 1;
            const x1 = x0 + PANEL_W - 2;
            const y0 = ly * PANEL_H + 1;
            // A crack can run on across one lift line; the control joints stop it.
            const y1 = y0 + PANEL_H * 2 - 2;
            const n = Math.floor(per + rand());
            for (let k = 0; k < n; k++) {
                // From a tie hole or from the lift line above.
                const fromTie = rand() < 0.5;
                const sx = fromTie
                    ? x0 + 5 + TIE * Math.floor(rand() * (PANEL_W / TIE - 1))
                    : x0 + 2 + Math.floor(rand() * (PANEL_W - 4));
                const sy = fromTie ? y0 + 5 + TIE * Math.floor(rand() * (PANEL_H / TIE)) : y0;
                walkCrack(sx, sy, 2 + (rand() < 0.4 ? 1 : 0), 14 + rand() * 40, 0);
            }
            function walkCrack(cx: number, cy: number, w: number, len: number, depth: number) {
                let a = Math.PI / 2 + (rand() - 0.5) * 1.2; // mostly down
                let fx = cx + 0.5;
                let fy = cy + 0.5;
                for (let i = 0; i < len; i++) {
                    const x = Math.floor(fx);
                    const y = Math.floor(fy);
                    if (x < x0 || x > x1 || y < y0 || y > y1) return;
                    const width = i > len * 0.75 ? 1 : i > len * 0.35 ? Math.min(w, 2) : w;
                    const idx = at(x, y);
                    if (idx >= 0) crackAt[idx] = Math.max(crackAt[idx]!, width);
                    if (width === 3) {
                        const j = at(x + 1, y);
                        if (j >= 0 && x + 1 <= x1) crackAt[j] = Math.max(crackAt[j]!, 2);
                    }
                    a += (rand() - 0.5) * 0.7;
                    a = clamp(a, 0.35, Math.PI - 0.35);
                    fx += Math.cos(a);
                    fy += Math.sin(a) * 0.8 + 0.2;
                    if (depth < 2 && rand() < 0.04)
                        walkCrack(
                            x,
                            y,
                            Math.max(1, width - 1),
                            len * (0.25 + rand() * 0.3),
                            depth + 1,
                        );
                }
            }
        }

    // Spalls: the face broke off (frost, rusting rebar), aggregate showing, rebar in the deep ones.
    const spalls = [0.25, 0.9, 2][wear]!;
    const rustAt = new Uint8Array(cols * rows);
    for (let ly = 0; ly < lifts; ly++)
        for (let bx = 0; bx < bays; bx++) {
            const rand = rng(Math.floor(hash3(bx, ly, s + 10) * 2 ** 32));
            const n = Math.floor(spalls + rand());
            for (let k = 0; k < n; k++) {
                const r = 2 + rand() * (2 + 2.5 * wear);
                const cx = bx * PANEL_W + 4 + Math.floor(rand() * (PANEL_W - 8));
                const cy = ly * PANEL_H + 4 + Math.floor(rand() * (PANEL_H - 8));
                const rebar = r > 3.5;
                const R = Math.ceil(r * 1.3);
                for (let dy = -R; dy <= R; dy++)
                    for (let dx = -R; dx <= R; dx++) {
                        const ang = Math.atan2(dy, dx);
                        const edge = r * (0.75 + 0.5 * noise(ang * 3 + 10, k, 1, s + 11));
                        const d = Math.hypot(dx, dy * 1.3);
                        const i = at(cx + dx, cy + dy);
                        if (i < 0 || d > edge || Math.floor((cy + dy) / PANEL_H) !== ly) continue;
                        // Light from above: the upper wall of the hollow is in shadow, the lower lit.
                        const rim = d > edge - 1.1;
                        let t = 0.3 + (hash3(cx + dx, cy + dy, s + 12) - 0.5) * 0.36;
                        if (rim) t = dy < 0 ? 0.1 : 0.78;
                        shade[i] = t;
                        tooth[i] = 0.5;
                        if (rebar && dy === 0 && Math.abs(dx) < edge - 1) rustAt[i] = 3;
                    }
                if (rebar)
                    for (let dx = -Math.floor(r) + 1; dx < r - 1; dx++) {
                        if (hash3(cx + dx, cy, s + 13) > 0.5) continue;
                        const len = 3 + Math.floor(hash3(cx + dx, cy, s + 14) * (6 + 6 * wear));
                        for (let k2 = Math.ceil(r); k2 < len + r; k2++) {
                            const i = at(cx + dx, cy + k2);
                            if (i >= 0 && hash3(cx + dx, cy + k2, s + 15) > (k2 - r) / len)
                                rustAt[i] = Math.max(rustAt[i]!, 1);
                        }
                    }
            }
        }

    // Tie holes (and, worn, the rust that bleeds from them), and stains from the lift lines.
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const tie = x % TIE === 6 && (y % PANEL_H) % TIE === 6;
            if (!tie) continue;
            const plugged = hash3(x, y, s + 16) < 0.25;
            if (plugged) {
                for (const [dx, dy] of [
                    [0, 0],
                    [1, 0],
                    [0, 1],
                    [1, 1],
                ])
                    add(x + dx, y + dy, 0.12);
                continue;
            }
            const i = at(x, y)!;
            shade[i] = 0.04;
            tooth[i] = 0.2;
            for (const [dx, dy] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
            ])
                add(x + dx, y + dy, -0.1);
            if (wear && hash3(x, y, s + 17) < 0.15 * wear) {
                const len = 3 + Math.floor(hash3(x, y, s + 18) * 10 * wear);
                for (let k = 1; k <= len; k++) {
                    const j = at(x, y + k);
                    if (j >= 0 && hash3(x, y + k, s + 19) > k / (len + 1))
                        rustAt[j] = Math.max(rustAt[j]!, 1);
                }
            }
        }
    for (let x = 0; x < cols; x++) {
        const h = hash3(x >> 1, 0, s + 20);
        if (h > 0.08 + 0.1 * wear) continue;
        const len = 4 + Math.floor(hash3(x >> 1, 1, s + 21) * (10 + 14 * wear));
        for (let ly = 0; ly * PANEL_H < rows; ly++)
            for (let k = 1; k < len; k++) {
                if (hash3(x, ly * PANEL_H + k, s + 22) < k / len) continue;
                add(x, ly * PANEL_H + k, -0.12);
            }
    }
    // Efflorescence: water through a crack leaves white salt below it.
    for (let y = rows - 1; y >= 0; y--)
        for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            if (crackAt[i]! < 2 || hash3(x, y, s + 23) > 0.08 + 0.08 * wear) continue;
            const len = 2 + Math.floor(hash3(x, y, s + 24) * 6);
            for (let k = 1; k <= len; k++)
                if (!crackAt[at(x, y + k)]) add(x, y + k, 0.18 * (1 - k / (len + 1)));
        }

    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            const c = crackAt[i]!;
            if (y % PANEL_H === 0) {
                // The lift line: a dark seam, a lip of grout catching the light under it.
                p.tone(x, y, 0.36, GREY, 0.6, 0.3);
                continue;
            }
            if (x % PANEL_W === 0) {
                p.tone(x, y, 0.16, GREY, 0.45, 0.3); // control joint
                continue;
            }
            if (y % PANEL_H === 1) shade[i]! += 0.1;
            if (x % PANEL_W === 1) shade[i]! -= 0.08;
            if (c) {
                // A crack's broken edge catches the light on one side.
                if (c === 1) p.put(x, y, 2, SLOT.ink, SLOT.body, 0.35);
                else p.put(x, y, c === 3 ? 4 : 3, SLOT.ink, SLOT.deep, 0.12);
                continue;
            }
            if (crackAt[at(x - 1, y)]! >= 2) shade[i]! += 0.08;
            if (crackAt[at(x + 1, y)]! >= 2) shade[i]! -= 0.1;
            if (rustAt[i]) {
                // Rebar shows dark in its hollow; its rust bleeds down the face.
                if (rustAt[i] === 3) p.put(x, y, 4, SLOT.ink, SLOT.ink, 0.6);
                else if (hash3(x, y, s + 25) < 0.55) p.put(x, y, 1, SLOT.rust, SLOT.body, 0.7);
                else p.tone(x, y, shade[i]! - 0.06, GREY, 0.8, 0.5);
                continue;
            }
            p.tone(x, y, shade[i]!, GREY, tooth[i]!, 0.5);
        }
    buffs(p, s, wear, GREY);
}

function panelCracks(p: Painter, s: number, wear: number, pw: number, ph: number, y0 = 0): void {
    const per = [0.6, 1.5, 3][wear]!;
    for (let py = 0; y0 + py * ph < p.m.rows; py++)
        for (let px = 0; px * pw < p.m.cols; px++) {
            const rand = rng(Math.floor(hash3(px, py, s + 6) * 2 ** 32));
            const n = Math.floor(per + rand());
            for (let k = 0; k < n; k++)
                p.crack(
                    px * pw + 2 + Math.floor(rand() * (pw - 4)),
                    y0 + py * ph + 1 + Math.floor(rand() * ph * 0.6),
                    6 + Math.floor(rand() * Math.min(ph, 32) * 0.9),
                    rand,
                );
        }
}

// ── The yard, around vehicles ────────────────────────────────────────────────────────────────────
/**
 * How a vehicle sits on the board: big enough to read (a whole car where the screen is wide
 * enough, its neighbours' ends either side), standing on a track near the bottom.
 */
interface Layout {
    H: number;
    L: number;
    gap: number;
    top: number;
    rail: number;
    x0: number;
}
function layout(cols: number, rows: number, ratio: number, under: number, gapK: number): Layout {
    // The car is the canvas (R96, R97): a fifth of the board is sky (the skyline stays), a thin
    // strip is track and ballast, the rest is the car and its trucks, at a real car's proportions.
    const ground = Math.max(3, Math.round(rows * 0.08));
    const skyRows = Math.max(3, Math.round(rows * 0.2));
    const H = Math.max(4, Math.floor((rows - ground - skyRows) / (1 + under)));
    const L = Math.round(H * ratio);
    const gap = Math.max(2, Math.round(H * gapK));
    const rail = Math.min(rows - 1, rows - ground);
    const top = rail - Math.round(H * (1 + under));
    // A whole car fits: centre it. Usually it doesn't: it runs off the right, and the gap and the
    // end of the car before stay in view on the left, so it still reads as a train.
    const x0 =
        L + 2 * gap + 4 <= cols
            ? Math.floor((cols - L) / 2)
            : gap + Math.max(2, Math.round(cols * (cols < 120 ? 0.22 : 0.06)));
    return { H, L, gap, top, rail, x0 };
}

/** The cars' left edges that touch the board. */
function cars(cols: number, { L, gap, x0 }: Layout): number[] {
    const out: number[] = [];
    for (let X = x0 - Math.ceil(x0 / (L + gap)) * (L + gap); X < cols; X += L + gap) out.push(X);
    return out;
}

/** The sunset's ramp, dark to light: the haze, then the sun's magenta, orange and yellow. */
const SUN: Ramp = [SLOT.haze, SLOT.sunLo, SLOT.sunMid, SLOT.sunHi];

/**
 * A synthwave sunset (R97): the low sky glows with the haze, and a sun half set behind the
 * skyline and the car, yellow at the top to magenta, cut by horizontal stripes that thicken
 * toward the horizon. Kept small: its radius is at most ~12% of the board's width.
 */
function sunset(p: Painter, s: number, carTop: number): [number, number] {
    const { cols } = p.m;
    const h0 = Math.round(carTop * 0.25);
    for (let y = h0; y < carTop; y++) {
        const f = (y - h0) / Math.max(1, carTop - h0);
        for (let x = 0; x < cols; x++) p.tone(x, y, f * f * 0.9, [SLOT.bg, SLOT.haze], 1, 1.4);
    }
    const r = Math.max(
        2,
        Math.min(Math.round((carTop - 3) / 1.2), Math.round(cols * (cols < 120 ? 0.14 : 0.1))),
    );
    const cx = Math.round(cols * (0.55 + 0.25 * hash3(1, 2, s + 81)));
    const cy = carTop - Math.round(r * 0.15); // most of it clears the roof
    const y0 = cy - r;
    // Stripes: from ~40% down the disc, each gap thicker and closer than the one above.
    const gap = new Uint8Array(Math.max(0, carTop - y0));
    let gy = Math.round(r * 0.4);
    let sp = Math.max(3, Math.round(r * 0.24));
    for (let gw = 1; gy < gap.length; gw = Math.min(3, gw + 1)) {
        for (let k = 0; k < gw && gy + k < gap.length; k++) gap[gy + k] = 1;
        gy += gw + sp;
        sp = Math.max(2, sp - 1);
    }
    for (let y = Math.max(0, y0 - 3); y < carTop; y++)
        for (let x = cx - r - 3; x <= cx + r + 3; x++) {
            const d = Math.hypot(x - cx, y - cy);
            if (d > r + 0.3) {
                // A soft glow round the disc.
                if (d < r + 3 && hash3(x, y, s + 82) < 0.45 - (d - r) * 0.14)
                    p.put(x, y, 1, SLOT.sunLo, SLOT.haze, 1);
                continue;
            }
            if (y >= y0 && gap[y - y0]) continue;
            p.tone(x, y, 1 - (0.62 * (y - y0)) / r, SUN, 1, 0.9);
        }
    return [cx, r];
}

/** Night over a yard: stars, a city skyline (lit windows, a water tank or two), yard lights. */
function yard(p: Painter, s: number, carTop: number, horizon: number, sun = false): void {
    const { cols } = p.m;
    sky(p, s, horizon);
    const [sunX, sunR] = sun ? sunset(p, s, carTop) : [-1e9, 0];
    // Buildings rise up to ~60% of the sky over the car's roof.
    const above = Math.max(2, Math.round(carTop * (sun ? 0.45 : 0.62)));
    let x = -Math.floor(hash3(0, 0, s + 50) * 8);
    for (let b = 0; x < cols; b++) {
        const w = 5 + Math.floor(hash3(b, 1, s + 50) * 14);
        const h = horizon - carTop + Math.max(1, Math.round(hash3(b, 2, s + 50) ** 1.6 * above));
        const y0 = horizon - h;
        for (let y = y0; y < horizon; y++)
            for (let xx = Math.max(0, x); xx < Math.min(cols, x + w); xx++) {
                const lit =
                    (xx - x) % 3 === 1 &&
                    (y - y0) % 3 === 1 &&
                    y > y0 &&
                    xx < x + w - 1 &&
                    hash3(xx, y, s + 51) < 0.16;
                if (lit) p.put(xx, y, 2, SLOT.glint, SLOT.body, 1);
                else p.tone(xx, y, 0.2 + (xx === x ? 0.05 : 0), GREY, 1, 0.4);
            }
        if (w > 7 && hash3(b, 3, s + 50) < 0.3) {
            // A rooftop water tank on its legs, a conical lid.
            const tx = x + 2 + Math.floor(hash3(b, 4, s + 50) * (w - 6));
            for (let y = y0 - 5; y < y0 - 2; y++)
                for (let k = 0; k < 4; k++) p.tone(tx + k, y, 0.26, GREY, 1, 0);
            p.tone(tx + 1, y0 - 6, 0.24, GREY, 1, 0);
            p.tone(tx + 2, y0 - 6, 0.24, GREY, 1, 0);
            for (const k of [0, 3])
                for (let y = y0 - 2; y < y0; y++) p.tone(tx + k, y, 0.22, GREY, 1, 0);
        }
        x += w + (hash3(b, 5, s + 50) < 0.3 ? 1 + Math.floor(hash3(b, 6, s + 50) * 3) : 0);
    }
    // Yard lights on tall poles, a soft glow round each lamp.
    for (let k = 0; k < Math.max(1, Math.round(cols / 160)); k++) {
        let px = Math.floor(
            ((k + 0.3 + hash3(k, 7, s + 50) * 0.4) * cols) / Math.max(1, Math.round(cols / 160)),
        );
        // Never across the sun.
        if (Math.abs(px - sunX) < sunR + 6) px = sunX + (px < sunX ? -1 : 1) * (sunR + 6);
        const py = Math.max(2, Math.round(carTop * 0.3));
        for (let y = py; y < horizon; y++) p.tone(px, y, 0.3, GREY, 0.9, 0);
        for (let dy = -3; dy <= 3; dy++)
            for (let dx = -4; dx <= 4; dx++) {
                const d = Math.hypot(dx, dy * 1.4);
                if (d < 1.2) p.put(px + dx, py + dy, 4, SLOT.glint, SLOT.glint, 1);
                else if (d < 4.2 && hash3(px + dx, py + dy, s + 52) < 0.6 - d * 0.12)
                    p.put(px + dx, py + dy, 1, SLOT.glint, SLOT.bg, 1);
            }
    }
}

/** The track: a lit rail head (full width), its web, sleepers and ballast, a weed or two. */
function track(p: Painter, s: number, y: number): void {
    const { cols, rows } = p.m;
    for (let x = 0; x < cols; x++) p.put(x, y, 3, SLOT.glint, SLOT.deep, 0.9);
    for (let x = 0; x < cols; x++) p.tone(x, y + 1, 0.24, GREY, 0.8);
    for (let yy = y + 2; yy < rows; yy++)
        for (let x = 0; x < cols; x++) {
            const tie = x % 9 < 6 && yy <= y + 3;
            const r = hash3(x >> 1, yy, s + 11);
            if (tie) p.tone(x, yy, yy === y + 2 ? 0.4 : 0.28, GREY, 0.8);
            else if (r < 0.04 && yy < y + 6)
                p.put(x, yy, 2, SLOT.line, SLOT.bg, 0.8); // weeds
            else p.tone(x, yy, 0.12 + r * 0.32 - (yy - y) * 0.01, GREY, 0.6, 1.4);
        }
}

/** A shaded steel wheel, lit from the top left: tread, plate, hub. */
function wheel(p: Painter, cx: number, cy: number, r: number, ramp: Ramp = STEEL): void {
    const R = Math.ceil(r);
    for (let y = -R; y <= R; y++)
        for (let x = -R; x <= R; x++) {
            const d = Math.hypot(x, y);
            if (d > r + 0.35) continue;
            const light = -(x + y) / (r * 2.8);
            // A bright tread round a dark plate reads as a wheel at any size.
            let t = 0.28 + light * 0.45;
            if (d > r - 1) t = 0.56 + light * 0.35;
            else if (d > r - 2 && r >= 4) t = 0.1;
            else if (d < Math.max(0.8, r * 0.3)) t = 0.62 + light * 0.3;
            p.tone(cx + x, cy + y, t, ramp, 0.85);
        }
}

/** Night sky over a vehicle or a channel: the dark wall with a rare speck. */
function sky(p: Painter, s: number, y1: number): void {
    for (let y = 0; y < y1; y++)
        for (let x = 0; x < p.m.cols; x++)
            if (hash3(x, y, s + 12) < 0.012) p.put(x, y, 1, SLOT.glint, SLOT.bg, 1);
}

/** Fill a box with a shade (exclusive ends). */
function shadeBox(
    p: Painter,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    t: number,
    ramp: Ramp,
    tooth = 0.9,
): void {
    for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) p.tone(x, y, t + (y === y0 ? 0.15 : 0), ramp, tooth);
}

/** Old tags somebody buffed: a ghost of the scribble, a shade off the panel. */
function ghosts(
    p: Painter,
    s: number,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    n: number,
    read: (x: number, y: number) => number,
    ramp: Ramp,
): void {
    for (let k = 0; k < n; k++) {
        const rand = rng(Math.floor(hash3(x0, k, s + 60) * 2 ** 32));
        let x = x0 + Math.floor(rand() * (x1 - x0));
        let y = y0 + Math.floor(rand() * (y1 - y0));
        let a = rand() * 6.28;
        for (let i = 0; i < 18 + rand() * 30; i++) {
            if (x >= x0 && x < x1 && y >= y0 && y < y1) p.tone(x, y, read(x, y) - 0.09, ramp);
            a += (rand() - 0.5) * 1.6;
            x = Math.round(x + Math.cos(a) * 1.4);
            y = Math.round(y + Math.sin(a));
        }
    }
}

// ── Freight boxcar ───────────────────────────────────────────────────────────────────────────────
/**
 * A 50-foot boxcar, side on: ribbed steel sides, a sliding door on its tracks, stencilled
 * reporting marks and capacity data (made up), ladders and grab irons at the corners, the brake
 * wheel at one end, three-piece trucks with their springs, knuckle couplers between cars.
 */
function boxcar(p: Painter, s: number, wear: number, o: SurfaceOpts): void {
    const { cols } = p.m;
    const lay = layout(cols, p.m.rows, 4.4, 0.36, 0.06);
    const { H, L, gap, top, rail } = lay;
    const wr = Math.max(2, Math.round(H * 0.11));
    const wy = rail - 1 - wr; // the treads sit on the rail
    const sill = top + H;
    yard(p, s, top, top + Math.round(H * 0.7), o.sun);
    const post = Math.max(5, Math.round(L / 19));
    const dw = Math.round(L * 0.2);
    const d0 = Math.round(L * 0.42);
    const d1 = d0 + dw;
    const rung = Math.max(2, Math.round(H * 0.075));
    const scale = H >= 96 ? 2 : 1;
    for (const X of cars(cols, lay)) {
        const c = Math.round(X / (L + gap));
        const cs = s + c * 101;
        const body = (x: number, y: number) => {
            const cx = x - X;
            const ry = y - top;
            let t = 0.47 + (noise(x, y, 9, cs) - 0.5) * 0.06 - (ry / H) * 0.06;
            if (cx >= d0 && cx < d1) {
                // The door: framed, standing proud, ribbed across.
                const k = ry % Math.max(4, Math.round(H * 0.14));
                if (cx === d0) t = 0.68;
                else if (cx === d1 - 1) t = 0.26;
                else if (k === 0) t = 0.66;
                else if (k === 1) t = 0.34;
                else t = 0.5;
            } else {
                const k = cx % post;
                if (k === 0)
                    t += 0.16; // a side post's lit face
                else if (k === 1) t -= 0.14; // its shadow
            }
            if (ry < 2)
                t = ry === 0 ? 0.7 : 0.3; // roof edge and its shadow
            else if (ry >= H - 2) t = ry === H - 2 ? 0.6 : 0.28; // side sill
            return t;
        };
        for (let ry = 0; ry < H; ry++)
            for (let cx = -1; cx <= L; cx++) {
                const x = X + cx;
                if (x < 0 || x >= cols) continue;
                const y = top + ry;
                if (cx === -1 || cx === L) {
                    if (ry === 0) p.tone(x, y, 0.66, FREIGHT); // the roof overhangs a little
                    continue;
                }
                let t = body(x, y);
                let tooth = 0.96;
                if (wear && cx % post > 1 && noise(x, y, 7, cs + 3) > 0.86 - 0.06 * wear) {
                    t -= 0.18; // rust patches
                    tooth = 0.85;
                }
                if (cx === 0 || cx === L - 1) t -= 0.12;
                p.tone(x, y, t, FREIGHT, tooth);
            }
        // Door tracks top and bottom (the door slides left along them), stops, latch rods.
        for (const ty of [top + 2, sill - 3])
            for (let cx = d0 - dw; cx < d1 + 1; cx++)
                p.tone(X + cx, ty, cx === d0 - dw || cx === d1 ? 0.75 : 0.36, FREIGHT, 0.8);
        for (const lx of [d1 - 3, d0 + 2])
            for (let y = top + Math.round(H * 0.2); y < sill - 4; y++)
                p.tone(X + lx, y, 0.78, FREIGHT, 0.9);
        p.tone(X + d1 - 4, top + Math.round(H * 0.55), 0.78, FREIGHT);
        // Ladders and grab irons at both corners, a stirrup step under each.
        for (const lx of [2, L - 6]) {
            for (let y = top + Math.round(H * 0.18); y < sill + 2; y++) {
                p.tone(X + lx, y, 0.8, FREIGHT, 0.9);
                p.tone(X + lx + 3, y, 0.8, FREIGHT, 0.9);
                if ((y - top) % rung === 0)
                    for (let k = 1; k < 3; k++) p.tone(X + lx + k, y, 0.74, FREIGHT, 0.9);
            }
            p.tone(X + lx, sill + 2, 0.8, FREIGHT);
            p.tone(X + lx + 3, sill + 2, 0.8, FREIGHT);
        }
        // The brake wheel stands off the far end.
        for (let y = top + 1; y < top + Math.max(3, Math.round(H * 0.22)); y++)
            p.tone(X + L, y, 0.62, STEEL);
        // Stencils: reporting marks and number, the capacity block, the consolidated stencil.
        if (H >= 26) {
            // Made-up marks: real reporting marks are 2–4 letters, so five can't be anyone's.
            const MARKS = ['TAGGX', 'DRIPX', 'SPRYX', 'INKSX', 'CAPSX', 'WALLX'];
            const marks = MARKS[Math.floor(hash3(c, 0, s + 70) * MARKS.length)]!;
            const num = String(100000 + Math.floor(hash3(c, 9, s + 70) * 899999));
            const tx = X + Math.max(8, Math.round(L * 0.07));
            const ty = top + Math.round(H * 0.12);
            const patched = wear && hash3(c, 10, s + 70) < 0.45;
            if (patched)
                shadeBox(
                    p,
                    tx - 2,
                    ty - 2,
                    tx + 6 * 4 * scale + 2,
                    ty + 14 * scale + 2,
                    0.58,
                    FREIGHT,
                    0.96,
                );
            p.text(tx, ty, marks, SLOT.glint, scale);
            p.text(tx, ty + 7 * scale, num, SLOT.glint, scale);
            const cy = top + Math.round(H * 0.6);
            const lines = ['CAPY 154000', 'LD LMT 159700', 'LT WT 63300'];
            if (H >= 44)
                lines.forEach((ln, k) =>
                    p.text(
                        tx,
                        cy + k * 6,
                        ln.slice(0, Math.max(0, Math.floor((d0 - (tx - X) - 6) / 4))),
                        SLOT.glint,
                        1,
                    ),
                );
            // The black consolidated-stencil panel on the right, with its lines of small data.
            const bx = X + d1 + Math.round(L * 0.12);
            const by = top + Math.round(H * 0.62);
            const bw = Math.round(L * 0.11);
            const bh = Math.max(4, Math.round(H * 0.18));
            for (let y = by; y < by + bh; y++)
                for (let x = bx; x < bx + bw; x++) {
                    const ln =
                        (y - by) % 2 === 1 &&
                        x > bx &&
                        x < bx + bw - 1 &&
                        y < by + bh - 1 &&
                        hash3(x, y, s + 71) < 0.7;
                    p.put(x, y, ln ? 2 : 4, ln ? SLOT.glint : SLOT.ink, SLOT.ink, 0.95);
                }
        }
        // Reflective squares along the sill.
        for (let k = 1; k < 9; k++) {
            const rx = X + Math.round((L * k) / 9);
            if (rx > X + d0 - 3 && rx < X + d1 + 1) continue;
            for (let i = 0; i < 2; i++) p.put(rx + i, sill - 4, 4, SLOT.glint, SLOT.glint, 0.9);
        }
        if (wear) ghosts(p, cs, X + 6, X + L - 6, top + 4, sill - 4, 3 * wear, body, FREIGHT);
        // Rust streaks run from the post seams.
        if (wear)
            for (let cx = 0; cx < L; cx += post) {
                if (hash3(X + cx, 1, s + 21) > 0.3 * wear) continue;
                const y0 = top + 3 + Math.floor(hash3(X + cx, 2, s + 22) * H * 0.4);
                const len = 4 + Math.floor(hash3(X + cx, 3, s + 23) * H * 0.4);
                for (let y = y0; y < Math.min(sill - 3, y0 + len); y++)
                    if (hash3(X + cx, y, s + 24) > (y - y0) / len)
                        p.tone(X + cx + 2, y, 0.3, FREIGHT, 0.9);
            }
        // Underframe: the centre sill's shadow, the air reservoir, then the trucks.
        shadeBox(
            p,
            X + Math.round(L * 0.2),
            sill,
            X + Math.round(L * 0.8),
            sill + Math.max(1, Math.round(H * 0.05)),
            0.1,
            STEEL,
        );
        const resY = sill + Math.max(1, Math.round(H * 0.05));
        const resH = Math.max(2, Math.round(H * 0.08));
        for (let y = resY; y < resY + resH; y++)
            for (let x = X + Math.round(L * 0.34); x < X + Math.round(L * 0.5); x++)
                p.tone(x, y, 0.45 - ((y - resY) / resH) * 0.3, STEEL, 0.85);
        for (const f of [0.13, 0.87]) freightTruck(p, X + Math.round(L * f), wy, wr);
        // The coupler across the gap.
        const cy = sill - 1;
        for (let x = X + L; x < X + L + gap; x++) {
            p.tone(x, cy, 0.46, STEEL, 0.8);
            p.tone(x, cy + 1, 0.22, STEEL, 0.8);
        }
        shadeBox(
            p,
            X + L + Math.floor(gap / 2) - 1,
            cy - 1,
            X + L + Math.floor(gap / 2) + 1,
            cy + 2,
            0.4,
            STEEL,
        );
    }
    track(p, s, rail);
}

/** A three-piece freight truck: two wheels, the cast side frame with its spring nest, the bolster. */
function freightTruck(p: Painter, tx: number, wy: number, r: number): void {
    const a = Math.round(r * 2.1);
    wheel(p, tx - a, wy, r);
    wheel(p, tx + a, wy, r);
    const half = a + r * 0.35;
    for (let x = Math.round(tx - half); x <= Math.round(tx + half); x++) {
        const u = Math.abs(x - tx) / half;
        // The cast frame: high over the springs in the middle, sloping down to the journals.
        const yTop = Math.round(wy - r * 0.85 + (u > 0.5 ? ((u - 0.5) / 0.5) * r * 0.55 : 0));
        const yBot = Math.round(wy + r * 0.3 - (u > 0.4 ? ((u - 0.4) / 0.6) * r * 0.55 : 0));
        for (let y = yTop; y <= yBot; y++) {
            const win = Math.abs(x - tx) < r * 0.7 && y > yTop + 1 && y < yBot - 1;
            let t = y === yTop ? 0.58 : y === yBot ? 0.14 : 0.38;
            if (win) t = (x - tx + 30) % 3 === 2 ? 0.08 : y % 2 ? 0.55 : 0.22; // springs
            p.tone(x, y, t, STEEL, 0.85);
        }
    }
    for (const jx of [tx - a, tx + a]) {
        const k = Math.max(1, Math.round(r * 0.3));
        shadeBox(p, jx - k, wy - k, jx + k + 1, wy + k, 0.46, STEEL, 0.85);
    }
}

// ── Subway car ───────────────────────────────────────────────────────────────────────────────────
/**
 * A stainless subway car, side on, the kind the old yards painted end to end: a curved roof with
 * its rain gutter, four door pairs, a band of windows (lit inside: the ceiling lights, seat backs,
 * grab poles), a route bullet and a destination sign, fluted steel below the belt rail, car
 * numbers, equipment boxes under the floor, two-wheel trucks, the gangway and coupler between cars.
 */
function subway(p: Painter, s: number, wear: number, o: SurfaceOpts): void {
    const { cols } = p.m;
    const lay = layout(cols, p.m.rows, 5, 0.3, 0.05);
    const { H, L, gap, top, rail } = lay;
    const wr = Math.max(2, Math.round(H * 0.115));
    const wy = rail - 1 - wr; // the treads sit on the rail
    yard(p, s, top, top + Math.round(H * 0.75), o.sun);
    const roofH = Math.max(2, Math.round(H * 0.08));
    const rc = Math.max(1, Math.round(H * 0.07));
    const winTop = Math.max(roofH + 3, Math.round(H * 0.24));
    const winBot = Math.max(winTop + 3, Math.round(H * 0.48));
    const belt = Math.max(winBot + 1, Math.round(H * 0.54));
    const floorY = Math.max(belt + 3, Math.round(H * 0.9));
    const doorTop = roofH + Math.max(2, Math.round(H * 0.07));
    const dw = Math.max(2, Math.round(L * 0.032));
    const doors = [0.11, 0.37, 0.63, 0.89].map((f) => Math.round(L * f));
    const ribP = H > 60 ? 3 : 2;
    const ribs = ribP === 3 ? [0.64, 0.46, 0.3] : [0.6, 0.36];
    // Columns: -1 steel, 0 glass, 1 window frame; and which door (index) a column is part of.
    const win = new Int8Array(L).fill(-1);
    const doorOf = new Int8Array(L).fill(-1);
    doors.forEach((d, k) => {
        for (let cx = d - dw - 1; cx <= d + dw; cx++) if (cx >= 0 && cx < L) doorOf[cx] = k;
    });
    const pillar = Math.max(2, Math.round(L * 0.014));
    let b0 = 0;
    for (let k = 0; k <= doors.length; k++) {
        const b1 = k < doors.length ? doors[k]! - dw - 2 : L - 1;
        const m = Math.max(
            2,
            Math.round((b1 - b0) * (k === 0 || k === doors.length ? 0.22 : 0.07)),
        );
        const n = b1 - b0 > L * 0.16 ? 2 : 1;
        const ww = Math.floor((b1 - b0 - 2 * m - (n - 1) * pillar) / n);
        for (let i = 0; i < (ww >= 3 ? n : 0); i++) {
            const w0 = b0 + m + i * (ww + pillar);
            for (let cx = w0; cx < w0 + ww; cx++) win[cx] = cx === w0 || cx === w0 + ww - 1 ? 1 : 0;
        }
        if (k < doors.length) b0 = doors[k]! + dw + 1;
    }
    const glass = (x: number, ry: number, y0: number, y1: number) => {
        const f = (ry - y0) / Math.max(1, y1 - y0);
        let t = 0.3 - f * 0.1;
        if (f < 0.18)
            t = 0.6; // the ceiling lights
        else if (f > 0.7)
            t = 0.1; // seat backs
        else if (x % 9 === 4) t = 0.08; // grab poles
        if ((((x - ry) % 21) + 21) % 21 < 2) t += 0.22; // glare off the glass
        return t;
    };
    for (const X of cars(cols, lay)) {
        const c = Math.round(X / (L + gap));
        const cs = s + c * 101;
        const steel = (x: number, y: number) => {
            const cx = x - X;
            const ry = y - top;
            if (ry < roofH) return 0.5 + 0.32 * (1 - ry / roofH);
            if (ry === roofH) return 0.78;
            if (ry === roofH + 1) return 0.22;
            if (ry === belt) return 0.76;
            if (ry === belt + 1) return 0.24;
            if (ry > belt + 1 && ry < floorY)
                return ribs[cx % ribP]! - (0.1 * (ry - belt)) / (floorY - belt);
            if (ry === floorY) return 0.7;
            if (ry > floorY)
                return cx % Math.round(L / 8) === 0
                    ? 0.14
                    : 0.3 - (0.1 * (ry - floorY)) / (H - floorY);
            return 0.52 + (noise(x, y, 7, cs) - 0.5) * 0.08;
        };
        for (let ry = 0; ry < H; ry++)
            for (let cx = 0; cx < L; cx++) {
                const x = X + cx;
                if (x < 0 || x >= cols) continue;
                const y = top + ry;
                // The roof's rounded corners, and the bottom's.
                if (ry < rc && (cx < rc || cx >= L - rc)) {
                    const dx = cx < rc ? rc - cx - 0.5 : cx - (L - rc) + 0.5;
                    if (Math.hypot(dx, rc - ry - 0.5) > rc) continue;
                }
                if (ry === H - 1 && (cx === 0 || cx === L - 1)) continue;
                let t = steel(x, y);
                let tooth = 0.97;
                const dk = doorOf[cx]!;
                if (dk >= 0 && ry >= doorTop && ry < floorY) {
                    const dx = cx - doors[dk]!;
                    const lx = dx < 0 ? dx + dw : dx;
                    if (dx === -dw - 1 || dx === dw)
                        [t, tooth] = [0.1, 0.5]; // the door frame's gap
                    else if (dx === -1 || dx === 0)
                        [t, tooth] = [0.08, 0.6]; // rubber edges
                    else if (ry >= winTop && ry < belt - 1 && lx >= 1 && lx < dw - 1)
                        t =
                            ry === winTop || ry === belt - 2
                                ? 0.06
                                : glass(x, ry, winTop, belt - 2);
                    else t = 0.46 + (lx === 0 ? 0.1 : 0);
                    if (ry === doorTop) t = 0.12;
                } else if (ry >= winTop && ry < winBot && win[cx]! >= 0) {
                    const edgeRow = ry === winTop || ry === winBot - 1;
                    const corner = edgeRow && win[cx] === 1;
                    if (corner) t = steel(x, y);
                    else if (edgeRow || win[cx] === 1) [t, tooth] = [0.06, 0.6];
                    else [t, tooth] = [glass(x, ry, winTop, winBot - 1), 0.9];
                }
                if (cx === 0 || cx === L - 1) t *= 0.6;
                // Grime, worse toward the bottom; old buffed tags.
                if (
                    wear &&
                    ry > belt &&
                    hash3(x, y, cs + 30) < ((ry - belt) / (H - belt)) * 0.3 * wear
                )
                    t -= 0.14;
                p.tone(x, y, t, STEEL, tooth);
            }
        if (wear)
            ghosts(p, cs, X + 2, X + L - 2, top + belt + 2, top + floorY, 4 * wear, steel, STEEL);
        // Route bullet and the destination sign on the letterboard, car numbers below the belt.
        const signY0 = top + roofH + 2;
        const signY1 = top + winTop - 1;
        const rb = Math.floor((signY1 - signY0) / 2);
        if (rb >= 1)
            for (const k of [1, 3]) {
                const bx = X + doors[k - 1]! + dw + 3 + rb;
                const by = signY0 + rb;
                for (let dy = -rb; dy <= rb; dy++)
                    for (let dx = -rb; dx <= rb; dx++)
                        if (Math.hypot(dx, dy) <= rb + 0.3)
                            p.put(bx + dx, by + dy, 4, SLOT.water, SLOT.water, 0.9);
                if (rb >= 3)
                    p.text(
                        bx - 1,
                        by - 2,
                        'ABCDEFGJLMNQRZ1234567'[Math.floor(hash3(c, 0, s + 72) * 21)]!,
                        SLOT.ink,
                    );
                const sx0 = bx + rb + 2;
                const sx1 = Math.min(X + doors[k]! - dw - 3, sx0 + Math.round(L * 0.09));
                for (let y = by - Math.max(0, rb - 1); y <= by + Math.max(0, rb - 1); y++)
                    for (let x = sx0; x < sx1; x++)
                        p.put(
                            x,
                            y,
                            (y - by) % 2 === 0 && hash3(x, y, s + 73) < 0.7 ? 3 : 1,
                            SLOT.glint,
                            SLOT.ink,
                            0.9,
                        );
            }
        if (H >= 34) {
            const num = String(1000 + Math.floor(hash3(c, 1, s + 72) * 8999));
            const ny = top + belt + 3;
            p.text(X + 3, ny, num, SLOT.ink);
            p.text(X + L - 3 - 15, ny, num, SLOT.ink);
        }
        // Scratched windows.
        if (wear)
            for (let k = 0; k < 6 * wear; k++) {
                const rand = rng(Math.floor(hash3(c, k, s + 31) * 2 ** 32));
                let x = X + Math.floor(rand() * L);
                let y = top + winTop + 1 + Math.floor(rand() * (winBot - winTop - 2));
                for (let i = 0; i < 3 + rand() * 6; i++, x++, y += rand() < 0.4 ? 1 : 0)
                    if (win[x - X] === 0 && y < top + winBot - 1)
                        p.put(x, y, 1, SLOT.glint, SLOT.ink, 0.9);
            }
        // Under the floor: equipment boxes between the trucks.
        let ex = X + Math.round(L * 0.25);
        for (let k = 0; ex < X + L * 0.75; k++) {
            const w = 4 + Math.floor(hash3(c, k, s + 74) * 10);
            const h = Math.max(1, Math.round(H * (0.06 + 0.1 * hash3(c, k, s + 75))));
            shadeBox(
                p,
                ex,
                top + H,
                Math.min(ex + w, Math.round(X + L * 0.75)),
                top + H + h,
                0.2,
                STEEL,
                0.8,
            );
            ex += w + 1 + Math.floor(hash3(c, k, s + 76) * 3);
        }
        for (const f of [0.14, 0.86]) subwayTruck(p, X + Math.round(L * f), wy, wr, top + H);
        // Between cars: the gangway's bellows, safety chains, the coupler.
        for (let x = X + L; x < X + L + gap; x++) {
            if (x < 0 || x >= cols) continue;
            for (let ry = roofH + 1; ry < floorY; ry++)
                p.tone(x, top + ry, x % 2 ? 0.14 : 0.07, STEEL, 0.7);
            for (const cyy of [belt - 2, belt + 2])
                p.put(x, top + cyy + ((x - X - L) % 2), 2, SLOT.glint, SLOT.bg, 0.8);
            p.tone(x, top + floorY + 2, 0.46, STEEL, 0.8);
            p.tone(x, top + floorY + 3, 0.2, STEEL, 0.8);
        }
    }
    track(p, s, rail);
}

/** A subway truck: two wheels, the side frame over the axle boxes, coil springs, the bolster. */
function subwayTruck(p: Painter, tx: number, wy: number, r: number, floor: number): void {
    const a = Math.round(r * 2.3);
    wheel(p, tx - a, wy, r);
    wheel(p, tx + a, wy, r);
    // The side frame runs between the axle boxes, so the wheels show above and below it.
    const fy0 = Math.round(wy - r * 0.5);
    const fy1 = Math.round(wy - r * 0.05);
    shadeBox(p, tx - a, fy0, tx + a + 1, fy1 + 1, 0.36, STEEL, 0.85);
    for (const jx of [tx - a, tx + a]) {
        const k = Math.max(1, Math.round(r * 0.3));
        shadeBox(p, jx - k, wy - k, jx + k + 1, wy + k + 1, 0.46, STEEL, 0.85);
    }
    // Springs and the bolster up to the car floor.
    const bw = Math.max(1, Math.round(r * 0.7));
    for (let y = floor; y < fy0; y++)
        for (let x = tx - bw; x <= tx + bw; x++)
            p.tone(x, y, (y - floor) % 2 ? 0.2 : 0.55, STEEL, 0.85);
}

// ── Storm channel ────────────────────────────────────────────────────────────────────────────────
function channel(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    const fence = 6;
    const wallTop = fence + 2;
    const floor = rows - clamp(Math.round(rows * 0.16), 8, 22);
    const water0 = floor + Math.round((rows - floor) * 0.45);
    const water1 = Math.min(rows, water0 + 3);
    sky(p, s, fence);
    // A chain-link fence along the top, posts every 30 cells.
    for (let y = 0; y < fence; y++)
        for (let x = 0; x < cols; x++) {
            if (x % 30 < 2) p.put(x, y, 4, SLOT.line, SLOT.bg, 0.8);
            else if (y === 0) p.put(x, y, 3, SLOT.line, SLOT.bg, 0.8);
            else if ((x + y) % 4 === 0 || (((x - y) % 4) + 4) % 4 === 0)
                p.put(x, y, 1, SLOT.line, SLOT.bg, 0.3);
        }
    // The coping along the top of the wall.
    p.box(0, fence, cols, fence + 1, 3, SLOT.glint, SLOT.body, 1);
    p.box(0, fence + 1, cols, wallTop, 2, SLOT.deep, SLOT.body, 0.9);
    // The sloped wall: smooth poured concrete, a joint every 40 cells, a dark waterline band low down.
    const stainTop = floor - Math.round((floor - wallTop) * 0.22);
    for (let y = wallTop; y < floor; y++)
        for (let x = 0; x < cols; x++) {
            const r = hash3(x, y, s);
            if (x % 40 === 0) {
                p.put(x, y, 3, SLOT.deep, SLOT.ink, 0.5);
                continue;
            }
            const n = noise(x, y, 11, s + 2);
            const edge = stainTop + Math.round((noise(x, 0, 5, s + 3) - 0.5) * 4);
            if (y >= edge) p.put(x, y, n > 0.55 || r < 0.15 ? 2 : 1, SLOT.deep, SLOT.body, 0.8);
            else
                p.put(
                    x,
                    y,
                    n > 0.6 ? 2 : 1,
                    r < 0.7 ? SLOT.faceLo : SLOT.chip,
                    SLOT.body,
                    0.85 + 0.15 * r,
                );
        }
    // Outfall pipes in the wall, each with a stain below.
    const pr = clamp(Math.round((floor - wallTop) * 0.12), 3, 9);
    const py = wallTop + Math.round((floor - wallTop) * 0.55);
    for (let k = 0; k * 120 < cols; k++) {
        const px = k * 120 + 60 + Math.round((hash3(k, 0, s + 4) - 0.5) * 30);
        for (let y = py; y < floor; y++)
            for (let x = px - pr + 2; x <= px + pr - 2; x++)
                if (hash3(x, y, s + 5) < 0.6 - ((y - py) / (floor - py)) * 0.4)
                    p.put(x, y, 2, SLOT.deep, SLOT.body, 0.75);
        for (let y = -pr; y <= pr; y++)
            for (let x = -pr; x <= pr; x++) {
                const d = Math.hypot(x, y);
                if (d > pr + 0.3) continue;
                if (d > pr - 1.2) p.put(px + x, py + y, 3, SLOT.glint, SLOT.body, 0.9);
                else p.put(px + x, py + y, d < pr * 0.4 ? 4 : 3, SLOT.ink, SLOT.ink, 0.3);
            }
    }
    panelCracks(p, s, wear, 40, Math.max(12, floor - wallTop), wallTop);
    // The floor, and the trickle of water down the middle (paint doesn't stick to running water).
    for (let y = floor; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const r = hash3(x, y, s + 6);
            if (y === floor) p.put(x, y, 4, SLOT.deep, SLOT.ink, 0.5);
            else if (y >= water0 && y < water1)
                p.put(x, y, r < 0.12 ? 2 : 3, r < 0.12 ? SLOT.glint : SLOT.water, SLOT.deep, 0);
            else p.put(x, y, r < 0.5 ? 1 : 2, r < 0.8 ? SLOT.faceLo : SLOT.line, SLOT.body, 0.8);
        }
}

// ── Roll-down gate ───────────────────────────────────────────────────────────────────────────────
function gate(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    const hood = 6;
    const sill = rows - 4;
    const GW = 96;
    const period = GW + 8;
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const gx = x % period;
            const g = Math.floor(x / period);
            const r = hash3(x, y, s);
            if (gx >= GW) {
                // A brick pier between storefronts.
                const off = Math.floor(y / BRICK_H) % 2 ? 2 : 0;
                const mortar = y % BRICK_H === BRICK_H - 1 || (gx - GW + off) % 4 === 3;
                p.put(
                    x,
                    y,
                    mortar ? 1 : 3,
                    mortar ? SLOT.line : SLOT.face,
                    SLOT.bg,
                    mortar ? 0.62 : 0.95,
                );
                continue;
            }
            if (y < hood) {
                // The housing the gate rolls up into.
                p.put(
                    x,
                    y,
                    y === hood - 1 ? 4 : 2,
                    y === hood - 1 ? SLOT.ink : SLOT.line,
                    SLOT.body,
                    0.95,
                );
                continue;
            }
            if (y >= sill) {
                // Sidewalk.
                p.put(x, y, r < 0.5 ? 1 : 2, SLOT.line, SLOT.bg, 0.7);
                continue;
            }
            if (gx < 2 || gx >= GW - 2) {
                p.put(x, y, 4, SLOT.line, SLOT.ink, 0.8); // guide rails
                continue;
            }
            if (y >= sill - 3) {
                // The bottom bar, with a lock loop at each quarter.
                const lock =
                    (Math.abs(gx - GW / 4) < 2 || Math.abs(gx - (GW * 3) / 4) < 2) &&
                    y === sill - 2;
                p.put(x, y, lock ? 2 : 4, lock ? SLOT.glint : SLOT.line, SLOT.ink, 0.9);
                continue;
            }
            // Slats: a lit lip, the face, and the groove that takes less paint.
            const k = (y - hood) % 4;
            const slat = Math.floor((y - hood) / 4);
            const dent = wear && hash3(Math.floor(gx / 12), slat, s + g) < 0.04 * wear;
            let level = k === 0 ? 1 : k === 3 ? 3 : 2;
            let dot: Slot = k === 0 ? SLOT.glint : k === 3 ? SLOT.deep : SLOT.faceLo;
            let tooth = k === 3 ? 0.55 : 0.97;
            if (dent && k < 3) [level, dot] = [3, SLOT.deep];
            if (wear && k !== 3 && noise(x, y, 5, s + 40) > 0.9 - 0.04 * wear)
                [level, dot, tooth] = [2, SLOT.rust, 0.85];
            p.put(x, y, level, dot, SLOT.bg, tooth);
        }
    // Grime splashed up from the sidewalk.
    if (wear)
        for (let y = sill - 12; y < sill - 3; y++)
            for (let x = 0; x < cols; x++)
                if (x % period < GW && hash3(x, y, s + 41) < ((y - (sill - 12)) / 9) * 0.25 * wear)
                    p.put(x, y, 2, SLOT.deep, SLOT.bg, 0.9);
}

/** Options a theme sets: `sun` draws a synthwave sunset over the yard (R97). */
export interface SurfaceOpts {
    sun?: boolean;
}

const MAKERS: Record<SurfaceId, (p: Painter, s: number, wear: number, o: SurfaceOpts) => void> = {
    brick,
    concrete,
    boxcar,
    subway,
    channel,
    gate,
};

/** A surface's cells at a size, from its variant seed and wear (0 fresh, 1 worn, 2 wrecked). */
export function makeSurface(
    id: SurfaceId,
    cols: number,
    rows: number,
    seed: number,
    wear: number,
    opts: SurfaceOpts = {},
): SurfaceMap {
    const p = new Painter(Math.max(1, Math.floor(cols)), Math.max(1, Math.floor(rows)));
    MAKERS[id](p, seed >>> 0, clamp(Math.round(wear), 0, 2), opts);
    return p.m;
}

/**
 * The surface as dither dots (two per cell each way, row-major, `cols * 2` wide), one RGBA pixel
 * per dot from `colors` (a pixel per slot, as hexToPixel gives).
 */
export function surfaceDots(
    m: SurfaceMap,
    colors: number[],
    out = new Uint32Array(m.cols * m.rows * 4),
): Uint32Array {
    const w = m.cols * 2;
    for (let y = 0; y < m.rows; y++)
        for (let x = 0; x < m.cols; x++) {
            const i = y * m.cols + x;
            const mask = LEVEL_MASK[m.level[i]!]!;
            const lit = colors[m.dot[i]!]!;
            const unlit = colors[m.base[i]!]!;
            const o = y * 2 * w + x * 2;
            out[o] = mask & TL ? lit : unlit;
            out[o + 1] = mask & TR ? lit : unlit;
            out[o + w] = mask & BL ? lit : unlit;
            out[o + w + 1] = mask & BR ? lit : unlit;
        }
    return out;
}

/** `#rrggbb` `fg` laid over `bg` at `mix` (0–1) → `#rrggbb`. */
export function mixHex(bg: string, fg: string, mix: number): string {
    const a = parseInt(bg.slice(1), 16);
    const b = parseInt(fg.slice(1), 16);
    let out = '#';
    for (const sh of [16, 8, 0]) {
        const v = Math.round(((a >> sh) & 255) * (1 - mix) + ((b >> sh) & 255) * mix);
        out += v.toString(16).padStart(2, '0');
    }
    return out;
}

/**
 * The slots' colours for the current theme: each slot's token over `--bg-primary` at its mix.
 * `read` gives a token's colour as `#rrggbb` (or null when it isn't set).
 */
export function surfacePalette(read: (token: string) => string | null): string[] {
    const bg = read('--bg-primary') ?? '#070b12';
    return SLOT_TOKENS.map(({ token, mix }) => mixHex(bg, read(token) ?? bg, mix));
}
