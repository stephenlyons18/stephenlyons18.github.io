/**
 * Pixel icons (R117): drawn as bitmaps, one `#` per pixel, and turned into one SVG path at build time.
 * Used by the contact links (PixelIcon.astro) and the tab icon (src/pages/favicon.svg.ts), so the
 * site needs no emoji, which look different on every device.
 */
export const PIXEL_ICONS = {
    mail: [
        '###########',
        '#.........#',
        '##.......##',
        '#.#.....#.#',
        '#..#...#..#',
        '#...#.#...#',
        '#....#....#',
        '#.........#',
        '###########',
    ],
    web: [
        '...#####...',
        '..#..#..#..',
        '.#..#.#..#.',
        '###########',
        '#..#...#..#',
        '#..#...#..#',
        '###########',
        '.#..#.#..#.',
        '..#..#..#..',
        '...#####...',
    ],
    pin: [
        '...#####...',
        '..#######..',
        '.###...###.',
        '.##.....##.',
        '.###...###.',
        '..#######..',
        '...#####...',
        '....###....',
        '.....#.....',
    ],
    code: [
        '..#.....#..',
        '.#...#...#.',
        '#....#....#',
        '#...#.....#',
        '.#..#....#.',
        '..#.....#..',
    ],
    work: [
        '....###....',
        '....#.#....',
        '###########',
        '#.........#',
        '#.........#',
        '#####.#####',
        '#.........#',
        '#.........#',
        '###########',
    ],
} as const satisfies Record<string, readonly string[]>;

export type PixelIconName = keyof typeof PIXEL_ICONS;

/** The bitmap as an SVG path, one rectangle per run of pixels, offset by (dx, dy). */
export function bitmapPath(rows: readonly string[], dx = 0, dy = 0): string {
    return rows
        .flatMap((row, y) =>
            [...row.matchAll(/#+/g)].map((m) => {
                const n = m[0].length;
                return `M${m.index + dx} ${y + dy}h${n}v1h-${n}z`;
            }),
        )
        .join('');
}
