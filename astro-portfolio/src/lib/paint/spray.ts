/**
 * Spray paint (R53), the pure parts: cap profiles, the shade ramp as 2 × 2 dithers, colours.
 *
 * Paint lives on a grid of square cells. A cell holds `coverage` (coats: 1 = solid), shown in the
 * wall's ANSI shades: ░ ▒ ▓ █ as 1–4 lit dots of a 2 × 2 dither (the same dots the wall's tile
 * bakes, src/lib/ansi/wall.ts). Drip beads add quadrant blocks (▗ ▖ ▟ ▙ ▜ ▛) as explicit dot masks.
 */
import type { CapId } from '../../data/paint';

/** Dot bits in a cell's 2 × 2 mask. */
export const TL = 1;
export const TR = 2;
export const BL = 4;
export const BR = 8;
export const FULL = 15;

/** Shade level (0 none, ░ ▒ ▓ █) → lit dots, matching the wall's dither. */
export const LEVEL_MASK = [0, TL, TL | BR, TL | TR | BR, FULL] as const;
/**
 * The under layer's dots (R75), in the complementary order (TR, BL, BR, TL): a half coat over a
 * half coat lights all four dots, two colours side by side, instead of one hiding the other.
 */
export const UNDER_MASK = [0, TR, TR | BL, TR | BL | BR, FULL] as const;
/** Lit dots in a mask (0–4). */
export const dotCount = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
export const LEVEL_GLYPH = [' ', '░', '▒', '▓', '█'] as const;

/** Coverage → shade level. Thresholds sit halfway between the ramp's 0/¼/½/¾/1. */
export function levelOf(coverage: number): number {
    if (coverage < 0.125) return 0;
    if (coverage < 0.375) return 1;
    if (coverage < 0.625) return 2;
    if (coverage < 0.875) return 3;
    return 4;
}

/**
 * Visible coats per wet coat. Spray covers faster than it soaks: a normal-speed pass reads as a
 * solid stroke, while the wet load (what drips) builds at the slower `flow`.
 */
export const COVER_GAIN = 2.5;

export interface Cap {
    /** Coats per second at the centre while the button is held (at the closest width). */
    flow: number;
    /** How far the stamp reaches, × the radius (overspray past the ring). */
    reach: number;
    /** Square instead of round (Chebyshev distance). */
    square?: boolean;
    /**
     * A flat chisel cap: the spray is an ellipse this many times as thin as it is long, its long
     * axis along the nib (45°, the / diagonal, unless turned: R101), so the line is thick or thin
     * with the direction of the stroke.
     */
    chisel?: number;
    /** A pen: each pass lays coverage directly instead of building up over time. */
    pen?: boolean;
    /**
     * How fast its paint builds up to the full colour (R105), × BUILD_GAIN: a tight jet lands dense
     * and rich, a wide mist light, big droplets rich, and a pen is opaque at once.
     */
    build: number;
    /** Paint per cell at distance d (0 centre, 1 the ring) for one pass; `rnd` is 0..1. */
    profile(d: number, rnd: () => number): number;
}

/** A hard edge: full to `solid`, then a linear fall to nothing at `edge`. */
const hard = (d: number, solid: number, edge: number) =>
    d < solid ? 1 : Math.max(0, (edge - d) / (edge - solid));

/*
 * The caps (src/data/paint.ts CAPS), each after how the real one sprays. Flow is per cell, so a thin
 * cap held still floods its few cells (and drips) where a fat one spreads the same can wide.
 */
