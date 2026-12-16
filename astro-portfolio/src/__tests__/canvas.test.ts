import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    CANVAS_DEFAULTS,
    SLOT,
    SLOT_TOKENS,
    SURFACES,
    WEARS,
    readCanvasSettings,
} from '../data/canvas';
import {
    BRICK_H,
    BRICK_W,
    PANEL_H,
    PANEL_W,
    hash3,
    makeSurface,
    mixHex,
    noise,
    surfaceDots,
    surfacePalette,
} from '../lib/canvas/surfaces';
import { BR, LEVEL_MASK, TL, TR } from '../lib/paint/spray';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
const canvasCss = readFileSync(new URL('../styles/canvas.css', import.meta.url), 'utf8');
const SIZES: [number, number][] = [
    [320, 170], // desktop
    [227, 118], // laptop
    [65, 130], // phone
    [12, 8], // a thumbnail
];

describe('canvas data', () => {
    test('surfaces have unique ids, labels and sane physics', () => {
        expect(new Set(SURFACES.map((s) => s.id)).size).toBe(SURFACES.length);
        for (const s of SURFACES) {
            expect(s.label.length).toBeGreaterThan(2);
            expect(s.desc.length).toBeGreaterThan(20);
            expect(s.absorb).toBeGreaterThanOrEqual(0);
            expect(s.absorb).toBeLessThan(1);
            expect(s.slip).toBeGreaterThan(0.5);
            expect(s.slope).toBeGreaterThan(0);
            expect(s.slope).toBeLessThanOrEqual(1);
        }
        // Porous masonry soaks paint; steel doesn't.
        const by = Object.fromEntries(SURFACES.map((s) => [s.id, s]));
        expect(by.brick!.absorb).toBeGreaterThan(by.boxcar!.absorb);
        expect(by.concrete!.absorb).toBeGreaterThan(by.subway!.absorb);
        expect(by.channel!.slope).toBeLessThan(1);
    });

    test('every colour slot is a token global.css (or, for the sunset, canvas.css) defines', () => {
        expect(SLOT_TOKENS).toHaveLength(Object.keys(SLOT).length);
        for (const { token, mix } of SLOT_TOKENS) {
            expect(token.startsWith('--sun-') ? canvasCss : css).toMatch(new RegExp(`${token}:`));
            expect(mix).toBeGreaterThan(0);
            expect(mix).toBeLessThanOrEqual(1);
        }
    });

    test('readCanvasSettings keeps valid values and drops the rest', () => {
        expect(readCanvasSettings(null)).toEqual(CANVAS_DEFAULTS);
        expect(readCanvasSettings('{oops')).toEqual(CANVAS_DEFAULTS);
        expect(
            readCanvasSettings(
                JSON.stringify({
                    surface: 'gate',
                    wear: 'wrecked',
                    seeds: { gate: 42, brick: -1, nope: 3, subway: 1.5 },
                    keep: false,
                }),
            ),
        ).toEqual({ surface: 'gate', wear: 'wrecked', seeds: { gate: 42 }, keep: false });
        expect(CANVAS_DEFAULTS.keep).toBe(true);
        expect(readCanvasSettings('{"keep":"yes"}').keep).toBe(true);
        expect(readCanvasSettings('{"surface":"moon","wear":9}')).toEqual(CANVAS_DEFAULTS);
    });
});

describe('noise', () => {
    test('hash3 is deterministic and in [0, 1)', () => {
        for (let i = 0; i < 200; i++) {
            const v = hash3(i, i * 7, 3);
            expect(v).toBe(hash3(i, i * 7, 3));
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        }
        expect(hash3(1, 2, 3)).not.toBe(hash3(1, 2, 4));
    });

    test('value noise is smooth: neighbours differ by a little', () => {
        for (let x = 0; x < 100; x++)
            expect(Math.abs(noise(x, 5, 9, 1) - noise(x + 1, 5, 9, 1))).toBeLessThan(0.25);
    });
});

