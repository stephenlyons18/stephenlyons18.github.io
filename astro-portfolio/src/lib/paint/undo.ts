/**
 * Undo for paint (R98). A step is one stroke and the drips it set running, or one Clear.
 *
 * The surface journals each cell a step changes, the first time it changes it: the cell's values
 * from before. Undo swaps those back in and keeps what it took out, so redo is the same swap again.
 * A Clear keeps the chunks it took away. Pure data: no DOM.
 */
import type { Chunk } from './surface';

/** Float and byte fields kept per cell. */
const NF = 4;
const NB = 6;

export class Step {
    /** Cells journaled: absolute index (row × cols + column) and their values. */
    n = 0;
    cell = new Int32Array(64);
    f = new Float32Array(64 * NF);
    b = new Uint8Array(64 * NB);
    readonly seen = new Set<number>();
    /** A Clear: the chunks it took away (swapped back on undo). */
    chunks: Map<number, Chunk> | null = null;

    /** Keep cell i of chunk c (absolute index k) as it is now, unless this step already has. */
    note(k: number, c: Chunk, i: number): void {
        if (this.seen.has(k)) return;
        this.seen.add(k);
        if (this.n === this.cell.length) this.grow();
        const n = this.n++;
        this.cell[n] = k;
        this.f[n * NF] = c.cover[i]!;
        this.f[n * NF + 1] = c.wet[i]!;
        this.f[n * NF + 2] = c.time[i]!;
        this.f[n * NF + 3] = c.build[i]!;
        this.b[n * NB] = c.color[i]!;
        this.b[n * NB + 1] = c.bead[i]!;
        this.b[n * NB + 2] = c.streak[i]!;
        this.b[n * NB + 3] = c.under[i]!;
        this.b[n * NB + 4] = c.ulevel[i]!;
        this.b[n * NB + 5] = c.utier[i]!;
    }

    /** Exchange cell n's kept values with chunk c's cell i. */
    swapCell(n: number, c: Chunk, i: number): void {
        const f = this.f;
        const b = this.b;
        let t: number;
        t = c.cover[i]!;
        c.cover[i] = f[n * NF]!;
        f[n * NF] = t;
        t = c.wet[i]!;
        c.wet[i] = f[n * NF + 1]!;
        f[n * NF + 1] = t;
        t = c.time[i]!;
        c.time[i] = f[n * NF + 2]!;
        f[n * NF + 2] = t;
        t = c.build[i]!;
        c.build[i] = f[n * NF + 3]!;
        f[n * NF + 3] = t;
        for (const [k, a] of [c.color, c.bead, c.streak, c.under, c.ulevel, c.utier].entries()) {
            t = a[i]!;
            a[i] = b[n * NB + k]!;
            b[n * NB + k] = t;
        }
    }

    /** Cells this step holds (what it costs to keep). */
    get size(): number {
        if (!this.chunks) return this.n;
        let s = 0;
        for (const c of this.chunks.values()) s += c.cover.length;
        return s;
    }

    get empty(): boolean {
        return !this.n && !this.chunks?.size;
    }

    private grow(): void {
        const cell = new Int32Array(this.cell.length * 2);
        cell.set(this.cell);
        const f = new Float32Array(cell.length * NF);
        f.set(this.f);
        const b = new Uint8Array(cell.length * NB);
        b.set(this.b);
        this.cell = cell;
        this.f = f;
        this.b = b;
    }
}

/** Most steps kept, and most journaled cells across them (26 bytes of values each, ~31 MB). */
export const MAX_STEPS = 100;
export const MAX_CELLS = 1_200_000;

/** The undo and redo stacks for one surface. */
export class History {
    readonly done: Step[] = [];
    readonly undone: Step[] = [];

    /** A new step: it goes on the undo stack, and anything undone can't come back any more. */
    begin(): Step {
        const s = new Step();
        this.push(s);
        return s;
    }

    push(s: Step): void {
        this.undone.length = 0;
        this.done.push(s);
        this.trim();
    }

    /** Drop a step that changed nothing (a click off the surface). */
    end(s: Step): void {
        if (s.empty && this.done.at(-1) === s) this.done.pop();
        else this.trim();
    }

    /** The step to undo, moved to the redo stack (the caller swaps it). */
    undo(): Step | undefined {
        const s = this.done.pop();
        if (s) this.undone.push(s);
        return s;
    }

    redo(): Step | undefined {
        const s = this.undone.pop();
        if (s) this.done.push(s);
        return s;
    }

    get canUndo(): boolean {
        return this.done.length > 0;
    }
    get canRedo(): boolean {
        return this.undone.length > 0;
    }

    clear(): void {
        this.done.length = 0;
        this.undone.length = 0;
    }

    /** Forget the oldest steps past the caps (the newest always stays). */
    private trim(): void {
        let cells = 0;
        for (const s of this.done) cells += s.size;
        while (this.done.length > 1 && (this.done.length > MAX_STEPS || cells > MAX_CELLS))
            cells -= this.done.shift()!.size;
    }
}
