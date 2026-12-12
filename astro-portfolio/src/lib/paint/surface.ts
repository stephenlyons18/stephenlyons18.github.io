/**
 * The paint surface (R53): a grid of cells over the whole page, stored in horizontal chunks that
 * only exist where there is paint. Pure data, no DOM: paint.ts draws whatever `update()` reports.
 *
 * Per cell: coverage (coats, shown as ░ ▒ ▓ █), wet paint (what can still run), a colour index, drip
 * bead dots, and when it was last painted. Paint is layered (R75): a new colour always goes on top
 * and builds up from ░, while the paint it covers drops to an *under* layer (colour + shade) that
 * shows only through the dots the top coat hasn't reached, in the complementary dither order. Wet paint dries on its own, worked out lazily from that
 * time, so drying costs nothing per frame. Paint builds up (R103): each cell keeps how much has
 * gone on (`build`, src/lib/paint/build.ts), shown as a deeper shade of its colour. Unkept paint holds for HOLD seconds and then steps down
 * the shade ramp, █ ▓ ▒ ░ and gone, over FADE seconds: an ANSI dissolve rather than an alpha fade.
 */
import { BUILD_GAIN, FULL_TIER, tierBuild, tierOf } from './build';
import { FULL, LEVEL_MASK, UNDER_MASK, dotCount, levelOf } from './spray';
import { Step } from './undo';

export const CHUNK_ROWS = 64;
/** CSS px per cell (two dither dots) at a device pixel ratio: a dot is whole device pixels. */
export const cellPx = (dpr: number) => (2 * Math.max(1, Math.round(3 * dpr))) / dpr;
/** Bytes per cell in serialized kept paint. */
export const CELL_BYTES = 9;
/** Seconds unkept paint stays put before fading, then seconds to fade out. */
export const HOLD = 1.4;
export const FADE = 1.2;
/** Seconds for wet paint to dry to 1/e. */
export const DRY = 1.6;
/** Coverage never builds past this (thick paint looks the same, it just runs). */
const MAX_COVER = 1.5;

export class Chunk {
    readonly cover: Float32Array;
    readonly wet: Float32Array;
    /** Paint built up on the top coat, 0–1 (R103): its shade. */
    readonly build: Float32Array;
    readonly time: Float32Array;
    readonly color: Uint8Array;
    readonly bead: Uint8Array;
    /** Dots a thin drip stem left (R77): paint, unlike bead dots, which move with a run's head. */
    readonly streak: Uint8Array;
    /** The covered paint: its colour index and shade level (0 none, 1–4). */
    readonly under: Uint8Array;
    readonly ulevel: Uint8Array;
    /** The under layer's shade of build (R103), as it was when it was covered. */
    readonly utier: Uint8Array;
    /**
     * What was last reported to the renderer: top mask | under mask << 4 | top colour << 8 |
     * under colour << 16 | top shade << 24 | under shade << 26. Colours too (R102): █ over █ in another colour, or an undo back from it,
     * keeps the same dots, and must still redraw.
     */
    readonly shown: Uint32Array;
    /** Box of cells holding paint (inclusive), and the box changed since the last update. */
    px0 = Infinity;
    px1 = -1;
    py0 = Infinity;
    py1 = -1;
    dx0 = Infinity;
    dx1 = -1;
    dy0 = Infinity;
    dy1 = -1;
    constructor(
        readonly index: number,
        readonly cols: number,
    ) {
        const n = cols * CHUNK_ROWS;
        this.cover = new Float32Array(n);
        this.wet = new Float32Array(n);
        this.build = new Float32Array(n);
        this.time = new Float32Array(n);
        this.color = new Uint8Array(n);
        this.bead = new Uint8Array(n);
        this.streak = new Uint8Array(n);
        this.under = new Uint8Array(n);
        this.ulevel = new Uint8Array(n);
        this.utier = new Uint8Array(n);
        this.shown = new Uint32Array(n);
    }
    get empty(): boolean {
        return this.px1 < 0;
    }
    touch(x: number, y: number): void {
        if (x < this.px0) this.px0 = x;
        if (x > this.px1) this.px1 = x;
        if (y < this.py0) this.py0 = y;
        if (y > this.py1) this.py1 = y;
        if (x < this.dx0) this.dx0 = x;
        if (x > this.dx1) this.dx1 = x;
        if (y < this.dy0) this.dy0 = y;
        if (y > this.dy1) this.dy1 = y;
    }
}