describe('surfaces', () => {
    for (const s of SURFACES)
        for (const [cols, rows] of SIZES)
            test(`${s.id} at ${cols} × ${rows}: every cell valid, deterministic`, () => {
                for (const w of WEARS) {
                    const m = makeSurface(s.id, cols, rows, 99, w.level);
                    expect(m.level).toHaveLength(cols * rows);
                    const n = SLOT_TOKENS.length;
                    expect(m.level.every((v) => v <= 4)).toBe(true);
                    expect(m.dot.every((v) => v < n) && m.base.every((v) => v < n)).toBe(true);
                    const again = makeSurface(s.id, cols, rows, 99, w.level);
                    expect(again.level).toEqual(m.level);
                    expect(again.dot).toEqual(m.dot);
                    expect(again.tooth).toEqual(m.tooth);
                }
            });

    test('a different variant seed gives a different surface', () => {
        for (const s of SURFACES) {
            const a = makeSurface(s.id, 120, 90, 1, 1);
            const b = makeSurface(s.id, 120, 90, 2, 1);
            expect(a.level).not.toEqual(b.level);
        }
    });

    test('wear changes the surface, and on masonry it lowers the tooth', () => {
        for (const s of SURFACES) {
            const fresh = makeSurface(s.id, 200, 120, 5, 0);
            const wrecked = makeSurface(s.id, 200, 120, 5, 2);
            let changed = 0;
            for (let i = 0; i < fresh.level.length; i++)
                if (fresh.level[i] !== wrecked.level[i] || fresh.dot[i] !== wrecked.dot[i])
                    changed++;
            expect(changed / fresh.level.length, s.id).toBeGreaterThan(0.01);
        }
        const meanTooth = (id: 'brick' | 'concrete' | 'channel', wear: number) =>
            makeSurface(id, 200, 120, 5, wear).tooth.reduce((a, b) => a + b, 0);
        for (const id of ['concrete', 'channel'] as const)
            expect(meanTooth(id, 2), id).toBeLessThan(meanTooth(id, 0));
    });

    test('brick: mortar rows and joints on the running-bond grid take less paint', () => {
        const m = makeSurface('brick', 64, 30, 3, 0);
        for (let y = 0; y < m.rows; y++)
            for (let x = 0; x < m.cols; x++) {
                const off = Math.floor(y / BRICK_H) % 2 ? BRICK_W / 2 : 0;
                const mortar = y % BRICK_H === BRICK_H - 1 || (x + off) % BRICK_W === BRICK_W - 1;
                const t = m.tooth[y * m.cols + x]!;
                if (mortar) expect(t).toBeLessThan(170);
                else expect(t).toBeGreaterThan(190);
            }
    });

    test('brick and concrete keep their features when the board grows (anchored top left)', () => {
        for (const id of ['brick', 'concrete'] as const) {
            const small = makeSurface(id, 100, 60, 8, 1);
            const big = makeSurface(id, 180, 110, 8, 1);
            let same = true;
            for (let y = 0; y < 60; y++)
                for (let x = 0; x < 100; x++)
                    same &&= big.level[y * 180 + x] === small.level[y * 100 + x];
            expect(same, id).toBe(true);
        }
    });

    test('concrete: lift lines and control joints sit on the grid and take less paint', () => {
        const m = makeSurface('concrete', PANEL_W * 2 + 1, PANEL_H * 2 + 1, 4, 0);
        const t = (x: number, y: number) => m.tooth[y * m.cols + x]!;
        for (const x of [5, 40, PANEL_W + 7]) expect(t(x, PANEL_H)).toBeLessThan(170);
        for (const y of [10, PANEL_H + 9]) expect(t(PANEL_W, y)).toBeLessThan(130);
        // Form-tie holes on their grid: next to no paint gets in.
        expect(t(6, 6)).toBeLessThan(60);
    });

    test('vehicles read as vehicles: wheels on the rail, stencils and signs', () => {
        for (const id of ['boxcar', 'subway'] as const) {
            const m = makeSurface(id, 320, 170, 3, 1);
            let rail = -1;
            for (let y = 0; y < m.rows && rail < 0; y++)
                if ([...Array(m.cols).keys()].every((x) => m.dot[y * m.cols + x] === SLOT.glint))
                    rail = y;
            // Right above the rail, the wheels' treads (not sky) in a few places.
            const above = [...Array(m.cols).keys()].filter(
                (x) => m.level[(rail - 1) * m.cols + x]! > 0,
            );
            expect(above.length, id).toBeGreaterThan(4);
            // The stencils: white reporting marks on the boxcar, the lit route bullet on the subway.
            const want = id === 'boxcar' ? SLOT.glint : SLOT.water;
            const solid = [...m.level.keys()].filter((i) => m.level[i] === 4 && m.dot[i] === want);
            expect(solid.length, id).toBeGreaterThan(20);
        }
    });

    test('storm channel: the water takes no paint', () => {
        const m = makeSurface('channel', 120, 100, 1, 0);
        const water = [...m.dot.keys()].filter((i) => m.dot[i] === SLOT.water);
        expect(water.length).toBeGreaterThan(100);
        for (const i of water) expect(m.tooth[i]).toBe(0);
    });

    test('vehicles fit the board: the track is on screen at every size', () => {
        for (const id of ['boxcar', 'subway'] as const)
            for (const [cols, rows] of SIZES.slice(0, 3)) {
                const m = makeSurface(id, cols, rows, 1, 0);
                let rail = false;
                for (let y = 0; y < rows && !rail; y++)
                    rail = [...Array(cols).keys()].every((x) => m.dot[y * cols + x] === SLOT.glint);
                expect(rail, `${id} ${cols}×${rows}`).toBe(true);
            }
    });
});

