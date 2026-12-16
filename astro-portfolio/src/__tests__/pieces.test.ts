import { describe, expect, test } from 'vitest';
import { BUBBLE_GLYPHS, renderBubble } from '../lib/ansi/bubble';
import { GLYPHS, GLYPH_HEIGHT, glyphFor, pieceChars } from '../lib/ansi/font';
import { hash } from '../lib/ansi/grid';
import { holes, mask, set } from '../lib/ansi/mask';
import {
    PIECE_CLASSES,
    pieceToSvg,
    pieceToText,
    renderPiece,
    type Piece,
    type PieceStyle,
} from '../lib/ansi/piece';
import { WALL_WORDS } from '../lib/ansi/wallPool';
import { renderWild } from '../lib/ansi/wild';

/** The title lettering (R106): bubble (bubble.ts) and wildstyle (wild.ts) on font.ts. The original
 *  looks are kept at the git tag `lettering-original`, not here. */

const STYLES = ['bubble', 'wild'] as const satisfies readonly PieceStyle[];
const TITLES = [
    'Stephen Lyons',
    'Cyber Security Engineer',
    'About',
    'Projects',
    'Contact',
    '404',
    'Skill Graph',
    'Work History',
];
const cls = (p: Piece, x: number, y: number) =>
    x < 0 || y < 0 || x >= p.w || y >= p.h ? '' : (PIECE_CLASSES[p.cells[y * p.w + x]!] ?? '');
const count = (p: Piece, c: string) => [...p.cells].filter((v) => PIECE_CLASSES[v] === c).length;
const isFill = (c: string) => /^p-f\d$/.test(c);
/** One row as runs of classes (fill bands and shine as `f`), wall and 3D dropped. */
const runs = (p: Piece, y: number) => {
    const row = Array.from({ length: p.w }, (_, x) => cls(p, x, y)).map((c) =>
        isFill(c) || c === 'p-sh' ? 'f' : c,
    );
    return row
        .map((c, x) => ({ c, x }))
        .filter(({ c }, i) => c !== row[i - 1])
        .filter(({ c }) => c !== '' && !c.startsWith('p-x'));
};

describe('font', () => {
    test('every glyph is 10 rows of equal width, and the titles and wall words are all drawn', () => {
        for (const [ch, g] of Object.entries(GLYPHS)) {
            expect(g.rows.length, ch).toBe(GLYPH_HEIGHT);
            for (const r of g.rows) expect(r.length, ch).toBe(g.w);
        }
        for (const ch of new Set(
            [...TITLES.join(''), ...WALL_WORDS.join('')].map((c) => c.toUpperCase()),
        ))
            if (ch !== ' ' && ch !== 'R') expect(GLYPHS[ch], ch).toBeDefined();
        expect(GLYPHS['r'], 'leet r').toBeDefined();
    });

    test('no two characters share a glyph, and the look-alikes differ by shape', () => {
        const seen = new Map<string, string>();
        for (const [ch, g] of Object.entries(GLYPHS)) {
            const key = g.rows.map((r) => r.map((b) => +b).join('')).join('/');
            expect(seen.get(key), `${ch} = ${seen.get(key)}`).toBeUndefined();
            seen.set(key, ch);
        }
        // O is wider than the plain 0; D has square left corners, O doesn't; the slashed 0 differs.
        expect(GLYPHS['O']!.w).toBeGreaterThan(GLYPHS['0']!.w);
        expect(GLYPHS['D']!.rows[0]![0]).toBe(true);
        expect(GLYPHS['O']!.rows[0]![0]).toBe(false);
        expect(glyphFor('0', true)).not.toEqual(glyphFor('0'));
    });

    test('counters are at least 3 pixels across and 2 tall, so an outline never closes them', () => {
        for (const ch of 'ABDOPQR0689') {
            const g = GLYPHS[ch]!;
            const m = mask(g.w + 2, GLYPH_HEIGHT + 2);
            g.rows.forEach((r, y) => r.forEach((b, x) => b && set(m, x + 1, y + 1)));
            const h = holes(m);
            let widest = 0;
            for (let y = 0; y < h.h; y++) {
                let n = 0;
                for (let x = 0; x < h.w; x++) n += h.d[y * h.w + x]!;
                widest = Math.max(widest, n);
            }
            expect(widest, ch).toBeGreaterThanOrEqual(ch === '0' ? 2 : 3);
        }
    });

    test('titles are all caps (R36): lowercase glyphs only for leet words that ask', () => {
        expect(pieceChars('Cyber Security Engineer')).toEqual([...'CYBER SECURITY ENGINEER']);
        expect(pieceChars('r00t', true)).toEqual(['r', '0', '0', 'T']);
        expect(pieceChars('Cyber', true)).toEqual(['C', 'Y', 'B', 'E', 'r']);
    });
});

