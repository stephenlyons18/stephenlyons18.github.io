/**
 * The title font (R106; before it, an 8-row font drew the original looks, kept at the git tag
 * `lettering-original`): the skeleton under both heading styles (bubble.ts, wild.ts).
 *
 * 10 rows tall and mostly 7 wide, with 2-pixel stems and bars, so every counter and slot is at least
 * 3 pixels across (2 rows tall between bars). The original 8-row font had 2-pixel counters, which an
 * outline and an overlap close up at phone size. Ten rows also split evenly: top bar, counter, middle
 * bar, counter, bottom bar, so E, B, S and 8 balance. Corners are left square here (a few are
 * stepped where the letter needs it, like the O and S): wildstyle chamfers them at unit level.
 *
 * Letters a reader confuses are kept apart by shape, not decoration: D has square left corners and O
 * doesn't; the plain 0 is narrower than O; the I has full-width serifs; the N's diagonal is two
 * pixels wide all the way down; the G has a bar and a spur; the T is 8 wide, so its bar clears
 * the stem by 3 pixels each side (a 6-wide T reads as I once the letter in front overlaps it). Uppercase, digits, the leet `r`, and the
 * punctuation the titles use. Unknown characters draw as a space.
 */
export const GLYPH_HEIGHT = 10;

const RAW: Record<string, string> = {
    A: `..###.. .#####. ##...## ##...## ##...## ####### ####### ##...## ##...## ##...##`,
    B: `######. ####### ##...## ##...## ######. ######. ##...## ##...## ####### ######.`,
    C: `.###### ####### ##..... ##..... ##..... ##..... ##..... ##..... ####### .######`,
    D: `######. ####### ##...## ##...## ##...## ##...## ##...## ##...## ####### ######.`,
    E: `####### ####### ##..... ##..... ######. ######. ##..... ##..... ####### #######`,
    F: `####### ####### ##..... ##..... ######. ######. ##..... ##..... ##..... ##.....`,
    G: `.###### ####### ##..... ##..... ##..### ##..### ##...## ##...## ####### .######`,
    H: `##...## ##...## ##...## ##...## ####### ####### ##...## ##...## ##...## ##...##`,
    I: `###### ###### ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ###### ######`,
    J: `...#### ...#### .....## .....## .....## .....## ##...## ##...## ####### .#####.`,
    K: `##...## ##..### ##.###. #####.. ####... #####.. ##.###. ##..### ##...## ##...##`,
    L: `##.... ##.... ##.... ##.... ##.... ##.... ##.... ##.... ###### ######`,
    M: `##....## ###..### ######## ######## ##.##.## ##....## ##....## ##....## ##....## ##....##`,
    N: `##...## ###..## ###..## ####.## ##.#### ##.#### ##..### ##..### ##...## ##...##`,
    O: `.#####. ####### ##...## ##...## ##...## ##...## ##...## ##...## ####### .#####.`,
    P: `######. ####### ##...## ##...## ####### ######. ##..... ##..... ##..... ##.....`,
    Q: `.#####. ####### ##...## ##...## ##...## ##...## ##.#.## ##.#### ####### .######`,
    R: `######. ####### ##...## ##...## ####### ######. ##.###. ##..### ##...## ##...##`,
    S: `.###### ####### ##..... ##..... ######. .###### .....## .....## ####### ######.`,
    T: `######## ######## ...##... ...##... ...##... ...##... ...##... ...##... ...##... ...##...`,
    U: `##...## ##...## ##...## ##...## ##...## ##...## ##...## ##...## ####### .#####.`,
    V: `##...## ##...## ##...## ##...## ##...## ###.### .#####. .#####. ..###.. ..###..`,
    W: `##....## ##....## ##....## ##....## ##.##.## ##.##.## ######## ######## ###..### ##....##`,
    X: `##...## ##...## .##.##. .#####. ..###.. ..###.. .#####. .##.##. ##...## ##...##`,
    Y: `##...## ##...## ###.### .#####. ..###.. ..###.. ..###.. ..###.. ..###.. ..###..`,
    Z: `####### ####### ....### ...###. ..###.. .###... ###.... ##..... ####### #######`,
    // The plain 0 (titles: 404) is narrower than the O; leet words take the slashed one (ZERO_SLASHED).
    '0': `.####. ###### ##..## ##..## ##..## ##..## ##..## ##..## ###### .####.`,
    '1': `..##.. .###.. ####.. ..##.. ..##.. ..##.. ..##.. ..##.. ###### ######`,
    '2': `.#####. ####### ##...## .....## ...###. ..###.. .###... ###.... ####### #######`,
    '3': `######. ####### .....## .....## ..####. ..####. .....## .....## ####### ######.`,
    '4': `....##. ...###. ..####. .##.##. ##..##. ####### ####### ....##. ....##. ....##.`,
    '5': `####### ####### ##..... ##..... ######. ####### .....## .....## ####### ######.`,
    '6': `.#####. ######. ##..... ##..... ######. ####### ##...## ##...## ####### .#####.`,
    '7': `####### ####### .....## ....##. ...##.. ..##... ..##... ..##... ..##... ..##...`,
    '8': `.#####. ####### ##...## ##...## .#####. ####### ##...## ##...## ####### .#####.`,
    '9': `.#####. ####### ##...## ##...## ####### .###### .....## .....## .###### .#####.`,
    '-': `.... .... .... .... #### #### .... .... .... ....`,
    '.': `.. .. .. .. .. .. .. .. ## ##`,
    '!': `## ## ## ## ## ## .. .. ## ##`,
    '?': `.#####. ####### ##...## .....## ...###. ..###.. ..##... ....... ..##... ..##...`,
    "'": `## ## .# .. .. .. .. .. .. ..`,
    '+': `...... ...... ..##.. ..##.. ###### ###### ..##.. ..##.. ...... ......`,
    '/': `.....## .....## ....##. ...##.. ...##.. ..##... ..##... .##.... ##..... ##.....`,
    // The leet r (r00t, R40): an x-height letter, so it can't be read as R.
    r: `...... ...... ...... ##.##. ###### ###... ##.... ##.... ##.... ##....`,
    ' ': `... ... ... ... ... ... ... ... ... ...`,
};

/** The slashed zero for leet words (r00t, LY0NS), so they never read as O. */
const ZERO_SLASHED = `.####. ###### ##..## ##.### ##.### ###.## ###.## ##..## ###### .####.`;

export interface Glyph {
    w: number;
    /** rows[y][x]: true where the glyph is filled. */
    rows: boolean[][];
}

const parse = (s: string): Glyph => {
    const rows = s.split(' ').map((r) => [...r].map((c) => c === '#'));
    return { w: rows[0]!.length, rows };
};

export const GLYPHS: Record<string, Glyph> = Object.fromEntries(
    Object.entries(RAW).map(([ch, s]) => [ch, parse(s)]),
);
const SLASHED = parse(ZERO_SLASHED);

export function glyphFor(ch: string, slashedZero = false): Glyph {
    if (ch === '0' && slashedZero) return SLASHED;
    return GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[' ']!;
}

/** The letters a piece draws: all caps, except, for leet words, the lowercase ones the font has. */
export function pieceChars(text: string, leet = false): string[] {
    return [...text].map((c) => (leet && c !== c.toUpperCase() && GLYPHS[c] ? c : c.toUpperCase()));
}