describe('synthwave sunset (R97)', () => {
    const sunSlots = new Set<number>([SLOT.sunHi, SLOT.sunMid, SLOT.sunLo, SLOT.haze]);
    const sunCells = (m: ReturnType<typeof makeSurface>) =>
        [...m.dot.keys()].filter((i) => m.level[i]! > 0 && sunSlots.has(m.dot[i]!)).length;

    test('drawn only when the theme asks for it, and only over the trains', () => {
        for (const [cols, rows] of SIZES.slice(0, 3)) {
            for (const id of ['boxcar', 'subway'] as const) {
                expect(sunCells(makeSurface(id, cols, rows, 1, 1)), id).toBe(0);
                expect(
                    sunCells(makeSurface(id, cols, rows, 1, 1, { sun: true })),
                    id,
                ).toBeGreaterThan(40);
            }
            for (const id of ['brick', 'concrete', 'channel', 'gate'] as const)
                expect(sunCells(makeSurface(id, cols, rows, 1, 1, { sun: true })), id).toBe(0);
        }
    });

    test('the sun stays in the top fifth or so, and small', () => {
        for (const [cols, rows] of SIZES.slice(0, 3)) {
            const m = makeSurface('subway', cols, rows, 4, 0, { sun: true });
            let lowest = 0;
            let left = cols;
            let right = 0;
            for (let y = 0; y < rows; y++)
                for (let x = 0; x < cols; x++) {
                    const d = m.dot[y * cols + x]!;
                    if (!m.level[y * cols + x] || (d !== SLOT.sunHi && d !== SLOT.sunMid)) continue;
                    lowest = Math.max(lowest, y);
                    left = Math.min(left, x);
                    right = Math.max(right, x);
                }
            expect(lowest / rows, `${cols}×${rows}`).toBeLessThan(0.24);
            expect((right - left + 1) / cols, `${cols}×${rows}`).toBeLessThan(0.32);
        }
    });

    test('sun slots read their own tokens, never the accent', () => {
        for (const k of ['sunHi', 'sunMid', 'sunLo', 'haze'] as const)
            expect(SLOT_TOKENS[SLOT[k]]!.token).toMatch(/^--sun-/);
    });
});

describe('colour', () => {
    test('mixHex blends per channel', () => {
        expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
        expect(mixHex('#070b12', '#3cc4ff', 0)).toBe('#070b12');
        expect(mixHex('#070b12', '#3cc4ff', 1)).toBe('#3cc4ff');
    });

    test('surfacePalette mixes each slot token into the wall colour', () => {
        const theme: Record<string, string> = { '--bg-primary': '#000000', '--ui': '#ffffff' };
        const pal = surfacePalette((t) => theme[t] ?? null);
        expect(pal).toHaveLength(SLOT_TOKENS.length);
        expect(pal[SLOT.bg]).toBe('#000000');
        expect(pal[SLOT.face]).toBe(mixHex('#000000', '#ffffff', SLOT_TOKENS[SLOT.face]!.mix));
        // An unset token falls back to the wall.
        expect(pal[SLOT.rust]).toBe('#000000');
    });

    test('surfaceDots draws each cell as its 2 × 2 dither', () => {
        const m = makeSurface('brick', 4, 3, 1, 0);
        const colors = SLOT_TOKENS.map((_, i) => i + 1);
        const px = surfaceDots(m, colors);
        expect(px).toHaveLength(4 * 3 * 4);
        for (let y = 0; y < 3; y++)
            for (let x = 0; x < 4; x++) {
                const i = y * 4 + x;
                const mask = LEVEL_MASK[m.level[i]!]!;
                const o = y * 2 * 8 + x * 2;
                expect(px[o]).toBe(mask & TL ? m.dot[i]! + 1 : m.base[i]! + 1);
                expect(px[o + 1]).toBe(mask & TR ? m.dot[i]! + 1 : m.base[i]! + 1);
                expect(px[o + 9]).toBe(mask & BR ? m.dot[i]! + 1 : m.base[i]! + 1);
            }
    });
});
