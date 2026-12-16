import { describe, expect, test } from 'vitest';
import { GLYPHS, GLYPH_HEIGHT } from '../lib/ansi/font';
import { renderBubble } from '../lib/ansi/bubble';
import { hash } from '../lib/ansi/grid';
import {
    PIECE_CLASSES,
    pieceChars,
    pieceToSvg,
    pieceToText,
    renderPiece,
    type Piece,
} from '../lib/ansi/piece';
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

const TITLES = [
    'Stephen Lyons',
    'About',
    'Projects',
    'Contact',
    '404',
    'Skill Graph',
    'Work History',
];

describe('ansi font', () => {
    test('every glyph is GLYPH_HEIGHT rows of equal width', () => {
        for (const [ch, g] of Object.entries(GLYPHS)) {
            expect(g.rows.length, ch).toBe(GLYPH_HEIGHT);
            for (const r of g.rows) expect(r.length, ch).toBe(g.w);
        }
    });
    test('covers A–Z and 0–9', () => {
        for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
            expect(GLYPHS[ch], ch).toBeDefined();
    });
});

const cls = (p: Piece, x: number, y: number) => PIECE_CLASSES[p.cells[y * p.w + x]!]!;
const count = (p: Piece, c: string) => [...p.cells].filter((v) => PIECE_CLASSES[v] === c).length;
const isFill = (c: string) => /^p-f\d$/.test(c);

