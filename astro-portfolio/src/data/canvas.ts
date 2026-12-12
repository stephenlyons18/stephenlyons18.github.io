/**
 * Canvas mode (R92–R94): the graffiti spots a visitor can paint on, their options and their
 * physics. One source for the generators (src/lib/canvas/), the canvas UI and the tests.
 *
 * Spots are the places graffiti has always been painted (research in docs/ART_DIRECTION.md, Canvas):
 * brick walls, poured concrete, freight boxcars, subway cars, concrete storm channels and roll-down
 * shop gates. Each is drawn in the site's ANSI dither and coloured by the theme.
 */

export type SurfaceId = 'brick' | 'concrete' | 'boxcar' | 'subway' | 'channel' | 'gate';

export interface SurfaceInfo {
    id: SurfaceId;
    label: string;
    desc: string;
    /**
     * Share of the wet load the surface soaks up (0–1). Porous brick and concrete drink paint, so
     * it drips less; painted or bare steel takes none, so runs come sooner.
     */
    absorb: number;
    /** Drip speed × on this surface: smooth steel lets runs slide; rough masonry catches them. */
    slip: number;
    /** Gravity along the surface (1 = a vertical wall). A sloped channel wall runs slower. */
    slope: number;
}

export const SURFACES: SurfaceInfo[] = [
    {
        id: 'brick',
        label: 'Brick wall',
        desc: 'The classic: running bond, recessed mortar, chipped and buffed bricks.',
        absorb: 0.35,
        slip: 0.85,
        slope: 1,
    },
    {
        id: 'concrete',
        label: 'Concrete',
        desc: 'A retaining wall poured in lifts: tie holes, cracks, spalls and stains.',
        absorb: 0.45,
        slip: 0.8,
        slope: 1,
    },
    {
        id: 'boxcar',
        label: 'Boxcar',
        desc: 'A freight boxcar in the yard: ribbed sides, a sliding door, stencils, ladders.',
        absorb: 0.05,
        slip: 1.1,
        slope: 1,
    },
    {
        id: 'subway',
        label: 'Subway car',
        desc: 'A stainless subway car in the yard at night: where the old writers painted.',
        absorb: 0,
        slip: 1.2,
        slope: 1,
    },
    {
        id: 'channel',
        label: 'Storm channel',
        desc: 'A concrete flood channel: a sloped wall, an outfall pipe, a trickle of water.',
        absorb: 0.4,
        slip: 0.85,
        // A trapezoidal channel's wall leans back about 45°: gravity along it is sin 45° ≈ 0.7.
        slope: 0.7,
    },
    {
        id: 'gate',
        label: 'Roll-down gate',
        desc: 'Storefront shutters after closing: steel slats, guide rails, a lock bar.',
        absorb: 0.05,
        slip: 1.1,
        slope: 1,
    },
];

/** How beaten up the spot is: more cracks, rust, stains, buff patches and missing bits. */
export type WearId = 'fresh' | 'worn' | 'wrecked';
export const WEARS: { id: WearId; label: string; level: 0 | 1 | 2 }[] = [
    { id: 'fresh', label: 'Fresh', level: 0 },
    { id: 'worn', label: 'Worn', level: 1 },
    { id: 'wrecked', label: 'Wrecked', level: 2 },
];

/**
 * Colour slots a surface is drawn in: each is a theme token mixed into `--bg-primary` at `mix`, the
 * way the site's own brick wall is the theme's `--ui*` colours over the navy wall. A theme change
 * re-resolves them. Ids are indices into SLOT_TOKENS.
 */
export const SLOT = {
    bg: 0,
    body: 1,
    face: 2,
    faceLo: 3,
    line: 4,
    chip: 5,
    rust: 6,
    ink: 7,
    glint: 8,
    water: 9,
    deep: 10,
    sunHi: 11,
    sunMid: 12,
    sunLo: 13,
    haze: 14,
} as const;
export type Slot = (typeof SLOT)[keyof typeof SLOT];

export const SLOT_TOKENS: { token: string; mix: number }[] = [
    { token: '--bg-primary', mix: 1 }, // bg: the wall itself
    { token: '--bg-elevated', mix: 0.85 }, // body: a lighter ground (panels, buff paint)
    { token: '--ui', mix: 0.34 }, // face: brick faces, car paint
    { token: '--ui', mix: 0.18 }, // faceLo: the same, weathered
    { token: '--ui-3', mix: 0.3 }, // line: mortar, joints, rails
    { token: '--ui-2', mix: 0.36 }, // chip: chips, rivets, aggregate
    { token: '--title-x1', mix: 0.5 }, // rust
    { token: '--title-ink', mix: 1 }, // ink: cracks, holes, gaps
    { token: '--white', mix: 0.42 }, // glint: highlights, edges catching light
    { token: '--ui-2', mix: 0.6 }, // water
    { token: '--title-x2', mix: 0.6 }, // deep: shadows, glass, grime
    // The synthwave sunset over the yard (R97). Only some themes set these (canvas.css); where a
    // theme doesn't, the canvas draws no sun.
    { token: '--sun-top', mix: 0.92 }, // sunHi
    { token: '--sun-mid', mix: 0.9 }, // sunMid
    { token: '--sun-bottom', mix: 0.85 }, // sunLo
    { token: '--sun-haze', mix: 0.34 }, // haze: the glow low in the sky
];

/** What the canvas remembers (localStorage): the spot, its wear, and each spot's variant seed. */
export interface CanvasSettings {
    surface: SurfaceId;
    wear: WearId;
    seeds: Partial<Record<SurfaceId, number>>;
    /** Keep paint: on by default on a canvas (the page's paint fades by default). */
    keep: boolean;
}
export const CANVAS_DEFAULTS: CanvasSettings = {
    surface: 'brick',
    wear: 'worn',
    seeds: {},
    keep: true,
};
export const CANVAS_KEY = 'sl-canvas';
/** localStorage prefix for canvas art, one entry per spot: canvas paint is kept by default. */
export const CANVAS_ART_KEY = 'sl-canvas-art:';

/** Settings from storage, anything unknown back at its default. */
export function readCanvasSettings(raw: string | null): CanvasSettings {
    let v: Record<string, unknown> = {};
    try {
        const parsed: unknown = JSON.parse(raw ?? '{}');
        if (parsed && typeof parsed === 'object') v = parsed as Record<string, unknown>;
    } catch {
        /* corrupt: defaults */
    }
    const d = CANVAS_DEFAULTS;
    const seeds: Partial<Record<SurfaceId, number>> = {};
    if (v.seeds && typeof v.seeds === 'object')
        for (const s of SURFACES) {
            const n = (v.seeds as Record<string, unknown>)[s.id];
            if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 2 ** 32)
                seeds[s.id] = n;
        }
    return {
        surface: SURFACES.some((s) => s.id === v.surface) ? (v.surface as SurfaceId) : d.surface,
        wear: WEARS.some((w) => w.id === v.wear) ? (v.wear as WearId) : d.wear,
        seeds,
        keep: typeof v.keep === 'boolean' ? v.keep : d.keep,
    };
}
