import { describe, expect, test } from 'vitest';
import { LETTERING } from '../data/lettering';
import { GLYPHS2, GLYPH2_HEIGHT, glyph2For } from '../lib/ansi/font2';
import { ANSI_GLYPHS, renderBubble } from '../lib/ansi/bubble';
import { LOOKS, renderLetters, type LookName } from '../lib/ansi/letters';
import { holes, mask, set } from '../lib/ansi/mask';
import { PIECE_CLASSES, pieceToSvg, renderPiece, type Piece } from '../lib/ansi/piece';
import { WALL_WORDS } from '../lib/ansi/wallPool';

/** Lettering v2 (R106): the new title looks beside the originals (ansi.test.ts locks those). */

const NAMES = Object.keys(LOOKS) as LookName[];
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
const cls = (p: Piece, x: number, y: number) => PIECE_CLASSES[p.cells[y * p.w + x]!] ?? '';
const count = (p: Piece, c: string) => [...p.cells].filter((v) => PIECE_CLASSES[v] === c).length;
const isFill = (c: string) => /^p-f\d$/.test(c);
/** No extras: just letters, ink, outline and 3D. */
const BARE = {
    drips: 0,
    sparkles: 0,
    overspray: 0,
    cloud: 0,
    arrow: false,
    swoosh: false,
} as const;
/** One row as runs of classes (fill bands as `f`), 3D dropped. */
const runs = (p: Piece, y: number) => {
    const row = Array.from({ length: p.w }, (_, x) => cls(p, x, y)).map((c) =>
        isFill(c) ? 'f' : c,
    );
    return row
        .map((c, x) => ({ c, x }))
        .filter(({ c }, i) => c !== row[i - 1])
        .filter(({ c }) => !c.startsWith('p-x'));
};

describe('font2 (the v2 skeleton)', () => {
    test('every glyph is 10 rows of equal width, and the titles and wall words are all drawn', () => {
        for (const [ch, g] of Object.entries(GLYPHS2)) {
            expect(g.rows.length, ch).toBe(GLYPH2_HEIGHT);
            for (const r of g.rows) expect(r.length, ch).toBe(g.w);
        }
        for (const ch of new Set(
            [...TITLES.join(''), ...WALL_WORDS.join('')].map((c) => c.toUpperCase()),
        ))
            if (ch !== ' ' && ch !== 'R') expect(GLYPHS2[ch], ch).toBeDefined();
        expect(GLYPHS2['r'], 'leet r').toBeDefined();
    });

    test('no two characters share a glyph, and the look-alikes differ by shape', () => {
        const seen = new Map<string, string>();
        for (const [ch, g] of Object.entries(GLYPHS2)) {
            const key = g.rows.map((r) => r.map((b) => +b).join('')).join('/');
            expect(seen.get(key), `${ch} = ${seen.get(key)}`).toBeUndefined();
            seen.set(key, ch);
        }
        // O is wider than the plain 0; D has square left corners, O doesn't; the slashed 0 differs.
        expect(GLYPHS2['O']!.w).toBeGreaterThan(GLYPHS2['0']!.w);
        expect(GLYPHS2['D']!.rows[0]![0]).toBe(true);
        expect(GLYPHS2['O']!.rows[0]![0]).toBe(false);
        expect(glyph2For('0', true)).not.toEqual(glyph2For('0'));
    });

    test('counters are at least 3 pixels across and 2 tall, so an outline never closes them', () => {
        for (const ch of 'ABDOPQR0689') {
            const g = GLYPHS2[ch]!;
            const m = mask(g.w + 2, GLYPH2_HEIGHT + 2);
            g.rows.forEach((r, y) => r.forEach((b, x) => b && set(m, x + 1, y + 1)));
            const h = holes(m);
            // The widest row of the counter: 3 pixels (the narrow plain 0: 2).
            let widest = 0;
            for (let y = 0; y < h.h; y++) {
                let n = 0;
                for (let x = 0; x < h.w; x++) n += h.d[y * h.w + x]!;
                widest = Math.max(widest, n);
            }
            expect(widest, ch).toBeGreaterThanOrEqual(ch === '0' ? 2 : 3);
        }
    });
});

