/**
 * ANSI graffiti pieces: pure and deterministic. One entry point for both heading styles: bubble
 * (bubble.ts) and wildstyle (wild.ts), both on the font in font.ts (R106; the original looks are
 * kept at the git tag `lettering-original`).
 *
 * Everything happens on a half-block grid: one unit (u) is one monospace cell wide and half a cell
 * tall (an ANSI ▀/▄ half). A piece is a grid of class ids (`p-f0`…`p-f9` fill bands, `p-ik` ink,
 * `p-ol` outline, …); pieceToSvg draws it as one path per class, so CSS theme tokens recolour every
 * piece. Rules: docs/ART_DIRECTION.md.
 */
import { renderBubble } from './bubble';
import { C, PIECE_CLASSES, type Piece, type PieceClass, type PieceStyle } from './grid';
import { renderWild } from './wild';

export { PIECE_CLASSES, type Piece, type PieceClass, type PieceStyle } from './grid';
export { pieceChars } from './font';

export interface PieceOptions {
    style?: PieceStyle;
    /** Extra seed so two identical words can look different. */
    seed?: number;
    /** Drip probability per letter-bottom column (0–1), and max drip length in units. */
    drips?: number;
    dripMax?: number;
    /** 4-point sparkles placed around the piece. */
    sparkles?: number;
    /** A backdrop cloud behind the piece (units of spread; 0 = none). */
    cloud?: number;
    /** Wildstyle only: overspray density in the halo round the piece (0–1), and the arrow off the
     *  last letter. */
    overspray?: number;
    arrow?: boolean;
    /** Leet spelling: keep the lowercase letters the font draws (the r of r00t). Off by default, so
     *  titles are all caps whatever their casing (R36). */
    leet?: boolean;
    /** Slashed zeros (leet wall words) instead of the plain 0. */
    slashedZero?: boolean;
}

export function renderPiece(text: string, opts: PieceOptions = {}): Piece {
    // Options left undefined keep the renderer's defaults.
    const given = Object.fromEntries(
        Object.entries(opts).filter(([, v]) => v !== undefined),
    ) as PieceOptions;
    const { style = 'wild', dripMax, overspray, arrow, ...rest } = given;
    if (style === 'bubble')
        // Bubble counts its drips in text cells (two units each).
        return renderBubble(text, {
            ...rest,
            ...(dripMax !== undefined && { dripMax: Math.ceil(dripMax / 2) }),
        });
    return renderWild(text, {
        ...rest,
        ...(dripMax !== undefined && { dripMax }),
        ...(overspray !== undefined && { overspray }),
        ...(arrow !== undefined && { arrow }),
    });
}

// ─── Output ──────────────────────────────────────────────────────────────────

export interface PieceSvgOptions {
    /** Class → colour: draw with fills instead of classes (the OG image, outside the page's CSS). */
    colors?: Partial<Record<PieceClass, string>>;
    /** Extra attributes on the <svg> (e.g. class, aria-hidden). */
    attrs?: Record<string, string>;
}

/**
 * The piece as an inline SVG: one <path> per class, built from rectangles (runs merged across rows),
 * on a viewBox of one unit per half-cell. `shape-rendering: crispEdges` keeps it pixel-hard at any
 * size. Static, aria-hidden by the caller; themeable by class.
 */
const OS = C['p-os'];

/**
 * Paint order for pieceToSvg, back to front. Opaque classes painted later may be covered by an earlier
 * class's path (they paint over it anyway), so thin rings like the outline collapse into one solid
 * silhouette and the SVG stays small. Translucent ones (drip fades, mist) are never covered.
 */
const ORDER: PieceClass[] = [
    'p-bg',
    'p-x2',
    'p-x1',
    'p-ol',
    'p-ik',
    'p-f0',
    'p-f1',
    'p-f2',
    'p-f3',
    'p-f4',
    'p-f5',
    'p-f6',
    'p-f7',
    'p-f8',
    'p-f9',
    'p-sh',
    'p-dr',
    'p-sp',
    'p-d1',
    'p-d2',
    'p-d3',
    'p-os',
];
// p-f8 is opaque in wildstyle but a ▓ shade in bubble pieces: never paint another class under it.
const TRANSLUCENT = new Set<PieceClass>(['p-f8', 'p-d1', 'p-d2', 'p-d3', 'p-os']);

