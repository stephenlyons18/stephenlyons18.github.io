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
function buffs(p: Painter, s: number, wear: number): void {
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
                    p.put(x, y, edge ? 3 : 4, SLOT.body, SLOT.bg, 1);
                }
        }
}

// ── Concrete ─────────────────────────────────────────────────────────────────────────────────────
/** Poured panels between joints, with form-tie holes on a grid. */
export const PANEL_W = 48;
export const PANEL_H = 32;

function concrete(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
            const r = hash3(x, y, s);
            const px = x % PANEL_W;
            const py = y % PANEL_H;
            if (px === 0 || py === 0) {
                p.put(x, y, 3, SLOT.deep, SLOT.ink, 0.45);
                continue;
            }
            if (px % 12 === 6 && py % 10 === 6) {
                p.put(x, y, 4, SLOT.ink, SLOT.ink, 0.2); // form-tie hole
                continue;
            }
            const n = noise(x, y, 9, s + 2);
            if (r < 0.025)
                p.put(x, y, 1, SLOT.ink, SLOT.body, 0.4); // a pit
            else if (wear === 2 && n > 0.8)
                p.put(x, y, 2, SLOT.chip, SLOT.deep, 0.55); // spalled
            else
                p.put(
                    x,
                    y,
                    n > 0.55 ? 2 : 1,
                    r < 0.5 ? SLOT.faceLo : SLOT.chip,
                    SLOT.body,
                    0.75 + 0.25 * r,
                );
        }
    // Water stains run down from the top of a panel.
    for (let x = 0; x < cols; x++) {
        const col = hash3(x >> 2, 0, s + 3);
        if (col > 0.05 + 0.08 * wear) continue;
        for (let py = 0; py * PANEL_H < rows; py++) {
            const len = 4 + Math.floor(hash3(x >> 2, py, s + 4) * (8 + 10 * wear));
            for (let k = 1; k < len; k++) {
                const y = py * PANEL_H + k;
                if (hash3(x, y, s + 5) < k / len) continue;
                p.put(x, y, 1, SLOT.deep, SLOT.body, 0.7);
            }
        }
    }
    panelCracks(p, s, wear, PANEL_W, PANEL_H);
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

// ── Track, under vehicles ────────────────────────────────────────────────────────────────────────
function track(p: Painter, s: number, y: number): void {
    const { cols, rows } = p.m;
    for (let x = 0; x < cols; x++) p.put(x, y, 3, SLOT.glint, SLOT.deep, 0.9);
    for (let yy = y + 1; yy < rows; yy++)
        for (let x = 0; x < cols; x++) {
            const tie = x % 7 < 4 && yy <= y + 2;
            const r = hash3(x, yy, s + 11);
            if (tie) p.put(x, yy, 3, SLOT.deep, SLOT.bg, 0.8);
            else
                p.put(
                    x,
                    yy,
                    r < 0.45 ? 1 : r < 0.75 ? 2 : 0,
                    r < 0.6 ? SLOT.line : SLOT.chip,
                    SLOT.bg,
                    0.6,
                );
        }
}

function wheel(p: Painter, cx: number, cy: number, r: number): void {
    for (let y = -r; y <= r; y++)
        for (let x = -r; x <= r; x++) {
            const d = Math.hypot(x, y);
            if (d > r + 0.3) continue;
            if (d > r - 1) p.put(cx + x, cy + y, 4, SLOT.ink, SLOT.ink, 0.7);
            else if (d < 1) p.put(cx + x, cy + y, 2, SLOT.glint, SLOT.deep, 0.8);
            else p.put(cx + x, cy + y, 2, SLOT.deep, SLOT.ink, 0.8);
        }
}

/** Night sky over a vehicle or a channel: the dark wall with a rare speck. */
function sky(p: Painter, s: number, y1: number): void {
    for (let y = 0; y < y1; y++)
        for (let x = 0; x < p.m.cols; x++)
            if (hash3(x, y, s + 12) < 0.012) p.put(x, y, 1, SLOT.glint, SLOT.bg, 1);
}