/**
 * Called for every cell whose visible dots changed: chunk, column, row within the chunk, the top
 * coat's dots and colour, the under layer's dots (never one the top shows) and colour, then each
 * layer's shade of build (R103: 0 a light coat … FULL_TIER the colour itself).
 */
export type DrawCell = (
    chunk: Chunk,
    x: number,
    y: number,
    mask: number,
    color: number,
    under: number,
    underColor: number,
    tier: number,
    underTier: number,
) => void;

/**
 * What the paint lands on (canvas mode, R94): how much of a coat sticks per cell (`tooth`, 0–255;
 * recessed mortar, pits, cracks and grooves take less, water none), how much of the wet load the
 * surface soaks up (`absorb`, 0–1; porous masonry drinks paint, so it drips less), and how fast runs
 * go on it (`speed`: slip × slope). No texture: a smooth wall that soaks nothing (the page).
 */
export interface Texture {
    cols: number;
    rows: number;
    tooth: Uint8Array;
    absorb: number;
    speed: number;
}

/** A cell's tooth, 0–1 (1 off the texture, or with none). */
export function toothAt(t: Texture | null, x: number, y: number): number {
    if (!t || x < 0 || y < 0 || x >= t.cols || y >= t.rows) return 1;
    return t.tooth[y * t.cols + x]! / 255;
}

/** How much of unkept paint still shows at `age` seconds (1 → 0). */
export const fadeAt = (age: number) => (age < HOLD ? 1 : Math.max(0, 1 - (age - HOLD) / FADE));

export class Surface {
    readonly chunks = new Map<number, Chunk>();
    /** Colour per index; 0 is "no paint". */
    readonly palette: string[] = [''];
    /** Unkept paint fades; kept paint stays. */
    fading = true;
    /** The surface under the paint (canvas mode); null is the page's smooth wall. */
    texture: Texture | null = null;
    /** The undo step being recorded (R98): every cell changed while it's set is journaled first. */
    step: Step | null = null;
    constructor(
        public cols: number,
        public rows: number,
    ) {}

    colorIndex(hex: string): number {
        const i = this.palette.indexOf(hex, 1);
        if (i > 0) return i;
        // 255 colours a visit is plenty; past that the newest replaces the last slot.
        if (this.palette.length < 256) return this.palette.push(hex) - 1;
        this.palette[255] = hex;
        return 255;
    }

    inside(x: number, y: number): boolean {
        return x >= 0 && y >= 0 && x < this.cols && y < this.rows;
    }

    chunk(y: number, create = false): Chunk | undefined {
        const i = Math.floor(y / CHUNK_ROWS);
        let c = this.chunks.get(i);
        if (!c && create) this.chunks.set(i, (c = new Chunk(i, this.cols)));
        return c;
    }

