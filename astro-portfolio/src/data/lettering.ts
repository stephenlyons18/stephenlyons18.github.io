/**
 * Which lettering each heading style uses (R106). This is the one switch: every title, the hero,
 * the 404, the menu's preview, the wall pieces and the social image follow it.
 *
 * `classic` is the original look, kept exactly as reviewed (bubble.ts and piece.ts; tests lock it),
 * so going back is this one line. The others are lettering v2 (src/lib/ansi/letters.ts):
 * - bubble `block`: square pixel blocks, closest to the original, with clearer letters and the cloud;
 * - bubble `round`: inflated letters, every corner rounded;
 * - wildstyle `clean`: chamfers, a swoosh in and an arrow out, two-tone, no blades;
 * - wildstyle `burner`: blades off the tops and dark break lines on the same skeleton.
 */
export interface Lettering {
    bubble: 'classic' | 'block' | 'round';
    wild: 'classic' | 'clean' | 'burner';
}

export const LETTERING: Lettering = { bubble: 'round', wild: 'clean' };
