/**
 * Drip physics for spray paint (R53). Pure: it moves runs on a Surface, paint.ts only draws them.
 *
 * The model is thin-film flow, simplified:
 * - A cell sags when its wet load passes the threshold (src/data/paint.ts DRIPS): the excess runs
 *   off into a drip in that column. Holding the can still keeps pushing paint past the threshold,
 *   and that excess feeds the run below (paint flows down its own channel), so a longer hold makes
 *   more runs, and longer, faster, fatter ones.
 * - A run's head moves at a terminal speed that grows with the paint it carries,
 *   v ≈ K·(vol − PIN)^⅔ (a film's speed goes as its thickness squared, and a bead's thickness as
 *   its volume^⅓). Below PIN, surface tension holds the bead and it creeps to a stop.
 * - The wall is rough: a smooth per-row factor slows the head at "catches" without ever stopping
 *   it dead, and the speed eases toward its target, so a run never stops and then lurches
 *   (ART_DIRECTION: spray paint running down a wall).
 * - Every row the head passes costs it paint (the stem it leaves behind). Runs never detach, fall
 *   or splat. Stopped runs keep their teardrop bead (▗█▖ / ▟█▙ / ▜█▛), sized by what's left.
 * - Runs taper (R77): the stem is as wide as the paint it carries, 1½ cells for a fat run, one cell,
 *   then a one-dot thread as it runs out; a thinner stem costs less per row, so tails run on.
 * - A run through wet paint takes some of it along (it grows) and slides faster than on dry wall.
 * - Viscosity (src/data/paint.ts FLOWS) scales the speed and what each row of stem costs.
 */
import { toothAt, type Surface } from './surface';
import type { Step } from './undo';
import { BL, BR, FULL, TL, TR } from './spray';

/** Wet coats a stopped bead holds against gravity. */
export const PIN = 0.8;
/** Coats a run leaves behind per row of stem. */
export const STEM = 0.55;
/** Speed scale, cells per second. */
export const K = 4.5;
/** Fastest a head ever runs, cells per second (~130px/s). */
export const VMAX = 22;
/** Seconds for the speed to ease to its target (no jumps). */
export const EASE = 0.14;
/** Below this many cells per second a pinned bead has stopped. */
export const REST = 0.25;
/** Seconds a stopped run waits for more paint before it's left as it is. */
export const SETTLE = 1.5;
export const MAX_DRIPS = 160;
/** Most a bead can carry; past it the paint pools where it is (a run never goes on for ever). */
export const MAX_VOL = 9;
/** A run carrying this much leaves a 1½-cell stem; under THIN_VOL, a one-dot thread. */
export const FAT_VOL = 5;
export const THIN_VOL = 1.8;
/** Share of a wet cell's paint a passing run takes along, and how much faster it runs over wet paint. */
export const PICKUP = 0.35;
export const WET_SLIDE = 1.3;
/**
 * Paint gathers: overflow within this many columns of a run feeds it, so a held can makes a few
 * distinct runs a few cells apart rather than a curtain of one per column.
 */
export const GATHER = 3;
/** Wet load (coats) that counts as a wet surface. */
const WET = 0.15;

/** Paint viscosity: × head speed, × paint per row of stem. */
export interface Viscosity {
    speed: number;
    stem: number;
}

export interface Drip {
    x: number;
    /** The row the run started from (paint above it, down to here, feeds it). */
    top: number;
    /** Head position in rows (fractional), and the last row painted as stem. */
    y: number;
    row: number;
    vol: number;
    v: number;
    color: number;
    /** Seconds since it last moved. */
    still: number;
    seed: number;
    /** Bead dots it has put down: [x, y, bits] triples, so a moving head can take them back. */
    bead: number[];
    /** The undo step (R98) it paints into: the one that started it, or a newer one that adopted it. */
    step: Step | null;
}

/**
 * The stem a run leaves on one row, by the paint it carries: [dx, dot bits] cells. `side` (±1) is
 * the run's own: which half a thread takes, and which side a fat stem spreads to. With the stem's
 * cost per row (a thread costs under a third, a fat stem 1.4×).
 */