describe('renderPiece: the original looks (classic), kept exactly (R106)', () => {
    test('locked: the wildstyle titles render exactly as reviewed (R106 keeps them as the backup)', () => {
        const want: [string, object, [number, number, number]][] = [
            ['Stephen Lyons', {}, [186, 52, 4236268528]],
            ['About', { seed: 3 }, [105, 60, 2322883015]],
            ['Projects', {}, [136, 56, 851358665]],
            ['Contact', { seed: 7 }, [125, 54, 1154672627]],
            ['404', {}, [78, 48, 3582336427]],
            [
                'Cyber Security Engineer',
                { seed: 4, blades: 0.25, sparkles: 1, dripMax: 6, overspray: 0 },
                [292, 52, 3210969631],
            ],
        ];
        for (const [t, o, [w, h, sum]] of want) {
            const p = renderPiece(t, { style: 'wild', look: 'classic', ...o });
            expect([p.w, p.h, hash(String.fromCharCode(...p.cells))], t).toEqual([w, h, sum]);
        }
    });

    test('is deterministic, and the seed changes it', { timeout: 30000 }, () => {
        for (const style of ['wild', 'bubble'] as const)
            for (const t of TITLES) {
                expect(renderPiece(t, { look: 'classic', style })).toEqual(
                    renderPiece(t, { look: 'classic', style }),
                );
                expect(pieceToText(renderPiece(t, { look: 'classic', style, seed: 1 }))).not.toBe(
                    pieceToText(renderPiece(t, { look: 'classic', style, seed: 2 })),
                );
            }
    });

    test('wildstyle: every fill unit is wrapped: ink touches fill, outline wraps ink, nothing fill touches the wall', () => {
        for (const style of ['wild'] as const)
            for (const t of TITLES) {
                const p = renderPiece(t, {
                    look: 'classic',
                    style,
                    drips: 0,
                    sparkles: 0,
                    overspray: 0,
                });
                for (let y = 0; y < p.h; y++)
                    for (let x = 0; x < p.w; x++) {
                        if (!isFill(cls(p, x, y))) continue;
                        // A fill unit's 4 neighbours are fill, highlights, ink or outline — never
                        // bare wall: the letter is always closed by its ink line.
                        for (const [dx, dy] of [
                            [1, 0],
                            [-1, 0],
                            [0, 1],
                            [0, -1],
                        ]) {
                            const n = cls(p, x + dx!, y + dy!) ?? '';
                            expect(n, `${style} ${t} @${x},${y}`).not.toBe('');
                        }
                    }
            }
    });

    test('wildstyle counters stay dark: the O, A, 4… holes are ink, never fill or outline', () => {
        const p = renderPiece('O', {
            look: 'classic',
            style: 'wild',
            drips: 0,
            sparkles: 0,
            overspray: 0,
            shine: false,
            splits: false,
            cloud: 0,
        });
        const mid = Math.floor(p.h / 2) - 2;
        const row = Array.from({ length: p.w }, (_, x) => cls(p, x, mid));
        // Across the middle of an O: outline, ink, fill, ink (the counter), fill, ink, outline.
        const runs = row
            .filter((c, i) => c && c !== row[i - 1])
            .filter((c) => !c.startsWith('p-x'));
        expect(runs.slice(0, 7).map((c) => (isFill(c) ? 'f' : c))).toEqual([
            'p-ol',
            'p-ik',
            'f',
            'p-ik',
            'f',
            'p-ik',
            'p-ol',
        ]);
    });

    test('has the parts of a piece: outline, ink, 3D, highlights, drips', () => {
        for (const style of ['wild', 'bubble'] as const) {
            const p = renderPiece('Stephen Lyons', { look: 'classic', style, drips: 0.6 });
            // Ink lines are wildstyle's; bubble's outline is white on the wall (no seams, R34).
            for (const c of ['p-ol', ...(style === 'wild' ? ['p-ik'] : []), 'p-x1', 'p-sh', 'p-dr'])
                expect(count(p, c), `${style} ${c}`).toBeGreaterThan(0);
        }
        expect(
            count(
                renderPiece('Projects', { look: 'classic', style: 'wild', splits: false }),
                'p-cu',
            ),
        ).toBeGreaterThan(0);
    });

    test('wildstyle v3: splits, a swoosh, striped 3D and a backdrop cloud', () => {
        const p = renderPiece('Stephen Lyons', { look: 'classic', style: 'wild' });
        const flat = renderPiece('Stephen Lyons', {
            look: 'classic',
            style: 'wild',
            splits: false,
            swoosh: false,
            cloud: 0,
        });
        // Splits: a second tone (the ramp's foot) below a dark break, on most letters.
        expect(count(p, 'p-f8')).toBeGreaterThan(count(flat, 'p-f8'));
        expect(count(p, 'p-ik')).toBeGreaterThan(count(flat, 'p-ik'));
        // The cloud sits behind: never between a letter's fill and its outline, and it surrounds
        // the piece (some on every side).
        expect(count(p, 'p-bg')).toBeGreaterThan(200);
        const rows = Array.from({ length: p.h }, (_, y) =>
            Array.from({ length: p.w }, (_, x) => cls(p, x, y)),
        );
        const q = Math.floor(p.h / 4);
        expect(rows.slice(0, q).some((r) => r.includes('p-bg'))).toBe(true);
        expect(rows.slice(-q).some((r) => r.includes('p-bg'))).toBe(true);
        for (let y = 0; y < p.h; y++)
            for (let x = 0; x < p.w; x++)
                if (isFill(cls(p, x, y)))
                    for (const [dx, dy] of [
                        [1, 0],
                        [-1, 0],
                        [0, 1],
                        [0, -1],
                    ])
                        expect(cls(p, x + dx!, y + dy!)).not.toBe('p-bg');
        // Striped 3D: both steps alternate in depth.
        expect(count(p, 'p-x1')).toBeGreaterThan(0);
        expect(count(p, 'p-x2')).toBeGreaterThan(0);
        // The swoosh reaches out left of the first letter.
        expect(p.w).toBeGreaterThan(flat.w);
    });

    test('wildstyle: the first letter of a word is in front, each letter over the next (R35)', () => {
        const p = renderPiece('HH', {
            look: 'classic',
            style: 'wild',
            gap: -3,
            lean: 0,
            bounce: 0,
            blades: 0,
            arrow: false,
            swoosh: false,
            splits: false,
            shine: false,
            cloud: 0,
            drips: 0,
            sparkles: 0,
            overspray: 0,
        });
        const rows = Array.from({ length: p.h }, (_, y) => {
            const row = Array.from({ length: p.w }, (_, x) => cls(p, x, y));
            return row
                .filter((c, i) => c !== row[i - 1])
                .filter((c) => !c.startsWith('p-x'))
                .map((c) => (isFill(c) ? 'f' : c))
                .join(' ');
        });
        // Left H's fill, its ink and outline, then the right H's fill: the left one is on top.
        expect(rows.some((r) => r.includes('f p-ik p-ol f'))).toBe(true);
        expect(rows.some((r) => r.includes('f p-ol p-ik f'))).toBe(false);
    });

    test('wildstyle breaks never cut a bowl or leg (R37): letters with a low counter keep the colour split only', () => {
        const o = {
            style: 'wild',
            blades: 0,
            arrow: false,
            swoosh: false,
            shine: false,
            cloud: 0,
            drips: 0,
            sparkles: 0,
            overspray: 0,
        } as const;
        const ink = (t: string, splits: boolean) =>
            count(renderPiece(t, { look: 'classic', ...o, splits }), 'p-ik');
        // B, D, O (a low counter) and A, R (their legs): no dark line through them.
        for (const t of ['B', 'R', 'A', 'D', 'O']) expect(ink(t, true), t).toBe(ink(t, false));
        // E, S, T: a break line.
        for (const t of ['E', 'S', 'T']) expect(ink(t, true), t).toBeGreaterThan(ink(t, false));
    });

    test('drips are thin (1u) runs that hang below a fill and fade at the tip', () => {
        const p = renderPiece('About', { look: 'classic', style: 'wild', drips: 1, dripMax: 8 });
        for (let y = 0; y < p.h; y++)
            for (let x = 0; x < p.w; x++) {
                const c = cls(p, x, y);
                if (c !== 'p-d2') continue;
                // Walk up the drip to a fill; never two drips side by side.
                let yy = y;
                while (/^p-d[r12]$/.test(cls(p, x, yy - 1)!)) yy--;
                expect(isFill(cls(p, x, yy - 1)!), `drip @${x},${y}`).toBe(true);
                expect(cls(p, x - 1, y)).not.toMatch(/^p-d/);
                expect(cls(p, x + 1, y)).not.toMatch(/^p-d/);
            }
    });

    test('height is a whole number of text rows, and page titles fit a phone', () => {
        for (const t of TITLES) {
            const p = renderPiece(t, { look: 'classic' });
            expect(p.h % 2).toBe(0);
            expect(pieceToText(p).split('\n').length).toBe(p.h / 2);
        }
        // ≤ 140u keeps one-word page titles at ≥ 2.2px per unit (≈36px-tall letters) at 320px.
        for (const style of ['wild', 'bubble'] as const)
            for (const t of ['About', 'Projects', 'Contact', '404'])
                expect(
                    renderPiece(t, { look: 'classic', style }).w,
                    `${style} ${t}`,
                ).toBeLessThanOrEqual(140);
    });

    test('titles are all caps (R36): lowercase glyphs only for leet words that ask', () => {
        expect(pieceChars('Cyber Security Engineer')).toEqual([...'CYBER SECURITY ENGINEER']);
        expect(pieceChars('r00t', true)).toEqual(['r', '0', '0', 'T']);
        expect(pieceChars('Cyber', true)).toEqual(['C', 'Y', 'B', 'E', 'r']);
    });

    test('text view uses only half and full blocks', () => {
        expect(pieceToText(renderPiece('SL', { look: 'classic', style: 'bubble' }))).toMatch(
            /^[ ▀▄█\n]*$/,
        );
    });
});