export const CAP_PROFILES: Record<CapId, Cap> = {
    // A needle: one hard line of cells, heavy.
    needle: {
        flow: 9,
        reach: 1,
        build: 1,
        profile: (d, rnd) => hard(d, 0.6, 1) * (0.8 + 0.4 * rnd()),
    },
    // Skinny: a crisp line, a little dithered edge.
    skinny: {
        flow: 7,
        build: 1,
        reach: 1.1,
        profile: (d, rnd) => (d < 1.1 ? Math.exp(-d * d * 2.5) * (0.7 + 0.6 * rnd()) : 0),
    },
    // Soft: a round cone of droplets, dense core, a speckled falloff past the ring.
    soft: {
        flow: 5,
        build: 1,
        reach: 1.35,
        profile: (d, rnd) => Math.exp(-d * d * 2.2) * (0.35 + 1.3 * rnd()),
    },
    // Fat: even coverage across the ring, then a short clean edge.
    fat: {
        flow: 5,
        build: 0.6,
        reach: 1.15,
        profile: (d, rnd) => hard(d, 0.85, 1.15) * (0.75 + 0.5 * rnd()),
    },
    // Jumbo: a wide flat core at high output, then a long misty overspray.
    jumbo: {
        flow: 16,
        build: 0.7,
        reach: 1.5,
        profile: (d, rnd) =>
            (d < 0.75 ? 1 : Math.exp(-(((d - 0.75) / 0.3) ** 2))) * (0.6 + 0.8 * rnd()) +
            (d > 0.7 && rnd() < 0.08 ? 0.5 : 0),
    },
    // Chisel: a flat slot with a hard edge.
    chisel: {
        flow: 6,
        build: 1.2,
        reach: 1.05,
        chisel: 0.22,
        profile: (d, rnd) => hard(d, 0.8, 1.05) * (0.75 + 0.5 * rnd()),
    },
    // Splatter: sparse heavy flecks: few cells, lots of paint each (they're what runs first).
    splatter: {
        flow: 5,
        build: 2,
        reach: 1.5,
        profile: (d, rnd) => (rnd() < 0.07 * (1.1 - d * 0.6) ? 6 + 6 * rnd() : 0),
    },
    // A pixel pen: every cell of the square goes solid at once.
    block: { flow: 6, reach: 1, square: true, pen: true, build: 20, profile: () => 1 },
};

/** The radius flow is tuned at (the default soft cap, ~3 cells). */
export const FLOW_REF_R = 3;

/**
 * How much paint a cell gets at a cap radius, relative to FLOW_REF_R: a stroke's coat is the can's
 * output over (width × speed), so a thin cap lays a solid line where a wide one (or the same cap held
 * farther from the wall) lands lighter. Coverage takes all of it; the wet load only its square root,
 * so a needle covers at a normal speed but still needs a moment's pause to run.
 */
export function capFlow(r: number, cap?: Cap): { cover: number; wet: number } {
    // A chisel sprays the same can through a much smaller area than a round cap of its length.
    const eff = cap?.chisel ? r * Math.sqrt(cap.chisel) : r;
    const k = Math.min(4, Math.max(0.35, FLOW_REF_R / Math.max(0.1, eff)));
    return { cover: k, wet: Math.sqrt(k) };
}

/** The chisel nib's angle by default: 45°, the / diagonal. */
export const NIB_ANGLE = 45;

/** An angle as the nib sees it: whole degrees, 0–179 (a nib turned 180° is the same nib). */
export const normalAngle = (a: number) => ((Math.round(a) % 180) + 180) % 180;

/**
 * A cell's distance from the cap's centre in radii (1 = on the ring). A chisel's nib lies at
 * `angle` degrees, counter-clockwise from the horizontal as seen on screen (R101).
 */
export function capDist(cap: Cap, dx: number, dy: number, size: number, angle = NIB_ANGLE): number {
    if (cap.square) return Math.max(Math.abs(dx), Math.abs(dy)) / Math.max(1, size);
    if (cap.chisel) {
        const a = (angle * Math.PI) / 180;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const u = dx * c - dy * sn; // along the nib (y is down on screen)
        const v = dx * sn + dy * c;
        return Math.hypot(u, v / cap.chisel) / size;
    }
    return Math.hypot(dx, dy) / size;
}

/** The radius a cap actually reaches in cells (Block's size 1 is one cell, size 2 is 3 × 3). */
export function capExtent(cap: Cap, size: number, far = 0): number {
    return cap.square ? size - 1 : Math.max(1, Math.ceil(size * (cap.reach + 0.4 * far)));
}

/**
 * The cells a stamp can touch, with their distances, cached per cap, size and mist (R94): a stamp
 * used to compute a distance for every cell of its square box, every time; a jumbo cap at full width
 * tests ~8,600 cells to hit ~6,500. Packed [dx, dy, d] triplets, **bottom row first**. The same cells
 * in the same order as before, so the same random draws give the same paint.
 */