    /**
     * Spray onto a cell: `cover` coats of visible paint and `wet` coats of wet load, building the
     * colour up at `build` × the usual rate (the cap's, R105). Returns the cell's wet load after
     * this pass (what Drips compares with its threshold).
     */
    deposit(
        x: number,
        y: number,
        cover: number,
        wet: number,
        color: number,
        now: number,
        build = 1,
    ): number {
        if (!this.inside(x, y)) return 0;
        const t = this.texture;
        if (t) {
            // Spray that doesn't reach a recess doesn't land; what lands, a porous wall drinks.
            const k = toothAt(t, x, y);
            if (!k) return this.wetAt(x, y, now);
            cover *= k;
            wet *= k * (1 - t.absorb);
        }
        const c = this.chunk(y, true)!;
        const ly = y - c.index * CHUNK_ROWS;
        const i = ly * this.cols + x;
        this.note(c, i);
        const age = now - c.time[i]!;
        // A different colour always goes on top: what shows now becomes the under layer.
        if (c.color[i] !== color) this.overlay(c, i, color, now);
        // Unkept paint that had started to fade comes back from what still shows.
        else if (this.fading) {
            c.cover[i] = c.cover[i]! * fadeAt(age);
            c.build[i] = c.build[i]! * fadeAt(age);
        }
        c.cover[i] = Math.min(MAX_COVER, c.cover[i]! + cover);
        // The paint that lands (what a porous wall doesn't drink) builds the colour up (R103).
        c.build[i] = Math.min(1, c.build[i]! + wet * BUILD_GAIN * build);
        // A solid top coat hides the under layer for good.
        if (c.cover[i]! >= 0.875) c.ulevel[i] = 0;
        const w = c.wet[i]! * Math.exp(-age / DRY) + wet;
        c.wet[i] = w;
        c.time[i] = now;
        c.touch(x, ly);
        return w;
    }

    /**
     * New paint of `color` over cell i: the more visible of the current top and under layers stays
     * as the under layer (top dots + bead dots count), and the top starts empty in the new colour.
     */
    private overlay(c: Chunk, i: number, color: number, now: number): void {
        const top = c.color[i] ? dotCount(this.maskOf(c, i, now)) : 0;
        const f = this.fading ? fadeAt(now - c.time[i]!) : 1;
        const under = levelOf((c.ulevel[i]! / 4) * f);
        if (top >= under) {
            c.under[i] = c.color[i]!;
            c.ulevel[i] = top;
            c.utier[i] = this.tierAt(c, i, now);
        } else c.ulevel[i] = under;
        if (!c.ulevel[i]) c.under[i] = c.utier[i] = 0;
        c.color[i] = color;
        c.cover[i] = c.build[i] = 0;
        c.bead[i] = c.streak[i] = 0;
    }

    /** Set a cell's wet load (paint over the threshold has run off into a drip). */
    setWet(x: number, y: number, wet: number): void {
        const c = this.chunk(y);
        if (!c || !this.inside(x, y)) return;
        const i = (y - c.index * CHUNK_ROWS) * this.cols + x;
        this.note(c, i);
        c.wet[i] = wet;
    }

    /**
     * A drip passing through: the cell goes solid in the drip's colour, or with `bits`, only those
     * dots (a thin run's thread, or the edge of a fat one).
     */
    stem(x: number, y: number, color: number, now: number, bits = FULL): void {
        if (!this.inside(x, y)) return;
        const c = this.chunk(y, true)!;
        const ly = y - c.index * CHUNK_ROWS;
        const i = ly * this.cols + x;
        this.note(c, i);
        if (c.color[i] !== color) this.overlay(c, i, color, now);
        this.dryTo(c, i, now);
        // A run is thick paint: at full build (R103).
        c.build[i] = 1;
        if (bits === FULL) {
            c.cover[i] = Math.max(1, c.cover[i]! * (this.fading ? fadeAt(now - c.time[i]!) : 1));
            c.ulevel[i] = 0;
        } else {
            if (this.fading) c.cover[i] = c.cover[i]! * fadeAt(now - c.time[i]!);
            c.streak[i] = c.streak[i]! | bits;
        }
        c.time[i] = now;
        c.touch(x, ly);
    }

    /** Journal cell i of chunk c into the step being recorded, if any (R98). */
    private note(c: Chunk, i: number): void {
        this.step?.note(c.index * CHUNK_ROWS * this.cols + i, c, i);
    }