describe('bubble pieces (the original title look, R28)', () => {
    const at = (p: Piece, y: number) => Array.from({ length: p.w }, (_, x) => cls(p, x, y));
    const runs = (row: string[]) =>
        row.filter((c, i) => c !== row[i - 1]).map((c) => (isFill(c) ? 'f' : c));

    test('locked: the titles render exactly as reviewed (a change here is a visible change)', () => {
        // R28 matched the R6/R7 generator unit for unit (overlap 0, no seams); R33 outlines the Y's
        // stem and draws a capital I; R34 drops the dark overlap seams.
        const want: Record<string, [number, number, number]> = {
            'Stephen Lyons': [175, 34, 1267248091],
            About: [74, 36, 3598178463],
            Projects: [115, 34, 981169389],
            Contact: [100, 36, 4232679747],
            '404': [46, 36, 1436139175],
        };
        for (const [t, [w, h, sum]] of Object.entries(want)) {
            const p = renderPiece(t, { look: 'classic', style: 'bubble' });
            expect([p.w, p.h, hash(String.fromCharCode(...p.cells))], t).toEqual([w, h, sum]);
        }
    });

    test('each letter lies over the next: its outline, a dark seam, then the letter behind', () => {
        const p = renderBubble('HH', { drips: 0, overspray: 0, seams: 'all' });
        // A row through the crossbar: front H's fill → its outline → seam → back H's fill.
        const rows = Array.from({ length: p.h }, (_, y) => runs(at(p, y)).join(' '));
        expect(rows.some((r) => r.includes('f p-ol p-ik f'))).toBe(true);
        expect(rows.some((r) => r.includes('f p-ik p-ol f'))).toBe(false);
    });

    test('no dark seams by default (R34): the overlap reads by the front letter outline alone', () => {
        for (const t of ['Stephen Lyons', 'Cyber Security Engineer'])
            expect(count(renderBubble(t), 'p-ik'), t).toBe(0);
        const p = renderBubble('HH', { drips: 0, overspray: 0 });
        const rows = Array.from({ length: p.h }, (_, y) => runs(at(p, y)).join(' '));
        // Front H's fill, its outline, then straight onto the back H's fill.
        expect(rows.some((r) => r.includes('f p-ol f'))).toBe(true);
    });

    test('words never overlap across a space; counters are bare wall, not outline', () => {
        expect(count(renderBubble('H H', { drips: 0, overspray: 0 }), 'p-ik')).toBe(0);
        const o = renderBubble('O', { drips: 0, overspray: 0 });
        const mid = runs(at(o, Math.floor(o.h / 2) - 2)).filter((c) => !c.startsWith('p-x'));
        expect(mid.slice(0, 5)).toEqual(['p-ol', 'f', '', 'f', 'p-ol']);
    });

    test('legible at a glance (R33): the Y stem is outlined, the I is a capital, the rest as live', () => {
        const o = { drips: 0, overspray: 0 } as const;
        const lowerRow = (ch: string) => {
            const p = renderBubble(ch, o);
            return runs(at(p, p.h - 8))
                .filter((c) => c && !c.startsWith('p-x'))
                .slice(0, 3);
        };
        // Y: outline, stem, outline (it melted into its neighbours without). T keeps the original
        // dark sides under its bar (white blocks there read badly, user review).
        expect(lowerRow('Y')).toEqual(['p-ol', 'f', 'p-ol']);
        expect(lowerRow('T')).not.toEqual(['p-ol', 'f', 'p-ol']);
        // The I is a full-width capital: its top and bottom bars are wider than its stem.
        const i = renderBubble('I', o);
        const paint = (c: string) => isFill(c) || c === 'p-sh';
        const widths = Array.from({ length: i.h }, (_, y) => at(i, y).filter(paint).length).filter(
            (n) => n > 0,
        );
        expect(Math.max(...widths)).toBeGreaterThanOrEqual(3 * Math.min(...widths));
    });

    test('drawn on the original 0.6em × 0.5em cells: units stretch to the drawn ratio', () => {
        const p = renderPiece('SL', { look: 'classic', style: 'bubble' });
        expect(p.aspect).toBe(1.2);
        const svg = pieceToSvg(p, { attrs: { style: '--w:9' } });
        expect(svg).toContain('data-piece="bubble"');
        expect(svg).toContain('preserveAspectRatio="none"');
        expect(svg).toContain(`style="--w:9;aspect-ratio:${+(p.w * 1.2).toFixed(2)}/${p.h}"`);
    });

    test('headings keep the original 0; leet wall words can slash it', () => {
        const plain = pieceToText(renderBubble('0', { drips: 0, overspray: 0 }));
        const slashed = pieceToText(
            renderBubble('0', { drips: 0, overspray: 0, slashedZero: true }),
        );
        expect(plain).not.toBe(slashed);
    });

    test('leet words keep their lowercase r (R40); everything else is all caps', () => {
        const o = { drips: 0, overspray: 0 };
        const draw = (t: string, leet?: boolean) =>
            pieceToText(
                renderPiece(t, { look: 'classic', style: 'bubble', ...o, ...(leet && { leet }) }),
            );
        // Same text, so the same random draws: only the r's glyph differs.
        expect(draw('r00t', true)).not.toBe(draw('r00t'));
        expect(draw('r00t', true)).toBe(pieceToText(renderBubble('r00t', { ...o, leet: true })));
        expect(draw('SUD0', true)).toBe(draw('SUD0'));
    });
});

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