describe('lettering v2 looks (letters.ts)', () => {
    test('bubble: every glyph box is dark inside its outline, so the cloud never shows through a letter', () => {
        // T, 4, 7, L, Y and J have open sides; they must read like the counters, not the cloud.
        for (const name of ['block', 'round'] as const)
            for (const word of ['Contact', '404', 'Lyons', 'Projects', 'T7J']) {
                const p = renderLetters(word, name, { cloud: 5 });
                for (let y = 0; y < p.h; y++)
                    for (let x = 0; x < p.w; x++) {
                        if (cls(p, x, y) !== 'p-ik') continue;
                        for (const [dx, dy] of [
                            [1, 0],
                            [-1, 0],
                            [0, 1],
                            [0, -1],
                        ] as const)
                            expect(cls(p, x + dx, y + dy), `${name} ${word} @${x},${y}`).not.toBe(
                                'p-bg',
                            );
                    }
            }
    });

    test('the site uses a v2 look or the original for each style, and renderPiece follows it', () => {
        for (const style of ['bubble', 'wild'] as const) {
            const look = LETTERING[style];
            const svg = pieceToSvg(renderPiece('Stephen Lyons', { style }));
            if (look === 'classic') expect(svg).not.toContain('data-look');
            else {
                // `ansi` is the original bubble generator's own look (bubble.ts), not a letters.ts preset.
                if (look !== 'ansi') expect(LOOKS[look].style).toBe(style);
                expect(svg).toContain(`data-piece="${style}" data-look="${look}"`);
            }
        }
    });

    test(
        'deterministic, the seed changes it, and heights are whole text rows',
        { timeout: 30000 },
        () => {
            for (const name of NAMES)
                for (const t of TITLES) {
                    const p = renderLetters(t, name);
                    expect(p).toEqual(renderLetters(t, name));
                    expect(p.h % 2, `${name} ${t}`).toBe(0);
                    expect(renderLetters(t, name, { seed: 1 })).not.toEqual(
                        renderLetters(t, name, { seed: 2 }),
                    );
                }
        },
    );

    test('every fill unit is closed by the letter’s ink line: none touches the wall or the cloud', () => {
        for (const name of NAMES)
            for (const t of ['Stephen Lyons', 'Projects', 'Contact']) {
                const p = renderLetters(t, name, { drips: 0, sparkles: 0, overspray: 0 });
                for (let y = 0; y < p.h; y++)
                    for (let x = 0; x < p.w; x++) {
                        if (!isFill(cls(p, x, y))) continue;
                        for (const [dx, dy] of [
                            [1, 0],
                            [-1, 0],
                            [0, 1],
                            [0, -1],
                        ] as const)
                            expect(['', 'p-bg'], `${name} ${t} @${x},${y}`).not.toContain(
                                cls(p, x + dx, y + dy),
                            );
                    }
            }
    });

    test('the first letter is in front: each letter lies over the next, and the letter behind keeps its stem', () => {
        for (const name of NAMES) {
            const p = renderLetters('HH', name, {
                ...BARE,
                blades: 0,
                lean: 0,
                bounce: 0,
            });
            // A row through both H's stems, above the crossbar.
            const y = Math.round(p.h * 0.3);
            const r = runs(p, y);
            const seq = r.map((s) => s.c).join(' ');
            // The front H's fill, its ink and its white outline, then the back H's fill: the front
            // one's outline runs over the edge of the one behind, never the other way round.
            expect(seq, name).toContain('f p-ik p-ol f');
            expect(seq, name).not.toContain('f p-ol p-ik f');
            const fills = r.filter((s) => s.c === 'f');
            // The back H's left stem (the third fill run): at least 3 units wide.
            const stem = fills[2]!;
            const next = r[r.indexOf(stem) + 1]!;
            expect(next.x - stem.x, `${name}: back stem`).toBeGreaterThanOrEqual(3);
        }
    });

    test('counters and slots stay dark ink: the outline never floods an E, S or C', () => {
        for (const name of NAMES) {
            // Through the middle of an O: ink, fill, ink (the counter), fill, ink, round the outline.
            const o = renderLetters('O', name, { ...BARE, lean: 0 });
            const seq = runs(o, Math.floor(o.h / 2))
                .map((s) => s.c)
                .filter((c) => c !== 'p-sh');
            expect(seq.slice(0, 7), name).toEqual([
                'p-ol',
                'p-ik',
                'f',
                'p-ik',
                'f',
                'p-ik',
                'p-ol',
            ]);
            // Down the E's open side (its notches): only fill and ink between the outlines.
            for (const ch of ['E', 'S', 'C']) {
                const p = renderLetters(ch, name, { ...BARE, lean: 0 });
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
                expect(inside, `${name} ${ch}`).not.toContain('o');
            }
        }
    });

    test('both styles sit on a backdrop cloud (user direction: the bubble style gets wildstyle’s shading)', () => {
        for (const name of NAMES) {
            const p = renderLetters('Stephen Lyons', name);
            expect(count(p, 'p-bg'), name).toBeGreaterThan(300);
            expect(count(renderLetters('Stephen Lyons', name, { cloud: 0 }), 'p-bg')).toBe(0);
        }
    });

    test('blades come only off stems, never a bar (they read as accents); clean has none', () => {
        const blade = (t: string, blades: number) =>
            renderLetters(t, 'burner', { ...BARE, blades, arrow: false });
        for (const ch of ['E', 'T', 'I', 'S']) expect(blade(ch, 1), ch).toEqual(blade(ch, 0));
        for (const ch of ['H', 'N', 'U'])
            expect(blade(ch, 1).h, ch).toBeGreaterThan(blade(ch, 0).h);
        // The clean look never has blades, even when a caller asks (the subheader asks for 0.25).
        expect(renderLetters('HNU', 'clean', { blades: 1 })).toEqual(renderLetters('HNU', 'clean'));
    });

    test('wildstyle break lines never cut a bowl or leg (R37); the clean look splits by colour only', () => {
        const ink = (t: string, splits: false | 'tone' | 'line') =>
            count(renderLetters(t, 'burner', { ...BARE, blades: 0, splits }), 'p-ik');
        for (const t of ['B', 'R', 'A', 'D', 'O', 'N'])
            expect(ink(t, 'line'), t).toBe(ink(t, false));
        for (const t of ['E', 'S', 'T']) expect(ink(t, 'line'), t).toBeGreaterThan(ink(t, false));
        for (const t of ['E', 'S', 'T']) expect(ink(t, 'tone'), t).toBe(ink(t, false));
    });

    test('drips are thin runs off a letter’s bottom edge, never down into a counter or notch', () => {
        for (const name of NAMES)
            for (const ch of ['O', 'B', 'E', 'S', 'A']) {
                const p = renderLetters(ch, name, {
                    ...BARE,
                    blades: 0,
                    drips: 1,
                    dripMax: 30,
                    gloss: 'bevel',
                });
                let bottom = 0;
                for (let y = 0; y < p.h; y++)
                    for (let x = 0; x < p.w; x++)
                        if (isFill(cls(p, x, y))) bottom = Math.max(bottom, y);
                for (let y = 0; y < p.h; y++)
                    for (let x = 0; x < p.w; x++) {
                        if (!/^p-d[r12]$/.test(cls(p, x, y))) continue;
                        // Hanging below the letter, and never two side by side.
                        expect(y, `${name} ${ch} @${x},${y}`).toBeGreaterThan(bottom - 2);
                        expect(cls(p, x - 1, y), `${name} ${ch} @${x},${y}`).not.toMatch(
                            /^p-d[r12]$/,
                        );
                    }
                if (ch === 'O') expect(count(p, 'p-dr'), `${name} O`).toBeGreaterThan(0);
            }
    });

    test('page titles fit a phone: one word at 320px keeps letters ≥ 30px tall', () => {
        // A 288px title box; letters are 20 units tall.
        for (const name of NAMES)
            for (const t of ['About', 'Projects', 'Contact', '404'])
                expect(
                    (20 * 288) / renderLetters(t, name).w,
                    `${name} ${t}`,
                ).toBeGreaterThanOrEqual(30);
    });

    test('pieces are themeable SVG: the look is a data attribute, units are square', () => {
        for (const name of NAMES) {
            const p = renderLetters('SL', name);
            expect(p.aspect ?? 1).toBe(1);
            expect(pieceToSvg(p)).toContain(`data-look="${name}"`);
        }
    });
});