    /**
     * Undo or redo a step (R98): swap its kept cells with what the surface has now, so the same
     * swap again puts them back. A Clear's chunks swap with the surface's (`onDrop` gets each
     * chunk that goes, so its canvas can go too).
     */
    swap(s: Step, onDrop?: (c: Chunk) => void): void {
        if (s.chunks) {
            const had = new Map(this.chunks);
            this.chunks.clear();
            for (const c of had.values()) onDrop?.(c);
            for (const [i, c] of s.chunks) {
                // Its canvas went with it: everything redraws.
                c.shown.fill(0);
                c.dx0 = c.px0;
                c.dx1 = c.px1;
                c.dy0 = c.py0;
                c.dy1 = c.py1;
                this.chunks.set(i, c);
            }
            s.chunks = had;
            return;
        }
        const W = this.cols;
        for (let n = 0; n < s.n; n++) {
            const k = s.cell[n]!;
            const y = Math.floor(k / W);
            if (y >= this.rows) continue;
            const c = this.chunk(y, true)!;
            const i = k - c.index * CHUNK_ROWS * W;
            s.swapCell(n, c, i);
            c.touch(k - y * W, y - c.index * CHUNK_ROWS);
        }
    }

    /** Bring a cell's wet load up to `now` before its paint time moves there. */
    private dryTo(c: Chunk, i: number, now: number): void {
        c.wet[i] = c.wet[i]! * Math.exp(-Math.max(0, now - c.time[i]!) / DRY);
    }

    /** Wet paint on a cell now (it dries on its own). */
    wetAt(x: number, y: number, now: number): number {
        const c = this.inside(x, y) ? this.chunk(y) : undefined;
        if (!c) return 0;
        const i = (y - c.index * CHUNK_ROWS) * this.cols + x;
        return c.wet[i]! * Math.exp(-(now - c.time[i]!) / DRY);
    }

    /** A run passing through takes `frac` of a cell's wet paint along with it; returns how much. */
    takeWet(x: number, y: number, now: number, frac: number): number {
        const w = this.wetAt(x, y, now);
        if (!w) return 0;
        const c = this.chunk(y)!;
        const i = (y - c.index * CHUNK_ROWS) * this.cols + x;
        this.note(c, i);
        // Scaled where it's stored, so what's left keeps drying on the same clock.
        c.wet[i] = c.wet[i]! * (1 - frac);
        return w * frac;
    }

    /** Add (or with `on` false, remove) bead dots on a cell. */
    bead(x: number, y: number, bits: number, on: boolean, color: number, now: number): void {
        if (!this.inside(x, y)) return;
        const c = this.chunk(y, on);
        if (!c) return;
        const ly = y - c.index * CHUNK_ROWS;
        const i = ly * this.cols + x;
        this.note(c, i);
        if (on) {
            // Spray never lands on water, so a bead mustn't either (it could never be painted over).
            if (!toothAt(this.texture, x, y)) return;
            if (c.color[i] !== color) this.overlay(c, i, color, now);
            this.dryTo(c, i, now);
            c.build[i] = 1;
            c.bead[i] = c.bead[i]! | bits;
            c.time[i] = now;
        } else c.bead[i] = c.bead[i]! & ~bits;
        c.touch(x, ly);
    }

    /** The dots a cell shows now. */
    maskOf(c: Chunk, i: number, now: number): number {
        const f = this.fading ? fadeAt(now - c.time[i]!) : 1;
        const m = LEVEL_MASK[levelOf(Math.min(1, c.cover[i]!) * f)]!;
        // Beads go with the paint: they drop out at the last shade.
        return f > 0.35 ? (m | c.bead[i]! | c.streak[i]!) & FULL : m;
    }

    /** The top coat's shade of build now (R103): unkept paint loses it as it fades. */
    tierAt(c: Chunk, i: number, now: number): number {
        return tierOf(c.build[i]! * (this.fading ? fadeAt(now - c.time[i]!) : 1));
    }

    /** The under layer's dots that show now: its shade, minus every dot the top coat covers. */
    underOf(c: Chunk, i: number, now: number, top: number): number {
        if (!c.ulevel[i]) return 0;
        const f = this.fading ? fadeAt(now - c.time[i]!) : 1;
        return UNDER_MASK[levelOf((c.ulevel[i]! / 4) * f)]! & ~top & FULL;
    }

