import { describe, expect, test } from 'vitest';
import {
    BAYER2,
    BAYER4,
    dissolveCss,
    dissolveKeyframes,
    kept,
    levelMask,
    quads,
} from '../lib/canvas/dissolve';

/** What a mask level shows, worked out the way the layers composite: fine > q, or fine = q and coarse ≥ r. */
function shown(level: number): boolean[] {
    const q = level >> 2;
    const r = level & 3;
    return Array.from({ length: 16 }, (_, i) => {
        const x = i % 4;
        const y = i >> 2;
        const f = BAYER2[(y % 2) * 2 + (x % 2)]!;
        const c = BAYER2[(y >> 1) * 2 + (x >> 1)]!;
        if (level <= 0) return true;
        if (level >= 16) return false;
        return r ? f > q || (f === q && c >= r) : f >= q;
    });
}

describe('canvas dither dissolve (R99)', () => {
    test('the 4 × 4 Bayer matrix: each cell drops out once, the first ones spread apart', () => {
        expect([...BAYER4].sort((a, b) => a - b)).toEqual([...Array(16).keys()]);
        expect(BAYER4).toEqual([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
        const first = [...BAYER4.keys()].filter((i) => BAYER4[i]! < 4);
        for (const a of first)
            for (const b of first)
                if (a !== b)
                    expect(
                        Math.abs((a % 4) - (b % 4)) + Math.abs((a >> 2) - (b >> 2)),
                    ).toBeGreaterThan(1);
    });

    test('the composited layers show exactly the Bayer level, one fewer cell a step', () => {
        for (let k = 0; k <= 16; k++) {
            const s = shown(k);
            expect(s.map((_, i) => kept(i, k))).toEqual(s);
            expect(s.filter(Boolean)).toHaveLength(16 - k);
        }
    });

    test('quadrants: a conic gradient with hard stops, or a plain fill when all or none', () => {
        expect(quads(() => true)).toBe('linear-gradient(#000,#000)');
        expect(quads(() => false)).toBe('linear-gradient(transparent,transparent)');
        // Bayer 0 is the top-left cell: the last quarter of the turn.
        expect(quads((b) => b === 0)).toBe(
            'conic-gradient(transparent 0% 25%,transparent 25% 50%,transparent 50% 75%,#000 75% 100%)',
        );
        expect(levelMask(5, 8)).toContain('mask-composite:add,intersect,add');
        expect(levelMask(4, 8)).toContain('mask-size:16px 16px');
    });

    test('keyframes step through all 17 levels without image loads; in is out reversed', () => {
        const out = dissolveKeyframes('o', 8);
        expect(out.match(/%\{/g)).toHaveLength(17);
        expect(out).not.toContain('url(');
        expect(out.match(/step-end/g)).toHaveLength(17);
        expect(out).toMatch(/^@keyframes o\{0\.00%\{mask-image:linear-gradient\(#000,#000\)/);
        expect(dissolveKeyframes('i', 8, false)).toMatch(
            /^@keyframes i\{0\.00%\{mask-image:linear-gradient\(transparent/,
        );
        const css = dissolveCss();
        expect(css).toContain(
            ':root:active-view-transition-type(canvas)::view-transition-old(root)',
        );
        expect(css).toContain('html[data-reduce-motion].canvas-enter .canvas{animation:none}');
    });
});