const stampCells = new WeakMap<Cap, Map<string, Float64Array>>();
function cellsOf(cap: Cap, size: number, mist: number, angle: number): Float64Array {
    let byKey = stampCells.get(cap);
    if (!byKey) stampCells.set(cap, (byKey = new Map()));
    const key = `${size}|${mist}|${angle}`;
    let cells = byKey.get(key);
    if (cells) return cells;
    const R = capExtent(cap, size, mist);
    const reach = cap.reach + 0.4 * mist;
    const out: number[] = [];
    for (let dy = R; dy >= -R; dy--)
        for (let dx = -R; dx <= R; dx++) {
            const d = capDist(cap, dx, dy, size, angle);
            if (!cap.square && d > reach) continue;
            out.push(dx, dy, d);
        }
    // A few sizes (and nib angles) per cap are in use at a time (the width slider has ten steps).
    if (byKey.size > 48) byKey.clear();
    byKey.set(key, (cells = Float64Array.from(out)));
    return cells;
}

/**
 * One pass of the cap at a cell: calls `fn(dx, dy, w)` for every cell it touches, **bottom row
 * first** (paint runs from the bottom of a blob, so drips start there; see Drips.overflow). Held
 * farther from the wall (`far` > 0) a round cap also mists a little past its ring.
 */
export function stamp(
    cap: Cap,
    size: number,
    rnd: () => number,
    fn: (dx: number, dy: number, w: number) => void,
    far = 0,
    angle = NIB_ANGLE,
): void {
    const mist = cap.pen || cap.square ? 0 : far;
    // Only a chisel has a nib to turn: every other cap shares one set of cells.
    const cells = cellsOf(cap, size, mist, cap.chisel ? normalAngle(angle) : NIB_ANGLE);
    for (let i = 0; i < cells.length; i += 3) {
        let w = cap.profile(cells[i + 2]!, rnd);
        if (mist && rnd() < 0.06 * mist) w += 0.3;
        if (w > 0) fn(cells[i]!, cells[i + 1]!, w);
    }
}

/**
 * Can pressure (R94). An aerosol's propellant cools as it boils off, and a colder can has less
 * pressure: a long continuous spray comes out weaker and starts to sputter (droplets instead of a
 * fine mist), and it recovers while the button is up. Writers pulse the cap for that reason.
 *
 * Modelled as `chill`: seconds of spray, bleeding off with time constant COOL.RECOVER while not
 * spraying. The first COOL.GRACE seconds cost nothing; past that the output falls COOL.RATE a
 * second, to COOL.MIN.
 */
export const COOL = { GRACE: 2.5, RATE: 0.06, MIN: 0.62, RECOVER: 1 } as const;

/** Chill after `dt` seconds, spraying or not. */
export function chillAfter(chill: number, dt: number, spraying: boolean): number {
    return spraying ? chill + dt : chill * Math.exp(-dt / COOL.RECOVER);
}

/** Output (× flow) for a can this chilled: 1 when warm, COOL.MIN at the coldest. */
export function pressure(chill: number): number {
    return Math.max(COOL.MIN, 1 - COOL.RATE * Math.max(0, chill - COOL.GRACE));
}

/**
 * Sputter at an output: the chance a cell's droplets drop out of a pass (0 until the output falls
 * below 0.9, then up to ~0.3 at the coldest). A dropout's paint comes out as the odd heavy spit.
 */
export function sputter(p: number): number {
    return Math.max(0, (0.9 - p) / (0.9 - COOL.MIN)) * 0.3;
}

/** `#rgb` / `#rrggbb` (any case, `#` optional) → `#rrggbb`, or null. */
export function normalizeHex(input: string): string | null {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
    if (!m) return null;
    const h = m[1]!.toLowerCase();
    return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h);
}

/** A CSS colour as computed (`rgb(…)`, `#hex`) → `#rrggbb`, or null. */
export function cssToHex(css: string): string | null {
    const hex = normalizeHex(css);
    if (hex) return hex;
    const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(css.trim());
    if (!m) return null;
    return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
}

/** `#rrggbb` → one little-endian RGBA pixel (what a Uint32Array over ImageData holds). */
export function hexToPixel(hex: string): number {
    const n = parseInt(hex.slice(1), 16);
    return ((0xff << 24) | ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)) >>> 0;
}

/** Icon grid for the cap menu: wide enough to show a short stroke. */
export const ICON_W = 17;
export const ICON_H = 11;
/** Each cap's icon stroke radius, chosen so the icons read thin → fat like the caps do. */
const ICON_SIZE: Record<CapId, number> = {
    needle: 0.45,
    skinny: 1,
    soft: 1.9,
    fat: 2,
    jumbo: 3.2,
    chisel: 3,
    splatter: 2.6,
    block: 1,
};