export function stemShape(vol: number, side: 1 | -1): { cells: [number, number][]; cost: number } {
    if (vol >= FAT_VOL)
        return {
            cells: [
                [0, FULL],
                [side, side > 0 ? TL | BL : TR | BR],
            ],
            cost: 1.4,
        };
    if (vol >= THIN_VOL) return { cells: [[0, FULL]], cost: 1 };
    return { cells: [[0, side > 0 ? TR | BR : TL | BL]], cost: 0.3 };
}

/** Terminal speed for a bead of `vol` coats on smooth wall (cells/s). */
export const terminal = (vol: number) =>
    vol > PIN ? Math.min(VMAX, K * Math.pow(vol - PIN, 2 / 3) + 1.5) : 0;

/** Smooth wall roughness along a column: 0.55..1.1, continuous in y. */
export function roughness(seed: number, y: number): number {
    const h = (n: number) => {
        let t = Math.imul(seed ^ Math.imul(n, 0x9e3779b1), 0x85ebca6b);
        t ^= t >>> 13;
        t = Math.imul(t, 0xc2b2ae35);
        return ((t ^ (t >>> 16)) >>> 0) / 2 ** 32;
    };
    // Value noise over 3-row spans, smoothstepped: catches are gradual, never a step.
    const s = y / 3;
    const i = Math.floor(s);
    const f = s - i;
    const u = f * f * (3 - 2 * f);
    return 0.55 + 0.55 * (h(i) + (h(i + 1) - h(i)) * u);
}

/** The teardrop for a bead of `vol` at head row h: [dx, dy, bits] relative to (x, h). */
export function beadShape(vol: number, moved: boolean): [number, number, number][] {
    if (vol >= 2.4)
        return [
            [-1, -1, BR], // ▗
            [1, -1, BL], //  ▖
            [-1, 0, TR | BL | BR], // ▟
            [1, 0, TL | BL | BR], //  ▙
            [-1, 1, TL | TR | BR], // ▜
            [0, 1, FULL],
            [1, 1, TL | TR | BL], //  ▛
        ];
    if (vol >= 0.55)
        return [
            [-1, 0, BR], // ▗
            [1, 0, BL], //  ▖
            [-1, 1, TR], // ▝
            [0, 1, FULL],
            [1, 1, TL], //  ▘
        ];
    return moved ? [[0, 1, TL | TR]] : []; // ▀: a rounded end
}

export class Drips {
    readonly list: Drip[] = [];
    private seed = 1;
    /** How runny the paint is (paint.ts sets it from the Flow option). */
    viscosity: Viscosity = { speed: 1, stem: 1 };
    constructor(readonly surface: Surface) {}

    /**
     * `excess` coats ran off cell (x, y): feed the nearest run of its colour draining this column or
     * one within GATHER of it, or start one here. Never a run of another colour (R102): that run
     * would carry its own colour down over the new coat.
     */
    overflow(x: number, y: number, excess: number, color: number): void {
        let best: Drip | undefined;
        for (const d of this.list) {
            if (d.color !== color) continue;
            const dx = Math.abs(d.x - x);
            if (dx > GATHER || y < d.top - 3 || y > d.row + 1) continue;
            if (!best || dx < Math.abs(best.x - x)) best = d;
            if (dx === 0) break;
        }
        if (!best && this.list.length >= MAX_DRIPS) {
            // Too many runs: the nearest one of its colour takes it; with none, the paint pools.
            for (const d of this.list) {
                if (d.color !== color) continue;
                const far = Math.abs(d.x - x) + Math.abs(d.row - y);
                if (!best || far < Math.abs(best.x - x) + Math.abs(best.row - y)) best = d;
            }
        }
        if (best) {
            best.vol = Math.min(MAX_VOL, best.vol + excess);
            return;
        }
        if (this.list.length >= MAX_DRIPS) return;
        this.list.push({
            x,
            top: y,
            y,
            row: y,
            vol: Math.min(MAX_VOL, excess),
            v: 0,
            color,
            still: 0,
            seed: (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0),
            bead: [],
            step: this.surface.step,
        });
    }

