import { describe, expect, test } from 'vitest';
import {
    BUILD_GAIN,
    FULL_TIER,
    SHADES,
    TIERS,
    buildShades,
    tierBuild,
    tierOf,
} from '../lib/paint/build';
import { CHUNK_ROWS, Surface } from '../lib/paint/surface';
import { CAPS, DRIPS, SIZE, capRadius, farOf, type CapId } from '../data/paint';
import { rng } from '../lib/ansi/grid';
import {
    CAP_PROFILES,
    COVER_GAIN,
    capFlow,
    chillAfter,
    normalizeHex,
    pressure,
    sputter,
    stamp,
} from '../lib/paint/spray';
import { History } from '../lib/paint/undo';

/** sRGB hex → OKLab lightness and chroma (the same maths, written out again as a check). */
function lc(hex: string): { l: number; c: number } {
    const n = parseInt(hex.slice(1), 16);
    const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [lin(n >> 16), lin((n >> 8) & 255), lin(n & 255)];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B) };
}

/** Every reported cell: [x, y] → [top mask, top colour, top shade, under mask, under shade]. */
const drawn = (s: Surface, now = 0) => {
    const out = new Map<string, number[]>();
    s.update(now, (c, x, y, m, col, u, _uc, t, ut) =>
        out.set(`${x},${c.index * CHUNK_ROWS + y}`, [m, m ? col : 0, t, u, ut]),
    );
    return out;
};
const kept = () => {
    const s = new Surface(12, 12);
    s.fading = false;
    return s;
};

describe('build-up (R103): a longer hold makes a deeper colour', () => {
    test('three shades per colour; the last is the colour itself', () => {
        expect(TIERS).toBe(SHADES.length);
        for (const hex of [
            '#22c7ff',
            '#ff3d9a',
            '#9dff6a',
            '#2f6bff',
            '#8a3ffc',
            '#ffd23f',
            '#6e3150',
        ]) {
            const sh = buildShades(hex);
            expect(sh).toHaveLength(TIERS);
            expect(sh[FULL_TIER]).toBe(hex);
            for (const x of sh) expect(normalizeHex(x)).toBe(x);
            // Each shade has more chroma and is lighter than the one before: it builds.
            const v = sh.map(lc);
            for (let t = 1; t < TIERS; t++) {
                expect(v[t]!.c).toBeGreaterThan(v[t - 1]!.c);
                expect(v[t]!.l).toBeGreaterThan(v[t - 1]!.l);
            }
            // A visible step, but still the same colour (a light coat isn't another hue).
            expect(v[0]!.c / v[2]!.c).toBeGreaterThan(0.5);
            expect(v[0]!.l / v[2]!.l).toBeGreaterThan(0.8);
        }
    });

    test('white builds from a light grey; ink stays ink', () => {
        const w = buildShades('#ffffff').map(lc);
        expect(w[0]!.l).toBeLessThan(w[1]!.l);
        expect(w[0]!.c).toBeLessThan(0.01);
        const ink = buildShades('#060914').map(lc);
        expect(Math.abs(ink[0]!.l - ink[2]!.l)).toBeLessThan(0.03);
    });

    test('build → shade and back', () => {
        expect([0, 0.39, 0.4, 0.99, 1].map(tierOf)).toEqual([0, 0, 1, 1, 2]);
        for (let t = 0; t < TIERS; t++) expect(tierOf(tierBuild(t))).toBe(t);
    });

    test('a light pass is a light coat; holding on builds it up, then it stops at full', () => {
        const s = kept();
        const red = s.colorIndex('#ff0000');
        s.deposit(3, 3, 1, 0.2, red, 0);
        expect(drawn(s).get('3,3')).toEqual([15, red, 0, 0, 0]);
        let t = 0;
        const seen = [0];
        for (let k = 0; k < 40; k++) {
            s.deposit(3, 3, 0.2, 0.2, red, (t += 1 / 60));
            const d = drawn(s, t).get('3,3');
            if (d && d[2] !== seen.at(-1)) seen.push(d[2]!);
        }
        expect(seen).toEqual([0, 1, 2]);
        expect(s.chunk(3)!.build[3 * 12 + 3]).toBe(1);
        // Past full build it's the same colour: more paint just runs.
        expect(drawn(s, t).size).toBe(0);
        expect(BUILD_GAIN * 0.2 * 40).toBeGreaterThan(1);
    });

    test('a porous wall drinks paint: it builds slower', () => {
        const s = kept();
        const red = s.colorIndex('#ff0000');
        s.texture = {
            cols: 12,
            rows: 12,
            tooth: new Uint8Array(144).fill(255),
            absorb: 0.45,
            speed: 1,
        };
        const smooth = kept();
        // (Few enough coats that the smooth wall isn't at full yet.)
        for (let k = 0; k < 4; k++) {
            s.deposit(3, 3, 0.2, 0.2, red, k / 60);
            smooth.deposit(3, 3, 0.2, 0.2, red, k / 60);
        }
        const b = s.chunk(3)!.build[3 * 12 + 3]!;
        expect(b).toBeGreaterThan(0);
        expect(smooth.chunk(3)!.build[3 * 12 + 3]).toBeLessThan(1);
        expect(b).toBeLessThan(smooth.chunk(3)!.build[3 * 12 + 3]! * 0.7);
    });

    test('a run is thick paint: its stem and bead are at full build', () => {
        const s = kept();
        const red = s.colorIndex('#ff0000');
        s.stem(5, 6, red, 0);
        s.bead(5, 7, 15, true, red, 0);
        const d = drawn(s);
        expect(d.get('5,6')![2]).toBe(FULL_TIER);
        expect(d.get('5,7')![2]).toBe(FULL_TIER);
    });

    test('covered paint keeps its shade under a new colour, and undo brings back the build', () => {
        const s = kept();
        const h = new History();
        const red = s.colorIndex('#ff0000');
        const blue = s.colorIndex('#0000ff');
        for (let k = 0; k < 20; k++) s.deposit(3, 3, 0.2, 0.2, red, k / 60);
        expect(drawn(s).get('3,3')![2]).toBe(2);
        s.step = h.begin();
        s.deposit(3, 3, 0.3, 0.05, blue, 1);
        h.end(s.step);
        s.step = null;
        // ░ of blue, light, over full-build red.
        expect(drawn(s, 1).get('3,3')).toEqual([1, blue, 0, 14, 2]);
        s.swap(h.undo()!);
        expect(drawn(s, 1).get('3,3')).toEqual([15, red, 2, 0, 0]);
    });

    test('kept paint keeps its shades; paint kept before build-up comes back at full', () => {
        const s = kept();
        const red = s.colorIndex('#ff0000');
        const blue = s.colorIndex('#0000ff');
        s.deposit(1, 1, 1, 0.1, red, 0); // light coat
        for (let k = 0; k < 8; k++) s.deposit(2, 1, 0.2, 0.2, red, k / 60); // second coat
        s.stem(3, 1, red, 0); // full
        s.stem(4, 1, red, 0);
        s.deposit(4, 1, 0.3, 0.05, blue, 0); // a light blue coat over full red
        const before = drawn(s);
        const { palette, data } = s.serialize(0);
        const b = kept();
        b.load(palette, data, 0);
        expect(drawn(b)).toEqual(before);
        // Paint kept before R103 has nothing in the high nibbles: it shows at full build.
        const old = data.slice();
        for (let o = 0; o < old.length; o += 9) {
            old[o + 4] = old[o + 4]! & 7;
            old[o + 7] = old[o + 7]! & 7;
        }
        const c = kept();
        c.load(palette, old, 0);
        for (const [k, v] of drawn(c)) {
            expect(v[2], k).toBe(v[0] ? FULL_TIER : 0);
            expect(v[4], k).toBe(v[3] ? FULL_TIER : 0);
        }
    });
});