// ── Freight boxcar ───────────────────────────────────────────────────────────────────────────────
function boxcar(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    // The car fills the screen's height (standing close to it), its wheels on the track near the bottom.
    // Room under it for the wheels (radius H/10) and the track: H + 2·H/10 + 8 rows.
    const H = clamp(Math.floor((rows - 11) / 1.2), 30, 130);
    const wr = Math.max(2, Math.round(H / 10));
    const top = Math.max(3, rows - H - 2 * wr - 8);
    const bottom = top + H;
    const L = Math.round(H * 3.6);
    const period = L + 6;
    const post = Math.max(8, Math.round(H / 7));
    const door0 = Math.round(L * 0.4);
    const door1 = Math.round(L * 0.6);
    sky(p, s, top);
    for (let y = top; y < bottom; y++)
        for (let x = 0; x < cols; x++) {
            const cx = x % period;
            const car = Math.floor(x / period);
            if (cx >= L) {
                // The gap between cars: the coupler near the bottom.
                if (y > bottom - 6 && y < bottom - 3) p.put(x, y, 3, SLOT.deep, SLOT.ink, 0.6);
                continue;
            }
            const r = hash3(x, y, s);
            const ry = y - top;
            // Weathered car paint: fine flecks, not blotches.
            let level = noise(x, y, 3, s + car) > 0.72 ? 3 : 2;
            let dot: Slot = SLOT.face;
            let tooth = 0.97;
            if (ry < 2 || y >= bottom - 2)
                [level, dot] = [3, SLOT.line]; // top chord, side sill
            else if (cx >= door0 && cx < door1) {
                // The sliding door: framed, ribbed across, with its track along the top.
                if (cx === door0 || cx === door1 - 1) [level, dot] = [4, SLOT.line];
                else if (ry === 3) [level, dot] = [4, SLOT.ink];
                else if (ry % 6 === 0) [level, dot] = [1, SLOT.glint];
                else if (ry % 6 === 1) [level, dot] = [3, SLOT.deep];
            } else if (cx % post === 2)
                [level, dot] = [1, SLOT.glint]; // a side post's lit edge
            else if (cx % post === 3) {
                [level, dot] = [3, SLOT.deep];
                if (ry % 3 === 0) [level, dot] = [2, SLOT.chip]; // rivets
            }
            if (wear && noise(x, y, 6, s + 20 + car) > 0.86 - 0.05 * wear && dot !== SLOT.line) {
                [level, dot, tooth] = [r < 0.5 ? 3 : 2, SLOT.rust, 0.85];
            }
            p.put(x, y, level, dot, SLOT.bg, tooth);
        }
    // Rust streaks from the rivets.
    if (wear)
        for (let x = 0; x < cols; x++) {
            const cx = x % period;
            if (cx >= L || cx % post !== 3 || hash3(x, 1, s + 21) > 0.35 * wear) continue;
            const y0 = top + 3 + Math.floor(hash3(x, 2, s + 22) * H * 0.5);
            const len = 4 + Math.floor(hash3(x, 3, s + 23) * H * 0.35);
            for (let y = y0; y < Math.min(bottom - 2, y0 + len); y++)
                if (hash3(x, y, s + 24) > (y - y0) / len)
                    p.put(x + 1, y, 1, SLOT.rust, SLOT.bg, 0.9);
        }
    // Trucks and wheels under each car, then the track.
    for (let c = 0; c * period < cols; c++)
        for (const f of [0.13, 0.87]) {
            const tx = c * period + Math.round(L * f);
            p.box(tx - wr * 3, bottom, tx + wr * 3, bottom + 2, 3, SLOT.deep, SLOT.ink, 0.7);
            wheel(p, tx - wr * 2, bottom + wr + 1, wr);
            wheel(p, tx + wr * 2, bottom + wr + 1, wr);
        }
    track(p, s, bottom + wr * 2 + 2);
}

