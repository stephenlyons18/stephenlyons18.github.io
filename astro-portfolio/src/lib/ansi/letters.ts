/**
 * Lettering v2 (R106): the new title looks, beside the originals (bubble.ts and piece.ts, kept exactly
 * as they were). One engine draws every v2 look from the taller font2.ts skeleton; a look is a preset
 * of its moves. Which look the site uses for each style is one line in src/data/lettering.ts.
 *
 *   text ─▶ font2 pixels at 2× (2 × 2 units each) ─▶ corners (block, round or chamfer), wildstyle
 *        extras (blades, swoosh, arrow), lean
 *        ─▶ letters last → first, so each letter lies over the one after it (the first letter of a
 *           word in front): its dark ink line, then its fill; wildstyle adds each letter's white
 *           outline, which bites into the letter behind; bubble wraps the whole word in one outline
 *        ─▶ splits, gloss ─▶ 3D down-right ─▶ drips ─▶ sparkles, backdrop cloud, mist (finish.ts)
 *
 * Legibility rules (the three-second read): every counter and slot stays dark ink, never fill or
 * outline; an overlap never hides more than one unit of the letter behind, so its stems stay at
 * least 3 units thick; decoration (blades, splits, drips) never crosses a bowl, leg or bar.
 */
import { addCloud, addOverspray, addSparkles, keepOutside, outsideOf } from './finish';
import { pieceChars } from './font';
import { GLYPH2_HEIGHT, glyph2For } from './font2';
import { BANDS, C, FILL0, hash, isFill, rng, trim, type Piece, type PieceStyle } from './grid';
import { N8, at, cutCorners, holes, mask, ring, set, union, type Mask } from './mask';

/** A v2 look: everything that sets its character. Callers may still override the extras. */
export interface Look {
    style: PieceStyle;
    /** Corners at unit level: square pixel blocks, rounded all round, or chamfered leading corners. */
    shape: 'block' | 'round' | 'chamfer';
    /** Italic lean: one unit right per `lean` rows going up (0 = upright). */
    lean: number;
    /** Max vertical stagger per letter, in units. */
    bounce: number;
    /** Units between letters' fills (0: they touch, so the front letter's ink lies on the next). */
    gap: number;
    /** Each letter's white outline: 'letter' wraps it all round, open sides too (wildstyle); 'box'
     *  stays off its glyph box, so open sides show the wall (bubble, as the original). */
    outline: 'box' | 'letter';
    /** Outline width in units. */
    outlineW: number;
    /** 3D depth in units, and whether it's striped in 2-unit bands (wildstyle) or near/far halves. */
    depth: number;
    stripes: boolean;
    /** Chance per letter of a blade off its top-right corner (never the arrow letter). */
    blades: number;
    arrow: boolean;
    swoosh: boolean;
    /** Two-tone splits across each letter's lower third: a colour change, or with a dark break line. */
    splits: false | 'tone' | 'line';
    /** Highlights: a bubble glint (an L at the top-left) or a wildstyle bevel shine. */
    gloss: 'bubble' | 'bevel';
    drips: number;
    dripMax: number;
    sparkles: number;
    overspray: number;
    cloud: number;
}