    /**
     * Report every cell whose dots changed since the last call (the changed box, plus, while
     * paint fades, all paint). Faded cells are cleared and empty chunks dropped (`onDrop`).
     * Returns true while any paint is still on its way out, i.e. another frame is needed.
     */
    update(now: number, draw: DrawCell, onDrop?: (c: Chunk) => void): boolean {
        let busy = false;
        const W = this.cols;
        for (const c of this.chunks.values()) {
            const all = this.fading && !c.empty;
            const x0 = all ? Math.min(c.px0, c.dx0) : c.dx0;
            const x1 = all ? Math.max(c.px1, c.dx1) : c.dx1;
            const y0 = all ? Math.min(c.py0, c.dy0) : c.dy0;
            const y1 = all ? Math.max(c.py1, c.dy1) : c.dy1;
            c.dx0 = c.dy0 = Infinity;
            c.dx1 = c.dy1 = -1;
            if (x1 < 0) continue;
            // Re-measure the painted box as we go (cells clear when they fade out).
            let nx0 = Infinity,
                nx1 = -1,
                ny0 = Infinity,
                ny1 = -1;
            if (!all) {
                nx0 = c.px0;
                nx1 = c.px1;
                ny0 = c.py0;
                ny1 = c.py1;
            }
            for (let y = y0; y <= y1; y++)
                for (let x = x0, i = y * W + x0; x <= x1; x++, i++) {
                    const m = this.maskOf(c, i, now);
                    const u = this.underOf(c, i, now, m);
                    const t = m ? this.tierAt(c, i, now) : 0;
                    const ut = u ? c.utier[i]! : 0;
                    const key =
                        m |
                        (u << 4) |
                        (m ? (c.color[i]! << 8) | (t << 24) : 0) |
                        (u ? (c.under[i]! << 16) | (ut << 26) : 0);
                    if (key !== c.shown[i]) {
                        c.shown[i] = key;
                        draw(c, x, y, m, c.color[i]!, u, c.under[i]!, t, ut);
                    }
                    if (!this.fading) continue;
                    if (now - c.time[i]! >= HOLD + FADE) {
                        c.cover[i] = c.wet[i] = c.bead[i] = c.streak[i] = c.color[i] = 0;
                        c.build[i] = c.under[i] = c.ulevel[i] = c.utier[i] = 0;
                    } else if (c.cover[i]! > 0 || c.bead[i] || c.streak[i] || c.ulevel[i]) {
                        busy = true;
                        if (x < nx0) nx0 = x;
                        if (x > nx1) nx1 = x;
                        if (y < ny0) ny0 = y;
                        if (y > ny1) ny1 = y;
                    }
                }
            if (all) {
                c.px0 = nx0;
                c.px1 = nx1;
                c.py0 = ny0;
                c.py1 = ny1;
            }
            if (c.empty) {
                this.chunks.delete(c.index);
                onDrop?.(c);
            }
        }
        return busy;
    }

    /** Switch between fading and kept paint without a jump: what shows now is what stays (or fades). */
    setFading(on: boolean, now: number): void {
        if (on === this.fading) return;
        for (const c of this.chunks.values())
            for (let y = c.py0; y <= c.py1; y++)
                for (let x = c.px0, i = y * this.cols + x; x <= c.px1; x++, i++) {
                    if (!on) {
                        const f = fadeAt(now - c.time[i]!);
                        c.cover[i] = c.cover[i]! * f;
                        c.build[i] = c.build[i]! * f;
                        c.ulevel[i] = levelOf((c.ulevel[i]! / 4) * f);
                    }
                    c.time[i] = now;
                    c.touch(x, y);
                }
        this.fading = on;
    }

    /** A cell's build, as kept paint had it (R103). */
    private setBuild(x: number, y: number, build: number): void {
        const c = this.chunk(y);
        if (c) c.build[(y - c.index * CHUNK_ROWS) * this.cols + x] = build;
    }

    /** Wipe everything; `onDrop` gets each chunk so its canvas can go. */
    clear(onDrop?: (c: Chunk) => void): void {
        for (const c of this.chunks.values()) onDrop?.(c);
        this.chunks.clear();
    }