// ── Subway car ───────────────────────────────────────────────────────────────────────────────────
function subway(p: Painter, s: number, wear: number): void {
    const { cols, rows } = p.m;
    const H = clamp(Math.floor((rows - 12) / 1.125), 30, 120);
    const wr = Math.max(2, Math.round(H / 16));
    const top = Math.max(3, rows - H - 2 * wr - 9);
    const bottom = top + H;
    const L = Math.round(H * 3.4);
    const period = L + 4;
    const winTop = top + Math.round(H * 0.16);
    const winBot = top + Math.round(H * 0.42);
    const doorW = Math.max(6, Math.round(L * 0.075));
    const doors = [0.2, 0.5, 0.8].map((f) => Math.round(L * f));
    const winW = Math.max(5, Math.round(L * 0.07));
    sky(p, s, top);
    for (let y = top; y < bottom; y++)
        for (let x = 0; x < cols; x++) {
            const cx = x % period;
            const ry = y - top;
            if (cx >= L) {
                // The gangway between cars.
                if (ry > H * 0.1 && ry < H * 0.85) p.put(x, y, 2, SLOT.deep, SLOT.ink, 0.6);
                continue;
            }
            // The roof's rounded corners.
            if (ry < 2 && (cx < 2 - ry || cx >= L - 2 + ry)) continue;
            const r = hash3(x, y, s);
            const door = doors.find((d) => Math.abs(cx - d) < doorW);
            let level = 1;
            let dot: Slot = SLOT.faceLo;
            let base: Slot = SLOT.body;
            let tooth = 1;
            if (ry < 2) [level, dot] = [2, SLOT.line];
            else if (door !== undefined) {
                const dx = cx - door;
                if (dx === 0)
                    [level, dot, base] = [4, SLOT.ink, SLOT.ink]; // the doors' seam
                else if (Math.abs(dx) === doorW - 1) [level, dot] = [3, SLOT.line];
                else if (y >= winTop && y < winBot && Math.abs(dx) > 1 && Math.abs(dx) < doorW - 2)
                    [level, dot, base] = [
                        (x - y) % 11 === 0 ? 2 : 4,
                        (x - y) % 11 === 0 ? SLOT.glint : SLOT.deep,
                        SLOT.ink,
                    ];
            } else if (y >= winTop && y < winBot) {
                const wx = cx % (winW + 3);
                if (wx === 0 || wx === winW + 1 || y === winTop || y === winBot - 1)
                    [level, dot] = [3, SLOT.line];
                else if (wx <= winW) {
                    // Glass: dark, with a diagonal reflection.
                    const glint = (x - y) % 13 === 0;
                    [level, dot, base] = [glint ? 2 : 4, glint ? SLOT.glint : SLOT.deep, SLOT.ink];
                }
            } else if (y >= winBot) {
                // Fluted stainless below the windows: ribs catch the light every other cell.
                [level, dot] = cx % 2 ? [1, SLOT.glint] : [2, SLOT.faceLo];
            } else if (r < 0.05) [level, dot] = [2, SLOT.faceLo];
            // Grime builds up toward the bottom.
            if (
                wear &&
                door === undefined &&
                y >= winBot &&
                hash3(x, y, s + 30) < ((y - winBot) / (bottom - winBot)) * 0.35 * wear
            )
                [level, dot, tooth] = [2, SLOT.deep, 0.9];
            p.put(x, y, level, dot, base, tooth);
        }
    // Scratched windows.
    if (wear)
        for (let k = 0; k < Math.floor((cols * 0.05 + 2) * wear); k++) {
            const rand = rng(Math.floor(hash3(k, 0, s + 31) * 2 ** 32));
            let x = Math.floor(rand() * cols);
            let y = winTop + 1 + Math.floor(rand() * (winBot - winTop - 2));
            for (
                let i = 0;
                i < 4 + rand() * 6 && y < winBot - 1;
                i++, x++, y += rand() < 0.4 ? 1 : 0
            )
                if (p.m.base[y * cols + x] === SLOT.ink) p.put(x, y, 1, SLOT.glint, SLOT.ink, 1);
        }
    p.box(0, bottom, cols, bottom + 3, 3, SLOT.deep, SLOT.ink, 0.7);
    for (let c = 0; c * period < cols; c++)
        for (const f of [0.12, 0.88]) {
            const tx = c * period + Math.round(L * f);
            wheel(p, tx - wr * 2, bottom + 2 + wr, wr);
            wheel(p, tx + wr * 2, bottom + 2 + wr, wr);
        }
    track(p, s, bottom + wr * 2 + 3);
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

const MAKERS: Record<SurfaceId, (p: Painter, s: number, wear: number) => void> = {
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
): SurfaceMap {
    const p = new Painter(Math.max(1, Math.floor(cols)), Math.max(1, Math.floor(rows)));
    MAKERS[id](p, seed >>> 0, clamp(Math.round(wear), 0, 2));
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
