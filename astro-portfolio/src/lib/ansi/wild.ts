/**
 * Wildstyle pieces: the site's wildstyle lettering (R106, the "clean" look; the original wildstyle and
 * the unpicked looks are kept at the git tag `lettering-original`).
 *
 *   text ─▶ font pixels at 2× (2 × 2 units each) ─▶ chamfered leading corners, a swoosh off the
 *        first letter and an arrow off the last, lean
 *        ─▶ letters last → first, so each letter lies over the one after it (the first letter of a
 *           word in front): its dark ink line, then its fill, then a 1-unit white outline, which
 *           bites into the letter behind
 *        ─▶ two-tone splits, bevel shine ─▶ striped 3D down-right ─▶ drips
 *        ─▶ sparkles, backdrop cloud (round the outside only), mist (finish.ts)
 *
 * Legibility rules (the three-second read): every counter and slot stays dark ink, never fill or
 * outline; an overlap never hides more than one unit of the letter behind, so its stems stay at
 * least 3 units thick; decoration (splits, drips) never crosses a bowl, leg or bar.
 */
import { addCloud, addOverspray, addSparkles, keepOutside, outsideOf } from './finish';
import { GLYPH_HEIGHT, glyphFor, pieceChars } from './font';
import { BANDS, C, FILL0, hash, isFill, rng, trim, type Piece } from './grid';
import { N8, at, cutCorners, holes, mask, ring, set, union, type Mask } from './mask';

export interface WildOptions {
    /** Extra seed so two identical words can look different. */
    seed?: number;
    /** Leet words keep the lowercase letters the font has (the r of `r00t`); else all caps. */
    leet?: boolean;
    /** Slashed zeros (leet wall words), instead of the plain 0. */
    slashedZero?: boolean;
    /** An arrow off the last letter (stacked lines keep it only on the last line). */
    arrow?: boolean;
    /** Drip probability per letter-bottom column (0–1), and max drip length in units. */
    drips?: number;
    dripMax?: number;
    /** 4-point sparkles placed around the piece. */
    sparkles?: number;
    /** Overspray density in the halo around the piece (0–1). */
    overspray?: number;
    /** The backdrop cloud's spread in units (0 = none). */
    cloud?: number;
}

const DEFAULTS: Required<WildOptions> = {
    seed: 0,
    leet: false,
    slashedZero: false,
    arrow: true,
    drips: 0.2,
    dripMax: 9,
    sparkles: 3,
    overspray: 0.06,
    cloud: 5,
};
/** Lean one unit right per 6 rows going up; bounce 0–1; letters' fills 1 unit apart; 1-unit
 *  outline; 5 units of 3D, striped in 2-unit bands. */
const LEAN = 6;
const BOUNCE = 1;
const GAP = 1;
const OUTLINE = 1;
const DEPTH = 5;
/** Padding round each letter's local grid: room for a blade, the arrow, ink and outline. */
const PAD = 11;
const LH = GLYPH_HEIGHT * 2;
/** Units a space advances (5 font pixels). */
const WORD_SPACE = 10;
/**
 * A letter's slots: empty units between two of its strokes along a row (H, U, the K's arms) or a
 * column (C's mouth, E's and S's notches), plus its holes. They stay dark ink: an outline flooding a notch turns E, S and H into blocks. Open sides (beside the T's or
 * Y's stem, inside the L) are not between two strokes, so they get the outline and the letter reads.
 */
function slots(f: Mask): Mask {
    const r = holes(f);
    for (let y = 0; y < f.h; y++) {
        let first = -1;
        let last = -1;
        for (let x = 0; x < f.w; x++)
            if (at(f, x, y)) {
                if (first < 0) first = x;
                last = x;
            }
        for (let x = first + 1; x < last; x++) if (!at(f, x, y)) set(r, x, y);
    }
    for (let x = 0; x < f.w; x++) {
        let first = -1;
        let last = -1;
        for (let y = 0; y < f.h; y++)
            if (at(f, x, y)) {
                if (first < 0) first = y;
                last = y;
            }
        for (let y = first + 1; y < last; y++) if (!at(f, x, y)) set(r, x, y);
    }
    return r;
}