/** The v2 looks. `classic` (the originals) is not here: renderPiece sends it to bubble.ts/piece.ts. */
export const LOOKS = {
    /** Bubble, closest to the original: square pixel blocks, one white outline round the word. */
    block: {
        style: 'bubble',
        shape: 'block',
        lean: 8,
        bounce: 1,
        gap: 2,
        outline: 'box',
        outlineW: 2,
        depth: 4,
        stripes: false,
        blades: 0,
        arrow: false,
        swoosh: false,
        splits: false,
        gloss: 'bubble',
        drips: 0.25,
        dripMax: 8,
        sparkles: 2,
        // The cloud does the mist's job (sitting the piece on the wall), for fewer bytes.
        overspray: 0,
        cloud: 5,
    },
    /** Bubble, inflated: every corner rounded, counters rounded, a round outline round the word. */
    round: {
        style: 'bubble',
        shape: 'round',
        lean: 8,
        bounce: 2,
        gap: 2,
        outline: 'box',
        outlineW: 2,
        depth: 4,
        stripes: false,
        blades: 0,
        arrow: false,
        swoosh: false,
        splits: false,
        gloss: 'bubble',
        drips: 0.25,
        dripMax: 8,
        sparkles: 2,
        // The cloud does the mist's job (sitting the piece on the wall), for fewer bytes.
        overspray: 0,
        cloud: 5,
    },
    /** Wildstyle, readable first: chamfers, lean, a swoosh in and an arrow out, two-tone, no blades. */
    clean: {
        style: 'wild',
        shape: 'chamfer',
        lean: 6,
        bounce: 1,
        gap: 1,
        outline: 'letter',
        outlineW: 1,
        depth: 5,
        stripes: true,
        blades: 0,
        arrow: true,
        swoosh: true,
        splits: 'tone',
        gloss: 'bevel',
        drips: 0.2,
        dripMax: 9,
        sparkles: 3,
        overspray: 0.06,
        cloud: 5,
    },
    /** Wildstyle, more of a burner: blades off the tops and dark break lines, on the same skeleton. */
    burner: {
        style: 'wild',
        shape: 'chamfer',
        lean: 6,
        bounce: 1,
        gap: 1,
        outline: 'letter',
        outlineW: 1,
        depth: 5,
        stripes: true,
        blades: 0.4,
        arrow: true,
        swoosh: true,
        splits: 'line',
        gloss: 'bevel',
        drips: 0.22,
        dripMax: 9,
        sparkles: 3,
        overspray: 0.06,
        cloud: 5,
    },
} as const satisfies Record<string, Look>;

export type LookName = keyof typeof LOOKS;

export interface LetterOptions extends Partial<Omit<Look, 'style'>> {
    seed?: number;
    leet?: boolean;
    slashedZero?: boolean;
}

/** Padding round each letter's local grid: room for a blade, the arrow, ink and outline. */
const PAD = 11;
const LH = GLYPH2_HEIGHT * 2;
/** Units a space advances (5 font pixels). */
const WORD_SPACE = 10;
/** Letters whose legs say which letter they are: a break line would cut them (R37). */
const LEGS = new Set(['A', 'R', 'K', 'X', 'M', 'N', 'W']);

/** Fill an empty unit cradled by an L of filled ones (and the unit between): rounds inner corners. */
function softenInner(m: Mask): Mask {
    const r: Mask = { ...m, d: m.d.slice() };
    for (let y = 0; y < m.h; y++)
        for (let x = 0; x < m.w; x++) {
            if (at(m, x, y)) continue;
            for (const [dx, dy] of [
                [1, 1],
                [1, -1],
                [-1, 1],
                [-1, -1],
            ] as const)
                if (at(m, x + dx, y) && at(m, x, y + dy) && at(m, x + dx, y + dy)) set(r, x, y);
        }
    return r;
}

/**
 * A letter's slots: empty units between two of its strokes along a row (H, U, the K's arms) or a
 * column (C's mouth, E's and S's notches), plus its holes. They stay dark ink, as the original bubble
 * kept them: an outline flooding a notch turns E, S and H into blocks. Open sides (beside the T's or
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

/** Grow `m` by `r` units: a round brush (round looks) or a square one with its tips clipped. */
function dilate(m: Mask, r: number, round: boolean): Mask {
    const out = mask(m.w, m.h);
    const brush: [number, number][] = [];
    for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
            if (round ? dx * dx + dy * dy <= r * r + 1 : Math.abs(dx) + Math.abs(dy) < 2 * r)
                brush.push([dx, dy]);
    for (let y = 0; y < m.h; y++)
        for (let x = 0; x < m.w; x++)
            if (at(m, x, y)) for (const [dx, dy] of brush) set(out, x + dx, y + dy);
    return out;
}

