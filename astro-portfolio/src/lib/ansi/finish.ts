/**
 * A piece's finishing passes, after its letters, 3D and drips: sparkles, the backdrop cloud and
 * overspray. Moved out of piece.ts in R106 so the lettering v2 looks (letters.ts), bubble included,
 * get the same cloud as wildstyle. Each pass draws from `rand` in the same order as before, so the
 * original wildstyle pieces are unchanged (ansi.test.ts locks them).
 */
import { C } from './grid';

/** A piece's class grid while it is being drawn. */
export interface Canvas {
    cells: Uint8Array;
    W: number;
    H: number;
}

const getter = ({ cells, W, H }: Canvas) => {
    const get = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < W && y < H ? cells[y * W + x]! : 0;
    const put = (x: number, y: number, v: number) => {
        if (x >= 0 && y >= 0 && x < W && y < H) cells[y * W + x] = v;
    };
    // Part of the piece itself (not its 3D).
    const solid = (x: number, y: number) => {
        const v = get(x, y);
        return v !== 0 && v !== C['p-x1'] && v !== C['p-x2'];
    };
    return { get, put, solid };
};

/** A 4-point star: long vertical arms, shorter horizontal ones, an open centre glint. */
const STAR = [
    [0, -3],
    [0, -2],
    [0, -1],
    [-2, 0],
    [-1, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [0, 2],
    [0, 3],
];

/** Sparkles: small 4-point stars in clear space near the piece's corners and top edge. */
export function addSparkles(cv: Canvas, count: number, rand: () => number) {
    const { W, H } = cv;
    const { get, put, solid } = getter(cv);
    const clear = (x: number, y: number) => {
        for (let dy = -3; dy <= 3; dy++)
            for (let dx = -3; dx <= 3; dx++) if (get(x + dx, y + dy)) return false;
        return x > 2 && y > 2 && x < W - 3 && y < H - 3;
    };
    let placed = 0;
    for (let t = 0; t < 400 && placed < count; t++) {
        // Bias to the top-right and bottom-left, where graffiti stars usually sit.
        const corner = placed % 2 === 0;
        const x = Math.floor(corner ? W * (0.55 + rand() * 0.45) : rand() * W * 0.45);
        const y = Math.floor(corner ? rand() * H * 0.45 : H * (0.45 + rand() * 0.4));
        if (!clear(x, y)) continue;
        // Only near the piece (within 6u of something), so stars belong to it.
        let near = false;
        for (let dy = -6; dy <= 6 && !near; dy++)
            for (let dx = -6; dx <= 6 && !near; dx++) if (solid(x + dx, y + dy)) near = true;
        if (!near) continue;
        for (const [dx, dy] of STAR) put(x + dx!, y + dy!, C['p-sp']);
        placed++;
    }
}

/**
 * Backdrop cloud: a soft-edged blob `spread` units round the whole piece, its edge scalloped, with
 * bubbles spraying off it, behind everything (MUSTER, SHAPER): depth for the piece.
 */
export function addCloud(cv: Canvas, spread: number, rand: () => number) {
    const { cells, W, H } = cv;
    const { get, put } = getter(cv);
    // Distance to the piece, by a two-pass chamfer transform (3 straight, 4 diagonal ≈ 3√2):
    // linear in the canvas, so it is cheap enough to run in the browser for the wall (R32).
    const INF = 1 << 14;
    const dist = new Uint16Array(W * H);
    for (let i = 0; i < W * H; i++) dist[i] = cells[i] ? 0 : INF;
    const relax = (i: number, j: number, c: number) => {
        if (dist[j]! + c < dist[i]!) dist[i] = dist[j]! + c;
    };
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (x > 0) relax(i, i - 1, 3);
            if (y > 0) {
                relax(i, i - W, 3);
                if (x > 0) relax(i, i - W - 1, 4);
                if (x < W - 1) relax(i, i - W + 1, 4);
            }
        }
    for (let y = H - 1; y >= 0; y--)
        for (let x = W - 1; x >= 0; x--) {
            const i = y * W + x;
            if (x < W - 1) relax(i, i + 1, 3);
            if (y < H - 1) {
                relax(i, i + W, 3);
                if (x < W - 1) relax(i, i + W + 1, 4);
                if (x > 0) relax(i, i + W - 1, 4);
            }
        }
    const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
    const r = (x: number) =>
        spread *
        (0.55 +
            0.25 * Math.sin(x / 5 + ph[0]!) +
            0.15 * Math.sin(x / 2.3 + ph[1]!) +
            0.05 * Math.sin(x / 1.1 + ph[2]!));
    const cloud: number[] = [];
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (!cells[i] && dist[i]! <= 3 * r(x)) cloud.push(i);
        }
    for (const i of cloud) cells[i] = C['p-bg'];
    // Bubbles: small discs just off the cloud's edge.
    const disc = (px: number, py: number, rad: number) => {
        for (let dy = -rad; dy <= rad; dy++)
            for (let dx = -rad; dx <= rad; dx++)
                if (dx * dx + dy * dy <= rad * rad + rad && !get(px + dx, py + dy))
                    put(px + dx, py + dy, C['p-bg']);
    };
    let made = 0;
    for (let t = 0; t < 600 && made < Math.max(4, Math.round(W / 18)); t++) {
        const x = 2 + Math.floor(rand() * (W - 4));
        const y = 2 + Math.floor(rand() * (H - 4));
        const rad = 1 + Math.floor(rand() * 2);
        let near = false;
        let far = true;
        for (let dy = -rad - 3; dy <= rad + 3; dy++)
            for (let dx = -rad - 3; dx <= rad + 3; dx++) {
                const v = get(x + dx, y + dy);
                if (v === C['p-bg']) near = true;
                if (v && v !== C['p-bg'] && Math.abs(dx) <= rad + 1 && Math.abs(dy) <= rad + 1)
                    far = false;
            }
        if (!near || !far || get(x, y)) continue;
        disc(x, y, rad);
        made++;
    }
}