/**
 * A cap's icon for the menu, drawn at build time: a short S stroke sprayed with that cap at its
 * icon size, deterministic, as `[x, y, level]` cells on an ICON_W × ICON_H grid.
 */
export function capIconCells(id: CapId): [number, number, number][] {
    const cap = CAP_PROFILES[id];
    const [W, H] = [ICON_W, ICON_H];
    let s = 0x9e3779b9;
    const rnd = () => (s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32;
    const cov = new Float32Array(W * H);
    const size = ICON_SIZE[id];
    const pad = Math.ceil(size) + 1;
    for (let x = pad; x <= W - 1 - pad; x += 0.5) {
        const y = (H - 1) / 2 - Math.sin(((x - pad) / (W - 1 - 2 * pad)) * Math.PI * 2) * 1.6;
        stamp(cap, size, rnd, (dx, dy, w) => {
            const cx = Math.round(x) + dx;
            const cy = Math.round(y) + dy;
            if (cx < 0 || cy < 0 || cx >= W || cy >= H) return;
            cov[cy * W + cx]! += cap.pen ? w : w * 0.16 * capFlow(size, cap).cover;
        });
    }
    const out: [number, number, number][] = [];
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const l = levelOf(Math.min(1, cov[y * W + x]!));
            if (l) out.push([x, y, l]);
        }
    return out;
}

/**
 * Cells → an inline SVG of dither dots (2 per cell each way), crisp, coloured by currentColor. Dots
 * are merged into horizontal runs drawn as 1-unit strokes with relative moves, so an icon is a few
 * hundred bytes, not one command per dot. The stroke colour comes from CSS (`.paint-cap svg path`):
 * the runs enclose no area, so fill never shows.
 */
export function cellsToSvg(
    cells: [number, number, number][],
    grid: number,
    cls = '',
    rows = grid,
): string {
    const n = grid * 2;
    const nh = rows * 2;
    const lit = new Uint8Array(n * nh);
    for (const [x, y, l] of cells) {
        const m = LEVEL_MASK[l]!;
        if (m & TL) lit[y * 2 * n + x * 2] = 1;
        if (m & TR) lit[y * 2 * n + x * 2 + 1] = 1;
        if (m & BL) lit[(y * 2 + 1) * n + x * 2] = 1;
        if (m & BR) lit[(y * 2 + 1) * n + x * 2 + 1] = 1;
    }
    // Each run of lit dots is a 1-unit stroke along the middle of its row: a relative move from
    // where the last run ended, then its length.
    let d = 'M0 .5';
    let px = 0;
    let py = 0;
    for (let y = 0; y < nh; y++)
        for (let x = 0; x < n; x++) {
            if (!lit[y * n + x] || (x > 0 && lit[y * n + x - 1])) continue;
            let w = 1;
            while (x + w < n && lit[y * n + x + w]) w++;
            d += `m${x - px} ${y - py}h${w}`;
            px = x + w;
            py = y;
        }
    return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 ${n} ${nh}" aria-hidden="true" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}

/**
 * The paint menu's nib dial (R101), in whole cells on a 15 × 15 grid centred on 0: the ring round
 * it, and the nib as a two-cell-thick bar at `angle`. SVG path data, `M x y h1 v1 h-1 z` per cell.
 */
export const DIAL_R = 7;
export function dialRing(): string {
    let d = '';
    for (let y = -DIAL_R; y <= DIAL_R; y++)
        for (let x = -DIAL_R; x <= DIAL_R; x++) {
            const r = Math.hypot(x, y);
            // Every other cell of the ring: a dotted dial, like the spray cursor.
            if (r > DIAL_R - 0.5 && r <= DIAL_R + 0.5 && (x + y) % 2 === 0)
                d += `M${x - 0.5} ${y - 0.5}h1v1h-1z`;
        }
    return d;
}
export function nibPath(angle: number): string {
    const a = (angle * Math.PI) / 180;
    const [c, s] = [Math.cos(a), -Math.sin(a)];
    const cells = new Set<string>();
    for (let t = -(DIAL_R - 1.5); t <= DIAL_R - 1.5; t += 0.25)
        for (const w of [-0.35, 0.35])
            cells.add(`${Math.round(t * c - w * s)},${Math.round(t * s + w * c)}`);
    let d = '';
    for (const k of cells) {
        const [x, y] = k.split(',').map(Number) as [number, number];
        d += `M${x - 0.5} ${y - 0.5}h1v1h-1z`;
    }
    return d;
}