function buildLetter(
    ch: string,
    o: Look,
    rand: () => number,
    first: boolean,
    last: boolean,
    slashed: boolean,
) {
    const g = glyph2For(ch, slashed);
    const gw = g.w * 2;
    let m = mask(gw + PAD * 2 + 8, LH + PAD * 2);
    for (let y = 0; y < GLYPH2_HEIGHT; y++)
        for (let x = 0; x < g.w; x++)
            if (g.rows[y]![x])
                for (const [dx, dy] of [
                    [0, 0],
                    [1, 0],
                    [0, 1],
                    [1, 1],
                ] as const)
                    set(m, PAD + x * 2 + dx, PAD + y * 2 + dy);
    if (ch === ' ') return { fill: m, slot: mask(m.w, m.h), box: mask(m.w, m.h), gw };

    const all = ['tl', 'tr', 'bl', 'br'] as const;
    if (o.shape === 'round') m = softenInner(cutCorners(cutCorners(m, [...all]), [...all]));
    if (o.shape === 'chamfer') m = cutCorners(cutCorners(m, ['tl', 'br']), ['tl', 'br']);
    // The slots between its strokes stay dark ink (taken before blades, swoosh and arrow, which
    // would make new ones). The glyph box: bubble's outline stays off it, as the original's does.
    let slot = slots(m);
    let box = mask(m.w, m.h);
    for (let y = PAD; y < PAD + LH; y++) for (let x = PAD; x < PAD + gw; x++) set(box, x, y);
    if (o.shape === 'round') box = cutCorners(cutCorners(box, [...all]), [...all]);

    if (o.style === 'wild') {
        // Blades: a tapered flare off the top of a right-hand stem (H, N, M, U…), 4u thick where it
        // leaves the letter, 1u at the tip, so it reads as part of the letter and gets its own ink
        // and outline. Never off a bar (E, T, S), where it would sit like an accent (É), and never on
        // the arrow letter.
        const stem = g.rows.slice(0, 4).every((r) => r[g.w - 1] && r[g.w - 2]);
        if (!(last && o.arrow) && o.blades > 0 && stem && rand() < o.blades) {
            const row = PAD;
            const xs = [...Array(m.w).keys()].filter((x) => at(m, x, row));
            if (xs.length) {
                const x0 = Math.max(...xs);
                const len = 5 + Math.floor(rand() * 3);
                for (let k = 1; k <= len; k++) {
                    const t = Math.max(1, Math.round(4 * (1 - k / (len + 1))));
                    for (let j = 0; j < t; j++) set(m, x0 + (k - j), row - k);
                }
            }
        }
        if (first && o.swoosh) {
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
        if (last && o.arrow) {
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
    if (o.lean) {
        const lean = (src: Mask) => {
            const l = mask(src.w, src.h);
            for (let y = 0; y < src.h; y++) {
                const s = Math.floor((src.h - 1 - y) / o.lean) - Math.floor((PAD - 1) / o.lean);
                for (let x = 0; x < src.w; x++) if (at(src, x, y)) set(l, x + s, y);
            }
            return l;
        };
        m = lean(m);
        slot = lean(slot);
        box = lean(box);
    }
    for (let i = 0; i < slot.d.length; i++) if (m.d[i]) slot.d[i] = 0;
    return { fill: m, slot, box, gw };
}

export function renderLetters(text: string, name: LookName, opts: LetterOptions = {}): Piece {
    const { seed = 0, leet = false, slashedZero = false, ...over } = opts;
    // A caller sets the blades only for a look that has them (clean never does, even asked).
    const o: Look = {
        ...LOOKS[name],
        ...over,
        blades: LOOKS[name].blades && (over.blades ?? LOOKS[name].blades),
    };
    const rand = rng(hash(`v2:${o.style}:${o.shape}:${text}`) ^ seed);
    const chars = pieceChars(text, leet);
    const firstIdx = chars.findIndex((c) => c !== ' ');
    const lastIdx = chars.findLastIndex((c) => c !== ' ');

    // 1. Lay letters out left to right, each with its own vertical stagger.
    interface Letter {
        fill: Mask;
        slot: Mask;
        box: Mask;
        ox: number;
        oy: number;
        gw: number;
        ch: string;
    }
    const letters: Letter[] = [];
    let cx = 0;
    chars.forEach((ch, i) => {
        const { fill, slot, box, gw } = buildLetter(
            ch,
            o,
            rand,
            i === firstIdx,
            i === lastIdx,
            slashedZero,
        );
        const dy = ch === ' ' ? 0 : Math.round(rand() * o.bounce);
        if (ch !== ' ') letters.push({ fill, slot, box, ox: cx - PAD, oy: dy - PAD, gw, ch });
        // A space is wide enough that two words' outlines never meet.
        cx += ch === ' ' ? WORD_SPACE : gw + o.gap;
    });

    // 2. A canvas with room for the outline, 3D, drips and the cloud.
    const minX = Math.min(...letters.map((l) => l.ox));
    const minY = Math.min(...letters.map((l) => l.oy));
    const maxX = Math.max(...letters.map((l) => l.ox + l.fill.w));
    const maxY = Math.max(...letters.map((l) => l.oy + l.fill.h));
    const M = (o.cloud ? o.cloud + 3 : 0) + o.outlineW;
    const W = maxX - minX + o.depth + 2 + 2 * M;
    const H = maxY - minY + o.depth + o.dripMax + 2 + 2 * M;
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
    // Every letter's glyph box: bubble's 3D stays out of them, as the original's does.
    const inBox = new Uint8Array(W * H);
    const band = (y: number) =>
        Math.min(BANDS - 1, Math.max(0, Math.floor(((y - PAD) / LH) * BANDS)));

    // 3. Letters last → first, so each lies over the one after it.
    const placed = [...letters.keys()].reverse().map((li) => {
        const l = letters[li]!;
        const f = l.fill;
        // Bubble: the whole glyph box is dark, as the letter's counters are, so every open side (the
        // T's underside, the 4's and 7's corners) reads the same as a counter, never the cloud.
        let hole = l.slot;
        if (o.outline === 'box') {
            hole = union(hole, l.box);
            for (let i = 0; i < hole.d.length; i++) if (f.d[i]) hole.d[i] = 0;
        }
        const ink = union(ring(f, N8), hole);
        // Wildstyle: a 1u white ring round the letter and its ink, open sides included. Bubble: a
        // thicker ring kept off the letter's own glyph box (the original's rule, R33), so the T's
        // underside and the Y's sides show the wall, never a white block, and the letter in front's
        // ring runs over the edge of the one behind: the overlap.
        const inked = union(f, ink);
        let ol: Mask;
        if (o.outline === 'letter') ol = ring(inked, N8);
        else {
            ol = dilate(inked, o.outlineW, o.shape === 'round');
            for (let i = 0; i < ol.d.length; i++) if (inked.d[i] || l.box.d[i]) ol.d[i] = 0;
        }
        const ox = l.ox - minX + M;
        const oy = l.oy - minY + M;
        for (let y = 0; y < f.h; y++)
            for (let x = 0; x < f.w; x++) if (at(l.box, x, y)) inBox[(oy + y) * W + ox + x] = 1;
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
        if (o.splits) {
            // A split across the letter's lower third, leaning one way or the other letter by
            // letter: below it the letter is one solid second tone. 'line' adds a dark break line,
            // except through a low counter or a leg, which it would cut (R37).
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
            // Only closed counters count here (B, D, O…): the E's and S's open notches don't.
            const closed = holes(f);
            let low = o.splits === 'tone' || LEGS.has(l.ch);
            for (let y = base - 3; y < f.h && !low; y++)
                for (let x = 0; x < f.w && !low; x++) if (at(closed, x, y)) low = true;
            for (let x = 0; x < f.w; x++) {
                const yl = base + Math.round((x - cxl) * slope);
                if (!(at(f, x, yl - 1) && at(f, x, yl) && at(f, x, yl + 1))) continue;
                if (owner[(oy + yl) * W + ox + x] !== li + 1) continue;
                put(ox + x, oy + yl, low ? FILL0 + BANDS - 2 : C['p-ik']);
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
        if (o.gloss === 'bevel') {
            // A bevel shine one unit inside the top edge, on the letter's left half, and a dot.
            const left = [...Array(f.w).keys()].find((x) => at(f, x, PAD + 1)) ?? 0;
            for (let x = left; x < f.w; x++) {
                if (!(at(f, x, PAD) && at(f, x, PAD + 1) && at(f, x, PAD + 2))) continue;
                if (x - left > letters[li]!.gw / 2) break;
                if (mine(ox + x, oy + PAD + 1, li)) put(ox + x, oy + PAD + 1, C['p-sh']);
            }
            for (let x = 0; x < f.w; x++)
                if (at(f, x, PAD + 3) && at(f, x + 1, PAD + 3) && at(f, x, PAD + 4)) {
                    if (mine(ox + x + 1, oy + PAD + 3, li))
                        put(ox + x + 1, oy + PAD + 3, C['p-sh']);
                    break;
                }
        } else {
            // A bubble glint: an L of white just inside the top-left corner (a short bar along the
            // top, a shorter one down the stem), then a dot: the shine on a blown-up letter.
            let top = -1;
            for (let y = 0; y < f.h && top < 0; y++)
                for (let x = 0; x < f.w; x++) if (at(f, x, y)) top = y;
            const row = top + 1;
            const left = [...Array(f.w).keys()].find((x) => at(f, x, row + 1)) ?? 0;
            const inside = (x: number, y: number) =>
                at(f, x - 1, y) && at(f, x + 1, y) && at(f, x, y - 1) && at(f, x, y + 1);
            const glint: [number, number][] = [
                [left + 2, row],
                [left + 3, row],
                [left + 4, row],
                [left + 1, row + 1],
                [left + 1, row + 2],
                [left + 6, row],
            ];
            for (const [x, y] of glint)
                if (inside(x, y) && mine(ox + x, oy + y, li)) put(ox + x, oy + y, C['p-sh']);
        }
    }

    // 6. 3D behind the whole piece: its silhouette pushed down-right.
    const solid = (x: number, y: number) => {
        const v = get(x, y);
        return v !== 0 && v !== C['p-x1'] && v !== C['p-x2'];
    };
    const ext: [number, number, number][] = [];
    for (let k = 1; k <= o.depth; k++)
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++)
                if (
                    !get(x, y) &&
                    solid(x - k, y - k) &&
                    !(o.outline === 'box' && inBox[y * W + x])
                ) {
                    const far = o.stripes ? Math.floor((k - 1) / 2) % 2 : +(k > o.depth / 2);
                    ext.push([x, y, far ? C['p-x2'] : C['p-x1']]);
                }
    for (const [x, y, v] of ext) if (!get(x, y)) put(x, y, v);

    // 7. Drips: thin (1u) runs off the bottom edge of a letter's lower half, down through ink,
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

    // 8. Sparkles, the backdrop cloud and mist (finish.ts, as wildstyle's). The cloud goes round the
    //    outside of the word only, as the ansi bubble's does: a pocket shut in between two letters
    //    stays dark like the counters (user review 2026-12-16: one shading rule in both styles).
    const cv = { cells, W, H };
    const outside = outsideOf(cv);
    addSparkles(cv, o.sparkles, rand);
    if (o.cloud > 0) addCloud(cv, o.cloud, rand);
    keepOutside(cv, outside);
    if (o.overspray > 0) addOverspray(cv, o.overspray, rand);

    // 9. Bubble reuses the original's ramp classes (p-f0 top … p-f7 bottom, global.css), one band
    //    down: the lifted top band goes to p-f9, which the original never draws, and the two bottom
    //    bands to p-f7. Done last, so drips and the rest above saw the real bands.
    if (o.style === 'bubble')
        for (let i = 0; i < cells.length; i++) {
            const k = cells[i]! - FILL0;
            if (k >= 0 && k < BANDS) cells[i] = FILL0 + (k === 0 ? 9 : Math.min(7, k - 1));
        }

    return trim({ w: W, h: H, cells, style: o.style, look: name });
}