export function pieceToSvg(p: Piece, opts: PieceSvgOptions = {}): string {
    const rank = new Int8Array(PIECE_CLASSES.length).fill(-1);
    ORDER.forEach((c, i) => (rank[C[c]] = i));
    // Rects per class as [x, y, w, h]; serialised with relative moves (after `z` the pen is back at
    // the rect's start, so the next rect is a short `m dx dy`).
    const d: Record<number, [number, number, number, number][]> = {};
    for (const cls of ORDER) {
        const v = C[cls];
        const r = rank[v]!;
        // must: this class's own cells. may: opaque cells painted later, which hide whatever is under.
        const must = (i: number) => p.cells[i] === v;
        const may = (i: number) => {
            const c = p.cells[i]!;
            return (
                c === v ||
                (v !== OS && c !== 0 && rank[c]! > r && !TRANSLUCENT.has(PIECE_CLASSES[c]!))
            );
        };
        const used = new Uint8Array(p.w * p.h);
        for (let y = 0; y < p.h; y++) {
            let x = 0;
            while (x < p.w) {
                const i0 = y * p.w + x;
                if (!must(i0) || used[i0]) {
                    x++;
                    continue;
                }
                // Extend left and right over may-cells, so the run is as long as it can be.
                let a = x;
                while (a > 0 && may(y * p.w + a - 1) && !used[y * p.w + a - 1]) a--;
                let b = x + 1;
                while (b < p.w && may(y * p.w + b) && !used[y * p.w + b]) b++;
                const n = b - a;
                // Grow the run down while the next row can take the same span.
                let rows = 1;
                const fits = (yy: number) => {
                    for (let k = a; k < b; k++)
                        if (!may(yy * p.w + k) || used[yy * p.w + k]) return false;
                    return true;
                };
                while (y + rows < p.h && fits(y + rows)) rows++;
                for (let rr = 0; rr < rows; rr++)
                    used.fill(1, (y + rr) * p.w + a, (y + rr) * p.w + b);
                if (v === OS)
                    // Overspray is mist, not pixels: a small dot in each unit (the `·` of ANSI art).
                    for (let rr = 0; rr < rows; rr++)
                        for (let k = 0; k < n; k++)
                            (d[v] ??= []).push([a + k + 0.35, y + rr + 0.35, 0.3, 0.3]);
                else (d[v] ??= []).push([a, y, n, rows]);
                x = b;
            }
        }
    }
    // Non-square units (bubble's 0.6em × 0.5em cells) stretch the unit viewBox to the drawn ratio.
    const a = p.aspect ?? 1;
    const ratio = a === 1 ? null : `aspect-ratio:${+(p.w * a).toFixed(2)}/${p.h}`;
    const style = [opts.attrs?.['style'], ratio].filter(Boolean).join(';');
    const attrs = Object.entries({
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: `0 0 ${p.w} ${p.h}`,
        'shape-rendering': 'crispEdges',
        ...(p.style && { 'data-piece': p.style }),
        ...(ratio && { preserveAspectRatio: 'none' }),
        ...opts.attrs,
        ...(style && { style }),
    })
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
    const paths = ORDER.filter((c) => d[C[c]])
        .map((cls) => {
            let px = 0;
            let py = 0;
            // Almost every coordinate is a whole unit: skip the rounding for those (it was most of
            // the cost of drawing a piece, which matters when wall.ts draws them in the browser).
            const num = (n: number) =>
                Number.isInteger(n) ? String(n) : String(+n.toFixed(2)).replace(/^(-?)0\./, '$1.');
            const parts = d[C[cls]]!.map(([x, y, w, h], i) => {
                const m = i ? `m${num(x - px)} ${num(y - py)}` : `M${num(x)} ${num(y)}`;
                [px, py] = [x, y];
                return `${m}h${num(w)}v${num(h)}h-${num(w)}z`;
            });
            const paint = opts.colors
                ? opts.colors[cls]
                    ? `fill="${opts.colors[cls]}"`
                    : ''
                : `class="${cls}"`;
            return paint ? `<path ${paint} d="${parts.join('')}"/>` : '';
        })
        .join('');
    return `<svg ${attrs}>${paths}</svg>`;
}

/** The piece as half-block text (▀ ▄ █), one text row per two units: tests, debugging. */
export function pieceToText(p: Piece): string {
    const rows: string[] = [];
    for (let y = 0; y < p.h; y += 2) {
        let s = '';
        for (let x = 0; x < p.w; x++) {
            const t = p.cells[y * p.w + x]!;
            const b = y + 1 < p.h ? p.cells[(y + 1) * p.w + x]! : 0;
            s += t && b ? '█' : t ? '▀' : b ? '▄' : ' ';
        }
        rows.push(s.trimEnd());
    }
    return rows.join('\n');
}

/** Units → text rows/cols, for sizing: a unit is one cell wide and half a cell tall. */
export const pieceCols = (p: Piece) => p.w;
export const pieceRows = (p: Piece) => p.h / 2;

/**
 * Split text into `lines` lines, balancing their lengths (the longest line as short as possible),
 * for the stacked variants on narrow screens: "STEPHEN LYONS" → "STEPHEN" / "LYONS". Words are
 * never broken; fewer words than lines gives one word per line.
 */
export function balanceLines(text: string, lines = 2): string[] {
    const words = text.trim().split(/\s+/);
    const k = Math.min(lines, words.length);
    if (k < 2) return [words.join(' ')];
    let best: string[] = [];
    let bestScore = Infinity;
    const walk = (start: number, left: number, acc: string[]) => {
        if (left === 1) {
            const all = [...acc, words.slice(start).join(' ')];
            const score = Math.max(...all.map((l) => l.length));
            if (score < bestScore) {
                bestScore = score;
                best = all;
            }
            return;
        }
        for (let i = start + 1; i <= words.length - left + 1; i++)
            walk(i, left - 1, [...acc, words.slice(start, i).join(' ')]);
    };
    walk(0, k, []);
    return best;
}