describe('the ansi bubble look (bubble.ts, R106)', () => {
    const ansi = (t: string, o = {}) => renderPiece(t, { style: 'bubble', look: 'ansi', ...o });
    const empty = (c: string) => c === '' || c === 'p-bg';
    /** Wall the cloud can lie on: bare, cloud, or a sparkle (which sits on the cloud). */
    const open = (c: string) => empty(c) || c === 'p-sp';

    test('the cloud only goes round the outside: no counter is ever cloud', () => {
        for (const t of TITLES) {
            const p = ansi(t);
            expect(count(p, 'p-bg'), `${t} has a cloud`).toBeGreaterThan(0);
            // Flood the wall and cloud from the border: every cloud unit must be reached.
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
                    expect(out[i], `${t} cloud @${i % p.w},${Math.floor(i / p.w)}`).toBe(1);
        }
    });

    test('a mouth between strokes stays dark like a counter, even with the next letter tucked in', () => {
        // The C's mouth is open to the right, into the O: no outline and no cloud may close it.
        const p = ansi('CO', { drips: 0, sparkles: 0 });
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
        const bare = { drips: 0, sparkles: 0, cloud: 0, overspray: 0, font: 'clear' as const };
        const shade = (p: Piece) => {
            let n = 0;
            for (let y = 0; y < p.h; y++)
                for (let x = 1; x < p.w - 1; x++)
                    if (
                        cls(p, x, y) === 'p-x1' &&
                        !empty(cls(p, x - 1, y)) &&
                        !empty(cls(p, x + 1, y))
                    )
                        n++;
            return n;
        };
        const flat = renderBubble('HH', { ...bare, cast: 0, gap: 2, overlap: 2 });
        const cast = renderBubble('HH', { ...bare, cast: 1, gap: 2, overlap: 2 });
        expect(shade(cast)).toBeGreaterThan(shade(flat));
    });

    test('deterministic, and the originals are untouched (ansi.test.ts locks their cells)', () => {
        for (const t of TITLES) expect(ansi(t)).toEqual(ansi(t));
        expect(pieceToSvg(ansi('404'))).toContain('data-look="ansi"');
        expect(pieceToSvg(renderPiece('404', { style: 'bubble', look: 'classic' }))).not.toContain(
            'data-look',
        );
    });

    test('drips fall only off a letter’s bottom row, never off a bar into a mouth', () => {
        const o = {
            font: 'clear',
            keepDark: 'hull',
            cast: 1,
            gap: 3,
            overlap: 2,
            trueBottoms: true,
            overspray: 0,
        } as const;
        const isDrip = (c: string) => /^p-d[r123]$/.test(c);
        for (const t of ['Contact', 'Projects', 'Security', 'Engineer']) {
            const dry = renderBubble(t, { ...o, drips: 0 });
            const wet = renderBubble(t, { ...o, drips: 1 });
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
            const g = ANSI_GLYPHS[ch]!;
            const width = (r: boolean[]) => r.filter(Boolean).length;
            expect(width(g.rows[4]!), ch).toBeLessThanOrEqual(g.w - 2);
            expect(width(g.rows[0]!), ch).toBe(g.w);
        }
        const n = ANSI_GLYPHS['N']!;
        expect(n.rows[0]![2], 'the diagonal leaves the left stem at the top').toBe(true);
        expect(n.rows[0]![n.w - 3], 'top right stays open').toBe(false);
        expect(n.rows[n.w - 1 > 9 ? 9 : 8]![n.w - 3], 'the diagonal meets the right stem low').toBe(
            true,
        );
        expect(n.rows[9]![2], 'bottom left stays open').toBe(false);
        expect(ANSI_GLYPHS['4']!.rows[0]![3], 'the 4 is open at the top').toBe(false);
    });

    test('a letter keeps all its fill wherever it sits: the one in front never covers it', () => {
        // The second C of CONTACT must look like the first (user review 2026-12-16).
        const o = { drips: 0, sparkles: 0, cloud: 0, overspray: 0 };
        const fill = (t: string) => {
            const p = ansi(t, o);
            return [...p.cells].filter((v) => isFill(PIECE_CLASSES[v] ?? '')).length;
        };
        for (const word of ['CONTACT', 'PROJECTS', 'SECURITY', 'ENGINEER', 'LYONS'])
            expect(fill(word), word).toBe([...word].reduce((n, ch) => n + fill(ch), 0));
    });
});