    /** Advance every run by dt seconds. Returns true while any is still moving or settling. */
    step(dt: number, now: number): boolean {
        const s = this.surface;
        const recording = s.step;
        dt = Math.min(dt, 0.05); // a long frame (tab switch) mustn't teleport heads
        for (let k = this.list.length - 1; k >= 0; k--) {
            const d = this.list[k]!;
            // A run's paint goes into the stroke being sprayed now, if any, or else into the newest
            // step (R102): every cell's journal entries stay in time order, so undo, one step at a
            // time, can never put back paint a later step laid.
            s.step = recording ?? d.step;
            // Over wet paint the head slides; over dry wall it catches on the roughness, and on a
            // textured surface (R94) on its recesses too: a run slows crossing a mortar joint or a
            // gate's groove. Smooth steel lets it slide; a sloped wall has less gravity along it.
            const wet = s.wetAt(d.x, d.row + 1, now) > WET;
            const t = s.texture;
            const ground = t ? t.speed * (0.45 + 0.55 * toothAt(t, d.x, d.row + 1)) : 1;
            const target =
                terminal(d.vol) *
                this.viscosity.speed *
                ground *
                (wet ? WET_SLIDE : roughness(d.seed, d.y));
            d.v += (target - d.v) * Math.min(1, dt / EASE);
            if (target === 0 && d.v < REST) d.v = 0;
            if (d.v > 0) {
                d.still = 0;
                d.y = Math.min(d.y + d.v * dt, s.rows - 1);
                const to = Math.floor(d.y);
                if (to > d.row) {
                    const side = d.seed & 1 ? 1 : -1;
                    for (let r = d.row + 1; r <= to; r++) {
                        // Running water (tooth 0) carries the run away: it ends where it meets it.
                        if (t && !toothAt(t, d.x, r)) {
                            d.vol = 0;
                            d.v = 0;
                            d.y = r - 1;
                            break;
                        }
                        // Wet paint in the way joins the run.
                        d.vol = Math.min(MAX_VOL, d.vol + s.takeWet(d.x, r, now, PICKUP));
                        const { cells, cost } = stemShape(d.vol, side);
                        for (const [dx, bits] of cells) s.stem(d.x + dx, r, d.color, now, bits);
                        d.vol = Math.max(0, d.vol - STEM * cost * this.viscosity.stem);
                    }
                    d.row = Math.max(d.row, Math.min(to, Math.floor(d.y)));
                }
                // The bottom of the page: what's left runs off the edge, so the bead pins there
                // (and the run settles, rather than restarting every frame).
                if (d.y >= s.rows - 1) {
                    d.v = 0;
                    d.vol = Math.min(d.vol, PIN * 0.99);
                }
            } else d.still += dt;
            this.placeBead(d, now);
            if (d.still > SETTLE) this.list.splice(k, 1);
        }
        s.step = recording;
        return this.list.length > 0;
    }

    /** Move the bead to the head, sized by what the run carries now. */
    private placeBead(d: Drip, now: number): void {
        const s = this.surface;
        const shape = beadShape(d.vol, d.row > d.top);
        const want: number[] = [];
        for (const [dx, dy, bits] of shape) want.push(d.x + dx, d.row + dy, bits);
        if (want.length === d.bead.length && want.every((v, i) => v === d.bead[i])) return;
        for (let i = 0; i < d.bead.length; i += 3)
            s.bead(d.bead[i]!, d.bead[i + 1]!, d.bead[i + 2]!, false, d.color, now);
        for (let i = 0; i < want.length; i += 3)
            s.bead(want[i]!, want[i + 1]!, want[i + 2]!, true, d.color, now);
        d.bead = want;
    }

    /** A new step was kept: the runs still going are part of it from now on (undoing it stops them). */
    adopt(step: Step): void {
        for (const d of this.list) d.step = step;
    }

    /** Stop the runs of a step (it's being undone: its journal puts their paint back). */
    drop(step: Step): void {
        for (let k = this.list.length - 1; k >= 0; k--)
            if (this.list[k]!.step === step) this.list.splice(k, 1);
    }

    clear(): void {
        this.list.length = 0;
    }
}