/**
 * Hold a cap still at the default width, as paint.ts sprays (a cooling can included): seconds to
 * full build at the centre, and to the first cell past the Some threshold (the first run).
 */
function holdTimes(id: CapId, brick: boolean): { full: number; run: number } {
    const cap = CAP_PROFILES[id];
    const r = capRadius(id, SIZE.default);
    const s = new Surface(80, 80);
    s.fading = false;
    if (brick)
        s.texture = {
            cols: 80,
            rows: 80,
            tooth: new Uint8Array(6400).fill(235),
            absorb: 0.35,
            speed: 1,
        };
    const { cover: kc, wet: kw } = capFlow(r, cap);
    const th = DRIPS.find((d) => d.id === 'some')!.threshold;
    const rnd = rng(5);
    const col = s.colorIndex('#ff0000');
    let chill = 0;
    let full = Infinity;
    let run = Infinity;
    for (let t = 0; t < 4; t += 1 / 60) {
        chill = chillAfter(chill, 1 / 60, true);
        const can = cap.pen ? 1 : pressure(chill);
        const sp = cap.pen ? 0 : sputter(can);
        stamp(
            cap,
            r,
            rnd,
            (dx, dy, w) => {
                if (sp && rnd() < sp) {
                    if (rnd() > 0.12) return;
                    w *= 3;
                }
                const flow = cap.flow * can * (1 / 60) * w;
                const cover = cap.pen ? w : flow * kc * COVER_GAIN;
                const wet = s.deposit(40 + dx, 40 + dy, cover, flow * kw, col, t, cap.build);
                if (wet > th) {
                    s.setWet(40 + dx, 40 + dy, th);
                    run = Math.min(run, t);
                }
            },
            farOf(SIZE.default),
            45,
        );
        const c = s.chunk(40);
        if (c && full === Infinity && c.build[(40 - c.index * CHUNK_ROWS) * 80 + 40]! >= 1)
            full = t;
        if (run < Infinity) break;
    }
    return { full, run };
}

describe('build-up feel (R105)', () => {
    test('held still, every cap reaches its full colour well before it runs on Some', () => {
        for (const { id } of CAPS)
            for (const brick of [false, true]) {
                const { full, run } = holdTimes(id, brick);
                expect(full, `${id}${brick ? ' on brick' : ''}`).toBeLessThan(run * 0.7);
            }
    });

    test('the default cap: full colour in about a quarter second (under half on brick)', () => {
        expect(holdTimes('soft', false).full).toBeLessThan(0.3);
        expect(holdTimes('soft', true).full).toBeLessThan(0.5);
    });

    test('each cap builds at its own rate: jet and droplets fast, mist slower, the pen at once', () => {
        const t = (id: CapId) => holdTimes(id, false).full;
        expect(t('block')).toBe(0);
        expect(t('needle')).toBeLessThan(t('soft'));
        expect(t('splatter')).toBeLessThan(t('soft'));
        expect(t('chisel')).toBeLessThan(t('soft'));
        expect(t('fat')).toBeGreaterThan(t('soft'));
    });
});