function buildLetter(ch: string, arrow: boolean, first: boolean, last: boolean, slashed: boolean) {
    const g = glyphFor(ch, slashed);
    const gw = g.w * 2;
    let m = mask(gw + PAD * 2 + 8, LH + PAD * 2);
    for (let y = 0; y < GLYPH_HEIGHT; y++)
        for (let x = 0; x < g.w; x++)
            if (g.rows[y]![x])
                for (const [dx, dy] of [
                    [0, 0],
                    [1, 0],
                    [0, 1],
                    [1, 1],
                ] as const)
                    set(m, PAD + x * 2 + dx, PAD + y * 2 + dy);
    if (ch === ' ') return { fill: m, slot: mask(m.w, m.h), gw };

    // Sharp cuts on the leading corners only (top-left and bottom-right), which with the lean make
    // every letter look like it's moving.
    m = cutCorners(cutCorners(m, ['tl', 'br']), ['tl', 'br']);
    // The slots between its strokes stay dark ink (taken before the swoosh and arrow, which would
    // make new ones).
    let slot = slots(m);
    {
        if (first) {
            // The swoosh: off the foot of the first letter, back and out to the left, tapering
            // from 3u to a 1u point and dipping as it goes.
            const row = PAD + LH - 1;
            const xs = [...Array(m.w).keys()].filter((x) => at(m, x, row));
            if (xs.length) {
                const x0 = Math.min(...xs) + 2;
                const len = 9;
                for (let k = 0; k <= len; k++) {
                    const t = Math.max(1, Math.round(3 * (1 - k / (len + 1))));
                    const dip = Math.floor((k * k) / 40);
                    for (let j = 0; j < t; j++) set(m, x0 - k, row - j + dip);
                }
            }
        }
        if (last && arrow) {
            // An arrow off the right side at mid-height: a short shaft, then a head.
            let right = 0;
            for (let x = 0; x < m.w; x++)
                for (let y = PAD; y < PAD + LH; y++) if (at(m, x, y)) right = Math.max(right, x);
            const cy = PAD + Math.floor(LH / 2) - 1;
            for (let x = right + 1; x <= right + 3; x++) {
                set(m, x, cy);
                set(m, x, cy + 1);
            }
            for (let k = 0; k < 6; k++)
                for (let y = cy - 5 + k; y <= cy + 6 - k; y++) set(m, right + 4 + k, y);
        }
    }
    const lean = (src: Mask) => {
        const l = mask(src.w, src.h);
        for (let y = 0; y < src.h; y++) {
            const s = Math.floor((src.h - 1 - y) / LEAN) - Math.floor((PAD - 1) / LEAN);
            for (let x = 0; x < src.w; x++) if (at(src, x, y)) set(l, x + s, y);
        }
        return l;
    };
    m = lean(m);
    slot = lean(slot);
    for (let i = 0; i < slot.d.length; i++) if (m.d[i]) slot.d[i] = 0;
    return { fill: m, slot, gw };
}