    /**
     * Kept paint as bytes: per painted cell x (u16), y (u16), shade level (u8), colour (u8),
     * bead dots (u8), under shade level (u8), under colour (u8). Only the visible shades are kept
     * (a reload has nothing wet left to run). Each level byte holds its layer's shade of build
     * (R103) + 1 in its high nibble; 0 there is paint kept before build-up, which shows at full.
     */
    serialize(now: number): { palette: string[]; data: Uint8Array } {
        const cells: number[] = [];
        for (const c of this.chunks.values())
            for (let y = c.py0; y <= c.py1; y++)
                for (let x = c.px0, i = y * this.cols + x; x <= c.px1; x++, i++) {
                    const f = this.fading ? fadeAt(now - c.time[i]!) : 1;
                    const level = levelOf(Math.min(1, c.cover[i]!) * f);
                    const under = levelOf((c.ulevel[i]! / 4) * f);
                    const dots = c.bead[i]! | c.streak[i]!;
                    if (!level && !dots && !under) continue;
                    const tier = this.tierAt(c, i, now);
                    cells.push(x, c.index * CHUNK_ROWS + y, level | ((tier + 1) << 4));
                    cells.push(c.color[i]!, dots);
                    cells.push(
                        under ? under | ((c.utier[i]! + 1) << 4) : 0,
                        under ? c.under[i]! : 0,
                    );
                }
        const data = new Uint8Array((cells.length / 7) * CELL_BYTES);
        const v = new DataView(data.buffer);
        for (let k = 0, o = 0; k < cells.length; k += 7, o += CELL_BYTES) {
            v.setUint16(o, cells[k]!);
            v.setUint16(o + 2, cells[k + 1]!);
            for (let b = 2; b < 7; b++) v.setUint8(o + b + 2, cells[k + b]!);
        }
        return { palette: [...this.palette], data };
    }

    /** Paint back what `serialize` wrote, `scale` = old cell size ÷ new (a different screen). */
    load(palette: string[], data: Uint8Array, now: number, scale = 1): void {
        // Kept shades go back as they were: the texture already shaped them when they were sprayed.
        const texture = this.texture;
        this.texture = null;
        this.loadCells(palette, data, now, scale);
        this.texture = texture;
    }

    private loadCells(palette: string[], data: Uint8Array, now: number, scale: number): void {
        const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
        for (let o = 0; o + CELL_BYTES <= data.length; o += CELL_BYTES) {
            const hex = palette[v.getUint8(o + 5)];
            const underHex = palette[v.getUint8(o + 8)];
            const ub = underHex ? v.getUint8(o + 7) : 0;
            const ulevel = ub & 7;
            if (!hex && !ulevel) continue;
            const color = hex ? this.colorIndex(hex) : 0;
            const lb = v.getUint8(o + 4);
            const level = lb & 7;
            const build = tierBuild(lb >> 4 ? (lb >> 4) - 1 : FULL_TIER);
            const ubuild = tierBuild(ub >> 4 ? (ub >> 4) - 1 : FULL_TIER);
            const bits = v.getUint8(o + 6);
            const x0 = Math.floor(v.getUint16(o) * scale);
            const y0 = Math.floor(v.getUint16(o + 2) * scale);
            const n = Math.max(1, Math.round(scale));
            for (let y = y0; y < y0 + n; y++)
                for (let x = x0; x < x0 + n; x++) {
                    if (!this.inside(x, y)) continue;
                    // The under layer first, so the top coat goes over it as it did.
                    if (ulevel) {
                        this.deposit(x, y, ulevel / 4, 0, this.colorIndex(underHex!), now);
                        this.setBuild(x, y, ubuild);
                    }
                    if (!color) continue;
                    if (level) this.deposit(x, y, level / 4, 0, color, now);
                    if (bits && scale === 1) this.bead(x, y, bits, true, color, now);
                    this.setBuild(x, y, build);
                }
        }
    }
}
