import { describe, expect, test } from 'vitest';
import { CAPS, capRadius, farOf } from '../data/paint';
import { rng } from '../lib/ansi/grid';
import { Drips } from '../lib/paint/drips';
import {
    CAP_PROFILES,
    COOL,
    capDist,
    capExtent,
    chillAfter,
    pressure,
    sputter,
    stamp,
    type Cap,
} from '../lib/paint/spray';
import { Surface, toothAt, type Texture } from '../lib/paint/surface';

/** The stamp as it was before R94's cache: every cell of the box, a distance each time. */
function stampRef(
    cap: Cap,
    size: number,
    rnd: () => number,
    fn: (dx: number, dy: number, w: number) => void,
    far = 0,
) {
    const mist = cap.pen || cap.square ? 0 : far;
    const R = capExtent(cap, size, mist);
    const reach = cap.reach + 0.4 * mist;
    for (let dy = R; dy >= -R; dy--)
        for (let dx = -R; dx <= R; dx++) {
            const d = capDist(cap, dx, dy, size);
            if (!cap.square && d > reach) continue;
            let w = cap.profile(d, rnd);
            if (mist && rnd() < 0.06 * mist) w += 0.3;
            if (w > 0) fn(dx, dy, w);
        }
}

describe('stamp cache (R94)', () => {
    test('every cap at every width paints exactly what the uncached stamp painted', () => {
        for (const c of CAPS)
            for (let step = 1; step <= 10; step++) {
                const cap = CAP_PROFILES[c.id];
                const r = capRadius(c.id, step);
                const a: number[] = [];
                const b: number[] = [];
                // Twice through the cache (a miss, then a hit).
                for (let k = 0; k < 2; k++) {
                    stamp(cap, r, rng(k + 5), (dx, dy, w) => a.push(dx, dy, w), farOf(step));
                    stampRef(cap, r, rng(k + 5), (dx, dy, w) => b.push(dx, dy, w), farOf(step));
                }
                expect(a, `${c.id} step ${step}`).toEqual(b);
            }
    });
});

describe('can pressure (R94)', () => {
    test('full output for the first seconds, then falling to the minimum', () => {
        expect(pressure(0)).toBe(1);
        expect(pressure(COOL.GRACE)).toBe(1);
        expect(pressure(COOL.GRACE + 2)).toBeCloseTo(1 - 2 * COOL.RATE);
        expect(pressure(100)).toBe(COOL.MIN);
    });

    test('chill builds while spraying and bleeds off while the button is up', () => {
        let c = 0;
        for (let i = 0; i < 60 * 6; i++) c = chillAfter(c, 1 / 60, true);
        expect(c).toBeCloseTo(6, 5);
        expect(pressure(c)).toBeLessThan(0.85);
        const rested = chillAfter(c, 3, false);
        expect(rested).toBeLessThan(c * 0.2);
        expect(pressure(rested)).toBe(1);
    });

    test('a warm can never sputters; a cold one does, more as it cools', () => {
        expect(sputter(1)).toBe(0);
        expect(sputter(0.9)).toBe(0);
        expect(sputter(0.8)).toBeGreaterThan(0);
        expect(sputter(COOL.MIN)).toBeCloseTo(0.3);
        expect(sputter(0.7)).toBeGreaterThan(sputter(0.8));
    });
});

const texture = (
    cols: number,
    rows: number,
    tooth: (x: number, y: number) => number,
    absorb = 0,
    speed = 1,
): Texture => ({
    cols,
    rows,
    absorb,
    speed,
    tooth: Uint8Array.from({ length: cols * rows }, (_, i) =>
        Math.round(tooth(i % cols, Math.floor(i / cols)) * 255),
    ),
});