/** Overspray: single-unit mist 2–3u out from the piece, never touching it. */
/**
 * The units a backdrop cloud may cover (R106): bare wall reached from the canvas border, going round
 * the piece. What the piece encloses (counters, a pocket shut in between two letters) is not, so with
 * `keepOutside` every letter of every style sits on the same shade: cloud round the word, dark inside.
 */
export function outsideOf({ cells, W, H }: Canvas): Uint8Array {
    const outside = new Uint8Array(W * H);
    const stack: number[] = [];
    for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
        const i = stack.pop()!;
        if (outside[i] || (cells[i] && cells[i] !== C['p-sp'])) continue;
        outside[i] = 1;
        const x = i % W;
        if (x > 0) stack.push(i - 1);
        if (x < W - 1) stack.push(i + 1);
        if (i >= W) stack.push(i - W);
        if (i < (H - 1) * W) stack.push(i + W);
    }
    return outside;
}

/** Takes the cloud back off every unit `outside` doesn't mark (see outsideOf). */
export function keepOutside({ cells }: Canvas, outside: Uint8Array): void {
    for (let i = 0; i < cells.length; i++) if (!outside[i] && cells[i] === C['p-bg']) cells[i] = 0;
}

export function addOverspray(cv: Canvas, density: number, rand: () => number) {
    const { W, H } = cv;
    const { get, put } = getter(cv);
    const mist: [number, number][] = [];
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            if (get(x, y)) continue;
            let d1 = false;
            let d3 = false;
            for (let dy = -3; dy <= 3; dy++)
                for (let dx = -3; dx <= 3; dx++) {
                    if (!get(x + dx, y + dy)) continue;
                    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) d1 = true;
                    d3 = true;
                }
            if (!d1 && d3 && rand() < density) mist.push([x, y]);
        }
    for (const [x, y] of mist) put(x, y, C['p-os']);
}