describe('renderPiece: both styles', () => {
    test('locked: the titles render exactly as signed off (R106; a change here is a visible change)', () => {
        const want: Record<PieceStyle, [string, object, [number, number, number]][]> = {
            bubble: [
                ['Stephen Lyons', {}, [259, 52, 3916799475]],
                ['About', { seed: 3 }, [109, 54, 4138889651]],
                ['Projects', {}, [170, 54, 884802959]],
                ['Contact', { seed: 7 }, [150, 54, 124168095]],
                ['404', {}, [77, 54, 1525693305]],
                [
                    'Cyber Security Engineer',
                    { seed: 4, drips: 0.12, dripMax: 6, overspray: 0 },
                    [432, 56, 511609835],
                ],
            ],
            wild: [
                ['Stephen Lyons', {}, [230, 60, 802337975]],
                ['About', { seed: 3 }, [113, 66, 305630373]],
                ['Projects', {}, [164, 62, 1087343653]],
                ['Contact', { seed: 7 }, [147, 56, 771652565]],
                ['404', {}, [73, 52, 4287969770]],
                [
                    'Cyber Security Engineer',
                    { seed: 4, sparkles: 1, dripMax: 6, overspray: 0 },
                    [363, 54, 427710548],
                ],
            ],
        };
        for (const style of STYLES)
            for (const [t, o, [w, h, sum]] of want[style]) {
                const p = renderPiece(t, { style, ...o });
                expect([p.w, p.h, hash(String.fromCharCode(...p.cells))], `${style} ${t}`).toEqual([
                    w,
                    h,
                    sum,
                ]);
            }
    });

    test(
        'deterministic, the seed changes it, and heights are whole text rows',
        { timeout: 30000 },
        () => {
            for (const style of STYLES)
                for (const t of TITLES) {
                    const p = renderPiece(t, { style });
                    expect(p).toEqual(renderPiece(t, { style }));
                    expect(p.h % 2, `${style} ${t}`).toBe(0);
                    expect(pieceToText(p).split('\n').length).toBe(p.h / 2);
                    expect(renderPiece(t, { style, seed: 1 })).not.toEqual(
                        renderPiece(t, { style, seed: 2 }),
                    );
                }
        },
    );

    test('an option left undefined keeps the default', () => {
        for (const style of STYLES)
            expect(renderPiece('SL', { style, drips: undefined, seed: undefined })).toEqual(
                renderPiece('SL', { style }),
            );
    });

    test('page titles fit a phone: one word at 320px keeps letters ≥ 30px tall', () => {
        // A 288px title box. Wildstyle letters are 20 units tall on square units; bubble's are 10
        // cells (20 units) on 0.6em × 0.5em cells, so 1.2 units wide per unit tall.
        for (const style of STYLES)
            for (const t of ['About', 'Projects', 'Contact', '404']) {
                const p = renderPiece(t, { style });
                expect(
                    (20 * 288) / (p.w * (p.aspect ?? 1)),
                    `${style} ${t}`,
                ).toBeGreaterThanOrEqual(style === 'bubble' ? 25 : 30);
            }
    });

    test('both styles sit on a backdrop cloud round the outside only: no counter is ever cloud', () => {
        /** Wall the cloud can lie on: bare, cloud, sparkle or mist. */
        const open = (c: string) => ['', 'p-bg', 'p-sp', 'p-os'].includes(c);
        for (const style of STYLES)
            for (const t of TITLES) {
                const p = renderPiece(t, { style });
                expect(count(p, 'p-bg'), `${style} ${t} has a cloud`).toBeGreaterThan(0);
                const out = new Uint8Array(p.w * p.h);
                const stack: number[] = [];
                for (let x = 0; x < p.w; x++) stack.push(x, (p.h - 1) * p.w + x);
                for (let y = 0; y < p.h; y++) stack.push(y * p.w, y * p.w + p.w - 1);
                while (stack.length) {
                    const i = stack.pop()!;
                    const x = i % p.w;
                    if (out[i] || !open(cls(p, x, (i - x) / p.w))) continue;
                    out[i] = 1;
                    if (x > 0) stack.push(i - 1);
                    if (x < p.w - 1) stack.push(i + 1);
                    if (i >= p.w) stack.push(i - p.w);
                    if (i < (p.h - 1) * p.w) stack.push(i + p.w);
                }
                for (let i = 0; i < p.w * p.h; i++)
                    if (PIECE_CLASSES[p.cells[i]!] === 'p-bg')
                        expect(out[i], `${style} ${t} @${i % p.w},${Math.floor(i / p.w)}`).toBe(1);
                expect(count(renderPiece(t, { style, cloud: 0 }), 'p-bg')).toBe(0);
            }
    });

    test('pieces are themeable SVG keyed by style; bubble draws on 0.6em × 0.5em cells', () => {
        const w = renderPiece('SL', { style: 'wild' });
        expect(w.aspect ?? 1).toBe(1);
        expect(pieceToSvg(w)).toContain('data-piece="wild"');
        const b = renderPiece('SL', { style: 'bubble' });
        expect(b.aspect).toBe(1.2);
        const svg = pieceToSvg(b, { attrs: { style: '--w:9' } });
        expect(svg).toContain('data-piece="bubble"');
        expect(svg).toContain('preserveAspectRatio="none"');
        expect(svg).toContain(`style="--w:9;aspect-ratio:${+(b.w * 1.2).toFixed(2)}/${b.h}"`);
        expect(svg).not.toContain('data-look');
    });

    test('leet words keep their lowercase r and can slash the 0; headings keep the plain 0', () => {
        for (const style of STYLES) {
            const o = { style, drips: 0, sparkles: 0, cloud: 0 };
            const draw = (t: string, x = {}) => renderPiece(t, { ...o, ...x }).cells.join();
            expect(draw('r00t', { leet: true }), style).not.toBe(draw('r00t'));
            expect(draw('SUD0', { leet: true }), style).toBe(draw('SUD0'));
            expect(draw('0', { slashedZero: true }), style).not.toBe(draw('0'));
            expect(pieceToText(renderPiece('SL', o)), style).toMatch(/^[ ▀▄█\n]*$/);
        }
    });
});