describe('surface texture (R94)', () => {
    test('toothAt: 1 with no texture or off it', () => {
        const t = texture(4, 4, () => 0.5);
        expect(toothAt(null, 1, 1)).toBe(1);
        expect(toothAt(t, -1, 0)).toBe(1);
        expect(toothAt(t, 4, 0)).toBe(1);
        expect(toothAt(t, 1, 1)).toBeCloseTo(0.5, 2);
    });

    test('a recess takes less of a coat, water none; a porous wall soaks the wet load', () => {
        const s = new Surface(10, 10);
        s.fading = false;
        // Column 0 is a face, 1 a mortar joint, 2 water; absorb 0.4.
        s.texture = texture(10, 10, (x) => [1, 0.6, 0][x] ?? 1, 0.4);
        const c = s.colorIndex('#ffffff');
        const wFace = s.deposit(0, 0, 0.5, 1, c, 0);
        const wMortar = s.deposit(1, 0, 0.5, 1, c, 0);
        const wWater = s.deposit(2, 0, 0.5, 1, c, 0);
        expect(wFace).toBeCloseTo(0.6, 2);
        expect(wMortar).toBeCloseTo(0.6 * 0.6, 2);
        expect(wWater).toBe(0);
        const shown = new Map<number, number>();
        s.update(0, (_c, x, _y, mask) => shown.set(x, mask));
        const dots = (m = 0) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
        expect(dots(shown.get(0))).toBe(2); // ▒: half a coat
        expect(dots(shown.get(1))).toBe(1); // ░: the joint got 0.3
        expect(shown.get(2) ?? 0).toBe(0); // nothing on water
    });

    test('kept paint comes back as it was, not shaped by the texture a second time', () => {
        const a = new Surface(6, 6);
        a.fading = false;
        const c = a.colorIndex('#ff0000');
        a.deposit(1, 1, 0.5, 0, c, 0);
        a.deposit(2, 1, 1, 0, c, 0);
        const { palette, data } = a.serialize(0);
        const b = new Surface(6, 6);
        b.fading = false;
        b.texture = texture(6, 6, () => 0.3);
        b.load(palette, data, 0);
        expect(b.serialize(0).data).toEqual(data);
        expect(b.texture).not.toBeNull();
    });
});

/** How far a fat drip's head has run after `seconds`, on a texture (or the page's smooth wall). */
function headAfter(t: Texture | null, seconds = 0.5): number {
    const s = new Surface(20, 120);
    s.fading = false;
    s.texture = t;
    const d = new Drips(s);
    d.overflow(10, 5, 6, s.colorIndex('#00ff00'));
    for (let i = 0; i < seconds * 60; i++) d.step(1 / 60, i / 60);
    return d.list[0]!.y;
}

describe('drips on a texture (R94)', () => {
    test('a sloped wall runs slower than a vertical one; smooth steel faster', () => {
        const flat = headAfter(null);
        expect(headAfter(texture(20, 120, () => 1))).toBeCloseTo(flat, 5);
        const slope = headAfter(texture(20, 120, () => 1, 0, 0.7));
        const steel = headAfter(texture(20, 120, () => 1, 0, 1.2));
        expect(slope).toBeLessThan(flat);
        expect(steel).toBeGreaterThan(flat);
    });

    test('runs catch crossing recesses (joints every third row)', () => {
        const smooth = headAfter(texture(20, 120, () => 1));
        const joints = headAfter(texture(20, 120, (_x, y) => (y % 3 === 2 ? 0.6 : 1)));
        expect(joints).toBeLessThan(smooth);
    });

    test('a run ends where it meets running water', () => {
        const s = new Surface(20, 120);
        s.fading = false;
        s.texture = texture(20, 120, (_x, y) => (y >= 30 ? 0 : 1));
        const d = new Drips(s);
        const c = s.colorIndex('#00ff00');
        d.overflow(10, 5, 9, c);
        for (let i = 0; i < 60 * 8; i++) d.step(1 / 60, i / 60);
        // Nothing painted at or below the water line.
        let below = 0;
        s.update(8, (_c, x, y, mask) => {
            if (y >= 30 && mask) below++;
        });
        expect(below).toBe(0);
    });
});
