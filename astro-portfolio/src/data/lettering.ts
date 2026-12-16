/**
 * Which lettering each heading style uses (R106). This is the one switch: every title, the hero,
 * the 404, the menu's preview, the wall pieces and the social image follow it.
 *
 * `classic` is the original look, kept exactly as reviewed (bubble.ts and piece.ts; tests lock it),
 * so going back is this one line. The others are lettering v2 (src/lib/ansi/letters.ts):
 * - bubble `ansi` (bubble.ts, the site's pick): the original generator itself (its 2-cell pixel
 *   blocks, notched corners, white outline, no ink line) made legible: the clearer 10-row font, room
 *   between letters with the front one's outline over the next and its 3D cast onto it, and
 *   wildstyle's cloud round the outside only, so every letter's counters are the same dark;
 * - bubble `block`: square pixel blocks, closest to the original, with clearer letters and the cloud;
 * - bubble `round`: inflated letters, every corner rounded;
 * - wildstyle `clean`: chamfers, a swoosh in and an arrow out, two-tone, no blades;
 * - wildstyle `burner`: blades off the tops and dark break lines on the same skeleton.
 */
export interface Lettering {
    bubble: 'classic' | 'ansi' | 'block' | 'round';
    wild: 'classic' | 'clean' | 'burner';
}

export const LETTERING: Lettering = { bubble: 'ansi', wild: 'clean' };