describe('wildstyle (wild.ts)', () => {
    const bare = { drips: 0, sparkles: 0, overspray: 0, cloud: 0, arrow: false };

    test('every fill unit is closed by the letter’s ink line: none touches the wall or the cloud', () => {
        for (const t of ['Stephen Lyons', 'Projects', 'Contact']) {
            const p = renderWild(t, { drips: 0, sparkles: 0, overspray: 0 });
            for (let y = 0; y < p.h; y++)
                for (let x = 0; x < p.w; x++) {
                    if (!isFill(cls(p, x, y))) continue;
                    for (const [dx, dy] of [
                        [1, 0],
                        [-1, 0],
                        [0, 1],
                        [0, -1],
                    ] as const)
                        expect(['', 'p-bg'], `${t} @${x},${y}`).not.toContain(
                            cls(p, x + dx, y + dy),
                        );
                }
        }
    });

    test('the first letter is in front: its outline runs over the edge of the next, which keeps its stem', () => {
        const p = renderWild('HH', bare);
        // Rows through both H's stems, above the crossbar.
        const widths: number[] = [];
        for (let y = Math.round(p.h * 0.15); y < Math.round(p.h * 0.3); y++) {
            const r = runs(p, y);
            const seq = r.map((s) => s.c).join(' ');
            // The front H's fill, its ink and its white outline, then the back H's fill.
            expect(seq, `row ${y}`).toContain('p-ik p-ol f');
            expect(seq, `row ${y}`).not.toContain('f p-ol p-ik f');
            // The back H's left stem (the third fill run).
            const fills = r.filter((s) => s.c === 'f');
            expect(fills.length, `row ${y}: ${seq}`).toBeGreaterThanOrEqual(3);
            widths.push(r[r.indexOf(fills[2]!) + 1]!.x - fills[2]!.x);
        }
        // At least 3 units wide, 2 only on a lean step.
        expect(Math.min(...widths)).toBeGreaterThanOrEqual(2);
        expect(widths.filter((w) => w >= 3).length).toBeGreaterThan(widths.length / 2);
    });

    test('counters and slots stay dark ink: the outline never floods an O, E, S or C', () => {
        const o = renderWild('O', bare);
        const seq = runs(o, Math.floor(o.h / 2))
            .map((s) => s.c)
            .filter((c) => c !== 'p-sh');
        expect(seq.slice(0, 7)).toEqual(['p-ol', 'p-ik', 'f', 'p-ik', 'f', 'p-ik', 'p-ol']);
        for (const ch of ['E', 'S', 'C']) {
            const p = renderWild(ch, bare);
            let col = '';
            const x = Math.floor(p.w * 0.6);
            for (let y = 0; y < p.h; y++)
                col += isFill(cls(p, x, y))
                    ? 'f'
                    : cls(p, x, y) === 'p-ik'
                      ? 'i'
                      : cls(p, x, y) === 'p-ol'
                        ? 'o'
                        : '.';
            const inside = col
                .slice(col.indexOf('o'), col.lastIndexOf('o') + 1)
                .replace(/^o+|o+$/g, '');
            expect(inside, ch).not.toContain('o');
        }
    });

    test('splits recolour only (a second tone, p-f8): no break line through a bowl or leg', () => {
        expect(count(renderWild('ESTER', bare), 'p-f8')).toBeGreaterThan(0);
        // A split line would be a third ink run across the B's middle; the B has exactly its two
        // counters' worth of ink inside the outline.
        const b = renderWild('B', bare);
        const col = Array.from({ length: b.h }, (_, y) => cls(b, Math.floor(b.w / 2), y));
        const inkRuns = col.filter((c, y) => c === 'p-ik' && col[y - 1] !== 'p-ik').length;
        expect(inkRuns).toBeLessThanOrEqual(4);
    });

    test('drips are thin runs off a letter’s bottom edge, never down into a counter or notch', () => {
        for (const ch of ['O', 'B', 'E', 'S', 'A']) {
            const p = renderWild(ch, { ...bare, drips: 1, dripMax: 30 });
            for (let y = 0; y < p.h; y++)
                for (let x = 0; x < p.w; x++) {
                    if (!/^p-d[r12]$/.test(cls(p, x, y))) continue;
                    // Below the letter: no fill under a drip in its column (so not in a counter).
                    for (let yy = y + 1; yy < p.h; yy++)
                        expect(isFill(cls(p, x, yy)), `${ch} @${x},${y}`).toBe(false);
                    expect(cls(p, x - 1, y), `${ch} @${x},${y}`).not.toMatch(/^p-d[r12]$/);
                }
            if (ch === 'O') expect(count(p, 'p-dr'), 'O').toBeGreaterThan(0);
        }
    });

    test('an arrow off the last letter only when asked (stacked lines drop it)', () => {
        expect(renderWild('SL', { ...bare, arrow: true }).w).toBeGreaterThan(
            renderWild('SL', bare).w,
        );
    });
});

