import { describe, expect, test } from 'vitest';
import { PIECE_CLASSES, pieceToSvg, renderPiece } from '../lib/ansi/piece';
import {
    BRICK,
    CELL_H,
    CELL_W,
    COURSE,
    DRIP_BULB,
    DRIP_RUNS,
    dripRows,
    renderDripStrip,
    WALL_ALPHA,
    WALL_THEMES,
    wallCells,
    wallPixels,
} from '../lib/ansi/wall';
import { readFileSync } from 'node:fs';
import { dripsToHtml } from '../lib/ansi/html';

describe('pieceToSvg', () => {
    const p = renderPiece('SL', { style: 'bubble' });
    test('one path per class on a unit viewBox, themeable by class', () => {
        const svg = pieceToSvg(p, { attrs: { 'aria-hidden': 'true' } });
        expect(svg).toMatch(
            new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w} ${p.h}"`),
        );
        expect(svg).toContain('shape-rendering="crispEdges"');
        expect(svg).toContain('aria-hidden="true"');
        const classes = [...svg.matchAll(/class="(p-[a-z0-9]+)"/g)].map((m) => m[1]);
        expect(new Set(classes).size).toBe(classes.length);
        expect(classes).toContain('p-ol');
    });
    test('painted in order, the paths reproduce every opaque unit exactly', () => {
        for (const piece of [p, renderPiece('Stephen Lyons', { style: 'wild' })]) {
            const svg = pieceToSvg(piece);
            const got = Array.from({ length: piece.w * piece.h }, () => '');
            for (const [, c, d] of svg.matchAll(/<path class="(p-[a-z0-9]+)" d="([^"]*)"/g)) {
                if (c === 'p-os') continue; // mist dots, not cells
                let x = 0;
                let y = 0;
                for (const [, op, a, b, w, h] of d!.matchAll(
                    /([Mm])(-?[\d.]+) (-?[\d.]+)h([\d.]+)v([\d.]+)h-[\d.]+z/g,
                )) {
                    [x, y] = op === 'M' ? [+a!, +b!] : [x + +a!, y + +b!];
                    for (let yy = y; yy < y + +h!; yy++)
                        for (let xx = x; xx < x + +w!; xx++) got[yy * piece.w + xx] = c!;
                }
            }
            for (let i = 0; i < got.length; i++) {
                const want = PIECE_CLASSES[piece.cells[i]!]!;
                if (['p-os', 'p-d1', 'p-d2', 'p-d3', ''].includes(want)) continue;
                expect(got[i], `unit ${i % piece.w},${Math.floor(i / piece.w)}`).toBe(want);
            }
        }
        expect(pieceToSvg(p, { colors: { 'p-ol': '#fff' } })).not.toContain('class=');
    });
});

describe('wall tile', () => {
    const tile = wallPixels(WALL_THEMES['wildstyle']!);

    test('is seamless: the brick period divides the tile', () => {
        expect(80 % BRICK).toBe(0);
        expect(30 % (COURSE * 2)).toBe(0);
        expect([tile.width, tile.height]).toEqual([80 * CELL_W, 30 * CELL_H]);
        expect(tile.data.length).toBe(tile.width * tile.height * 4);
    });

    test('deterministic, and the seed changes it', () => {
        // Byte-wise (a deep toEqual of the pixel arrays takes seconds).
        const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
        expect(same(wallPixels(WALL_THEMES['wildstyle']!).data, tile.data)).toBe(true);
        expect(same(wallPixels(WALL_THEMES['wildstyle']!, 80, 30, 2).data, tile.data)).toBe(false);
    });

    test('each cell lights its glyph’s dither, in its layer colour at the wall strength', () => {
        const cells = wallCells();
        const dots: Record<string, number> = { '░': 1, '▒': 2, '▓': 3 };
        const lit = (cx: number, cy: number) => {
            let n = 0;
            for (let y = cy * CELL_H; y < (cy + 1) * CELL_H; y++)
                for (let x = cx * CELL_W; x < (cx + 1) * CELL_W; x++)
                    if (tile.data[(y * tile.width + x) * 4 + 3]) n++;
            return n;
        };
        for (const [cy, cx] of [
            [0, 0],
            [2, 9],
            [7, 33],
            [29, 79],
        ] as const) {
            const c = cells[cy]![cx]!;
            expect(lit(cx, cy)).toBe(c.c ? (dots[c.ch]! * CELL_W * CELL_H) / 4 : 0);
        }
        const firstBrick = tile.data.slice(0, 4);
        expect([...firstBrick]).toEqual([0x3c, 0xc4, 0xff, Math.round(WALL_ALPHA.b * 255)]);
    });

    test('WALL_THEMES matches the theme tokens in global.css (b = --ui, m = --ui-3, c = --ui-2)', () => {
        const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
        const tokens = (sel: string) =>
            Object.fromEntries(
                [
                    ...css
                        .slice(css.indexOf(sel))
                        .split('}')[0]!
                        .matchAll(/(--[\w-]+):\s*([^;]+);/g),
                ].map((m) => [m[1]!, m[2]!.trim()]),
            );
        // The spray cans live in :root; the default theme's slots in `:root, [data-theme='wildstyle']`.
        const root = { ...tokens(':root {'), ...tokens(":root,\n[data-theme='wildstyle'] {") };
        const hex = (v: string, theme: Record<string, string>): string => {
            const ref = /^var\((--[\w-]+)\)$/.exec(v);
            return ref ? hex(theme[ref[1]!] ?? root[ref[1]!]!, theme) : v.toLowerCase();
        };
        for (const [name, want] of Object.entries(WALL_THEMES)) {
            const theme =
                name === 'wildstyle' ? root : { ...root, ...tokens(`[data-theme='${name}'] {`) };
            expect(
                {
                    b: hex(theme['--ui']!, theme),
                    m: hex(theme['--ui-3']!, theme),
                    c: hex(theme['--ui-2']!, theme),
                },
                name,
            ).toEqual(want);
        }
    });
});