export function renderWild(text: string, opts: WildOptions = {}): Piece {
    const o = { ...DEFAULTS, ...opts };
    // (The seed string is the one R106 reviewed, so the pieces stay as they were signed off.)
    const rand = rng(hash(`v2:wild:chamfer:${text}`) ^ o.seed);
    const chars = pieceChars(text, o.leet);
    const firstIdx = chars.findIndex((c) => c !== ' ');
    const lastIdx = chars.findLastIndex((c) => c !== ' ');

    // 1. Lay letters out left to right, each with its own vertical stagger.
    interface Letter {
        fill: Mask;
        slot: Mask;
        ox: number;
        oy: number;
        gw: number;
    }
    const letters: Letter[] = [];
    let cx = 0;
    chars.forEach((ch, i) => {
        const { fill, slot, gw } = buildLetter(
            ch,
            o.arrow,
            i === firstIdx,
            i === lastIdx,
            o.slashedZero,
        );
        const dy = ch === ' ' ? 0 : Math.round(rand() * BOUNCE);
        if (ch !== ' ') letters.push({ fill, slot, ox: cx - PAD, oy: dy - PAD, gw });
        // A space is wide enough that two words' outlines never meet.
        cx += ch === ' ' ? WORD_SPACE : gw + GAP;
    });

    // 2. A canvas with room for the outline, 3D, drips and the cloud.
    const minX = Math.min(...letters.map((l) => l.ox));
    const minY = Math.min(...letters.map((l) => l.oy));
    const maxX = Math.max(...letters.map((l) => l.ox + l.fill.w));
    const maxY = Math.max(...letters.map((l) => l.oy + l.fill.h));
    const M = (o.cloud ? o.cloud + 3 : 0) + OUTLINE;
    const W = maxX - minX + DEPTH + 2 + 2 * M;
    const H = maxY - minY + DEPTH + o.dripMax + 2 + 2 * M;
    const cells = new Uint8Array(W * H);
    const get = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < W && y < H ? cells[y * W + x]! : 0;
    const put = (x: number, y: number, v: number) => {
        if (x >= 0 && y >= 0 && x < W && y < H) cells[y * W + x] = v;
    };
    // Who painted each visible unit (1-based letter), and which units are counters (no drips there).
    const owner = new Uint8Array(W * H);
    const counter = new Uint8Array(W * H);
    // Units of a letter's shape as seen (before splits recolour them): where drips may start from.
    const body = new Uint8Array(W * H);
    const band = (y: number) =>
        Math.min(BANDS - 1, Math.max(0, Math.floor(((y - PAD) / LH) * BANDS)));

    // 3. Letters last → first, so each lies over the one after it.
    const placed = [...letters.keys()].reverse().map((li) => {
        const l = letters[li]!;
        const f = l.fill;
        const hole = l.slot;
        const ink = union(ring(f, N8), hole);
        // A 1u white ring round the letter and its ink, open sides included; the letter in front's
        // ring runs over the edge of the one behind: the overlap.
        const ol = ring(union(f, ink), N8);
        const ox = l.ox - minX + M;
        const oy = l.oy - minY + M;
        for (let y = 0; y < f.h; y++)
            for (let x = 0; x < f.w; x++) {
                const gx = ox + x;
                const gy = oy + y;
                const i = gy * W + gx;
                if (at(ol, x, y)) put(gx, gy, C['p-ol']);
                else if (at(ink, x, y)) put(gx, gy, C['p-ik']);
                else if (at(f, x, y)) put(gx, gy, FILL0 + band(y));
                else continue;
                owner[i] = li + 1;
                counter[i] = at(hole, x, y);
                body[i] = at(f, x, y);
            }
        {
            // A two-tone split across the letter's lower third, leaning one way or the other letter
            // by letter: below it the letter is one solid second tone.
            const slope = li % 2 ? 0.34 : -0.34;
            let sx = 0;
            let n = 0;
            for (let y = PAD; y < PAD + LH; y++)
                for (let x = 0; x < f.w; x++)
                    if (at(f, x, y)) {
                        sx += x;
                        n++;
                    }
            const cxl = sx / Math.max(1, n);
            const base = PAD + Math.round(LH * 0.74) + (li % 2);
            for (let x = 0; x < f.w; x++) {
                const yl = base + Math.round((x - cxl) * slope);
                if (!(at(f, x, yl - 1) && at(f, x, yl) && at(f, x, yl + 1))) continue;
                if (owner[(oy + yl) * W + ox + x] !== li + 1) continue;
                put(ox + x, oy + yl, FILL0 + BANDS - 2);
                for (let y = yl + 1; y < f.h && at(f, x, y); y++)
                    if (owner[(oy + y) * W + ox + x] === li + 1)
                        put(ox + x, oy + y, FILL0 + BANDS - 2);
            }
        }
        return { l, f, ox, oy, li };
    });

    // 4. Highlights, on each letter's own visible fill.
    const mine = (x: number, y: number, li: number) =>
        isFill(get(x, y)) && owner[y * W + x] === li + 1;
    for (const { f, ox, oy, li } of placed) {
        // A bevel shine one unit inside the top edge, on the letter's left half, and a dot.
        const left = [...Array(f.w).keys()].find((x) => at(f, x, PAD + 1)) ?? 0;
        for (let x = left; x < f.w; x++) {
            if (!(at(f, x, PAD) && at(f, x, PAD + 1) && at(f, x, PAD + 2))) continue;
            if (x - left > letters[li]!.gw / 2) break;
            if (mine(ox + x, oy + PAD + 1, li)) put(ox + x, oy + PAD + 1, C['p-sh']);
        }
        for (let x = 0; x < f.w; x++)
            if (at(f, x, PAD + 3) && at(f, x + 1, PAD + 3) && at(f, x, PAD + 4)) {
                if (mine(ox + x + 1, oy + PAD + 3, li)) put(ox + x + 1, oy + PAD + 3, C['p-sh']);
                break;
            }
    }

    // 5. 3D behind the whole piece: its silhouette pushed down-right, striped in 2-unit bands.
    const solid = (x: number, y: number) => {
        const v = get(x, y);
        return v !== 0 && v !== C['p-x1'] && v !== C['p-x2'];
    };
    const ext: [number, number, number][] = [];
    for (let k = 1; k <= DEPTH; k++)
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++)
                if (!get(x, y) && solid(x - k, y - k))
                    ext.push([x, y, Math.floor((k - 1) / 2) % 2 ? C['p-x2'] : C['p-x1']]);
    for (const [x, y, v] of ext) if (!get(x, y)) put(x, y, v);

    // 6. Drips: thin (1u) runs off the bottom edge of a letter's lower half, down through ink,
    //    outline and 3D, fading at the tip. Never into a counter or notch, never off a lean step,
    //    never two side by side, and they stop at another letter's fill.
    let lastDrip = -4;
    for (let x = 0; x < W; x++)
        for (let y = 0; y < H - 1; y++) {
            const v = get(x, y);
            if (!isFill(v) || isFill(get(x, y + 1)) || v < FILL0 + BANDS / 2) continue;
            const below = (y + 1) * W + x;
            if (counter[below] || body[below]) continue;
            // A true bottom edge, not the one-unit overhang a lean leaves on the side of a stem.
            if (body[below - 1] || body[below + 1]) continue;
            if (x - lastDrip < 4 || rand() >= o.drips) continue;
            lastDrip = x;
            const len = 3 + Math.floor(rand() * (o.dripMax - 2));
            for (let i = 1; i <= len; i++) {
                if (y + i >= H || isFill(get(x, y + i))) break;
                const left = len - i;
                put(x, y + i, left >= 2 ? C['p-dr'] : left === 1 ? C['p-d1'] : C['p-d2']);
            }
        }

    // 7. Sparkles, the backdrop cloud and mist (finish.ts). The cloud goes round the outside of the
    //    word only, as bubble's does: a pocket shut in between two letters stays dark like the
    //    counters (user review 2026-12-16: one shading rule in both styles).
    const cv = { cells, W, H };
    const outside = outsideOf(cv);
    addSparkles(cv, o.sparkles, rand);
    if (o.cloud > 0) addCloud(cv, o.cloud, rand);
    keepOutside(cv, outside);
    if (o.overspray > 0) addOverspray(cv, o.overspray, rand);

    return trim({ w: W, h: H, cells, style: 'wild' });
}