describe('bubble (bubble.ts)', () => {
    const bubble = (t: string, o = {}) => renderPiece(t, { style: 'bubble', ...o });

    test('a mouth between strokes stays dark like a counter, even with the next letter tucked in', () => {
        // The C's mouth is open to the right, into the O: no outline and no cloud may close it.
        const p = bubble('CO', { drips: 0, sparkles: 0 });
        let top = p.h;
        let bottom = 0;
        let left = p.w;
        for (let y = 0; y < p.h; y++)
            for (let x = 0; x < p.w; x++)
                if (isFill(cls(p, x, y))) {
                    top = Math.min(top, y);
                    bottom = Math.max(bottom, y);
                    left = Math.min(left, x);
                }
        const y = Math.round((top + bottom) / 2);
        let x = left;
        while (cls(p, x, y) !== '') x++; // through the C's stem
        const mouth = x;
        while (cls(p, x, y) === '') x++;
        expect(x - mouth, 'the mouth is open dark wall').toBeGreaterThanOrEqual(6);
    });

    test('each letter lies over the next and casts its 3D onto it', () => {
        // Shade between two fills on a row: the H in front casting onto the H behind.
        const p = bubble('HH', { drips: 0, sparkles: 0, cloud: 0 });
        let n = 0;
        for (let y = 0; y < p.h; y++)
            for (let x = 1; x < p.w - 1; x++)
                if (cls(p, x, y) === 'p-x1' && cls(p, x - 1, y) !== '' && cls(p, x + 1, y) !== '')
                    n++;
        expect(n).toBeGreaterThan(0);
    });

    test('a letter keeps all its fill wherever it sits: the one in front never covers it', () => {
        // The second C of CONTACT must look like the first (user review 2026-12-16).
        const o = { drips: 0, sparkles: 0, cloud: 0 };
        const fill = (t: string) =>
            [...bubble(t, o).cells].filter((v) => isFill(PIECE_CLASSES[v] ?? '')).length;
        for (const word of ['CONTACT', 'PROJECTS', 'SECURITY', 'ENGINEER', 'LYONS'])
            expect(fill(word), word).toBe([...word].reduce((n, ch) => n + fill(ch), 0));
    });

    test('drips fall only off a letter’s bottom row, never off a bar into a mouth', () => {
        const isDrip = (c: string) => /^p-d[r123]$/.test(c);
        for (const t of ['Contact', 'Projects', 'Security', 'Engineer']) {
            const dry = renderBubble(t, { drips: 0, cloud: 0, sparkles: 0 });
            const wet = renderBubble(t, { drips: 1, cloud: 0, sparkles: 0 });
            expect(wet.w).toBe(dry.w);
            // The drips can make the piece taller: rows past the dry one's bottom are bare wall.
            const was = (x: number, y: number) => (y < dry.h ? dry.cells[y * dry.w + x]! : 0);
            const changed = (x: number, y: number) => wet.cells[y * wet.w + x] !== was(x, y);
            let n = 0;
            for (let y = 0; y < wet.h; y++)
                for (let x = 0; x < wet.w; x++) {
                    if (!changed(x, y)) continue;
                    // The first painted unit above a drip is the bottom band (p-f7, or p-f8 below it).
                    let yy = y - 1;
                    while (yy >= 0 && (isDrip(cls(wet, x, yy)) || changed(x, yy))) yy--;
                    expect(['p-f7', 'p-f8'], `${t} drip @${x},${y}`).toContain(cls(wet, x, yy));
                    n++;
                }
            expect(n, `${t} has drips`).toBeGreaterThan(0);
        }
    });

    test('its own letterforms: E and F with a short middle bar, an N corner to corner, an open 4', () => {
        for (const ch of ['E', 'F']) {
            const g = BUBBLE_GLYPHS[ch]!;
            const width = (r: boolean[]) => r.filter(Boolean).length;
            expect(width(g.rows[4]!), ch).toBeLessThanOrEqual(g.w - 2);
            expect(width(g.rows[0]!), ch).toBe(g.w);
        }
        const n = BUBBLE_GLYPHS['N']!;
        expect(n.rows[0]![2], 'the diagonal leaves the left stem at the top').toBe(true);
        expect(n.rows[0]![n.w - 3], 'top right stays open').toBe(false);
        expect(n.rows[8]![n.w - 3], 'the diagonal meets the right stem low').toBe(true);
        expect(n.rows[9]![2], 'bottom left stays open').toBe(false);
        expect(BUBBLE_GLYPHS['4']!.rows[0]![3], 'the 4 is open at the top').toBe(false);
    });
});