describe('drips', () => {
    test('a drip is a 1-cell stem over a 3-cell teardrop', () => {
        expect(dripRows(0)).toEqual(['▗█▖', '▟█▙', '▜█▛']);
        expect(dripRows(2)).toEqual([' █ ', ' █ ', '▗█▖', '▟█▙', '▜█▛']);
        for (const r of dripRows(3)) expect([...r]).toHaveLength(3);
    });

    test('strip: drips spaced for their bulbs, inside the strip, deterministic', () => {
        for (const seed of [1, 2, 3, 6, 11]) {
            const s = renderDripStrip(200, seed, { maxStem: 6, minStem: 2 });
            expect(s.drips.length).toBeGreaterThan(5);
            expect(s.rows).toBe(6 + DRIP_BULB.length);
            s.drips.forEach((d, i) => {
                expect(d.x).toBeGreaterThanOrEqual(2);
                expect(d.x).toBeLessThanOrEqual(197);
                expect(d.stem).toBeGreaterThanOrEqual(2);
                expect(d.stem).toBeLessThanOrEqual(6);
                if (i) expect(d.x - s.drips[i - 1]!.x).toBeGreaterThanOrEqual(5);
            });
            expect(renderDripStrip(200, seed, { maxStem: 6, minStem: 2 })).toEqual(s);
        }
    });

    test('runs: neighbours never share a run, and every run spans the strip', () => {
        const s = renderDripStrip(280, 31, { maxStem: 4, minStem: 1, density: 0.08 });
        s.drips.forEach((d, i) => {
            expect(d.run).toBeGreaterThanOrEqual(0);
            expect(d.run).toBeLessThan(DRIP_RUNS);
            if (i) expect(d.run).not.toBe(s.drips[i - 1]!.run);
        });
        for (let k = 0; k < DRIP_RUNS; k++) {
            const xs = s.drips.filter((d) => d.run === k).map((d) => d.x);
            expect(Math.max(...xs) - Math.min(...xs), `run ${k}`).toBeGreaterThan(280 / 3);
        }
    });

    test('html: one layer per run holding its drips, inside one clip, optional bar', () => {
        const s = renderDripStrip(60, 4);
        const html = dripsToHtml(s, true);
        const runs = new Set(s.drips.map((d) => d.run));
        expect(html.match(/class="drip-run"/g)).toHaveLength(runs.size);
        expect(html.match(/class="drip"/g)).toHaveLength(s.drips.length);
        expect(html.match(/class="drips__clip"/g)).toHaveLength(1);
        expect(html).toContain(`<span class="d-bar">${'▄'.repeat(60)}</span>`);
        expect(dripsToHtml(s, false)).not.toContain('d-bar');
        const d0 = s.drips[0]!;
        expect(html).toContain(`--x:${d0.x};--h:${d0.stem + 3}">`);
        // No falling drops: paint runs down the wall, it never detaches or splats.
        expect(html).not.toMatch(/drop/);
    });

    test('the teardrop tapers in from the stem and swells to a rounded bottom', () => {
        // Half-cell pixel widths per half-row: each glyph → [top, bottom] lit halves of its cell.
        const width = (row: string, top: boolean) =>
            [...row].reduce((n, ch) => {
                const t: Record<string, [number, number]> = {
                    ' ': [0, 0],
                    '█': [2, 2],
                    '▗': [0, 1],
                    '▖': [0, 1],
                    '▟': [1, 2],
                    '▙': [1, 2],
                    '▜': [2, 1],
                    '▛': [2, 1],
                    '▝': [1, 0],
                    '▘': [1, 0],
                };
                return n + t[ch]![top ? 0 : 1];
            }, 0);
        const profile = DRIP_BULB.flatMap((r) => [width(r, true), width(r, false)]);
        expect(profile).toEqual([2, 4, 4, 6, 6, 4]);
    });
});
