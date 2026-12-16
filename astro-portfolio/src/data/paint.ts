/**
 * Spray paint (R53): the options in the paint menu (PaintKit.astro) and their defaults. paint.ts
 * reads them at runtime and src/lib/paint/ draws with them; one source, so the menu, the engine and
 * the tests never disagree.
 */

/**
 * Caps (R76): the common graffiti cap styles, from a fine needle to a jumbo fat cap. `cm` is the
 * real line width range the cap sprays, from close to far; on the
 * page one centimetre is one cell of radius (a 1 cm line is two cells, ~12px, wide). Block is the
 * site's own square pixel pen, sized in cells.
 */
export type CapId =
    'needle' | 'skinny' | 'soft' | 'fat' | 'jumbo' | 'chisel' | 'splatter' | 'block';
export interface CapInfo {
    id: CapId;
    label: string;
    desc: string;
    /** Line width range, close to far (cm; Block: cells a side). */
    cm: readonly [number, number];
}
export const CAPS: CapInfo[] = [
    {
        id: 'needle',
        label: 'Needle',
        desc: 'Needle cap: the finest hard line, for details.',
        cm: [0.4, 1.5],
    },
    {
        id: 'skinny',
        label: 'Skinny',
        desc: 'Skinny cap: a crisp line for outlines and tags.',
        cm: [1, 4],
    },
    {
        id: 'soft',
        label: 'Soft',
        desc: 'Soft cap: round, with a soft dithered edge.',
        cm: [3, 10],
    },
    {
        id: 'fat',
        label: 'Fat',
        desc: 'Fat cap: an even, clean fill with a short edge.',
        cm: [2, 6],
    },
    {
        id: 'jumbo',
        label: 'Jumbo',
        desc: 'Jumbo fat cap: huge output and misty overspray for big fills.',
        cm: [5, 24],
    },
    {
        id: 'chisel',
        label: 'Chisel',
        desc: 'Chisel cap: a flat slot, thick or thin with the stroke. Turn the nib with the dial.',
        cm: [1.5, 8],
    },
    {
        id: 'splatter',
        label: 'Splatter',
        desc: 'A spitting cap: flicks and speckles.',
        cm: [2, 12],
    },
    { id: 'block', label: 'Block', desc: 'A square pixel pen with solid █ cells.', cm: [1, 8] },
];
/**
 * Drips: how much wet paint a cell holds before it sags into a run (in coats; one coat is a solid
 * █ cell). Lower means runnier. Some leaves room to hold the can until the colour is full (R105)
 * before it runs; Lots runs almost at once.
 */
export type DripsId = 'off' | 'some' | 'lots';
export const DRIPS: { id: DripsId; label: string; threshold: number }[] = [
    { id: 'off', label: 'Off', threshold: Infinity },
    { id: 'some', label: 'Some', threshold: 3 },
    { id: 'lots', label: 'Lots', threshold: 1.3 },
];

/**
 * Flow (R77): how runny the paint is. Thin paint runs faster and costs less per row of stem, so its
 * runs go further; thick paint creeps and stops short.
 */
export type FlowId = 'thick' | 'normal' | 'thin';
export const FLOWS: { id: FlowId; label: string; speed: number; stem: number }[] = [
    { id: 'thick', label: 'Thick', speed: 0.65, stem: 1.4 },
    { id: 'normal', label: 'Normal', speed: 1, stem: 1 },
    { id: 'thin', label: 'Thin', speed: 1.45, stem: 0.65 },
];

/**
 * Width (R76): a step within the cap's own range, like how far the can is from the wall. Farther is
 * wider, lighter and mistier; closer is tighter and heavier (and drips sooner).
 */
export const SIZE = { min: 1, max: 10, default: 2 } as const;

/** How far along the width range a step is: 0 (closest) .. 1 (farthest). */
export const farOf = (step: number) => (step - SIZE.min) / (SIZE.max - SIZE.min);

/** The spray radius in cells for a cap at a width step (geometric across the cap's range). */
export function capRadius(id: CapId, step: number): number {
    const [lo, hi] = CAPS.find((c) => c.id === id)!.cm;
    const r = lo * Math.pow(hi / lo, farOf(step));
    return id === 'block' ? Math.round(r) : r;
}

/** What the width readout says: the line the cap makes at this step. */
export function widthLabel(id: CapId, step: number): string {
    const r = capRadius(id, step);
    if (id === 'block') return `${r} × ${r} cells`;
    return `${r < 2 ? r.toFixed(1) : Math.round(r)} cm line`;
}

/**
 * Theme colours: live CSS tokens, so they follow the colour theme the visitor picked (the first is
 * the default). A custom colour (the wheel or a hex) is stored as its hex instead.
 */
export const PAINT_TOKENS: { token: string; label: string }[] = [
    { token: '--title-hi', label: 'Theme' },
    { token: '--title-top', label: 'Theme light' },
    { token: '--title-mid', label: 'Theme mid' },
    { token: '--title-lo', label: 'Theme deep' },
    { token: '--accent', label: 'Accent' },
    { token: '--title-cut', label: 'Cut' },
    { token: '--white', label: 'White' },
    { token: '--title-ink', label: 'Ink' },
];

export interface PaintSettings {
    /** A token from PAINT_TOKENS, or a custom `#rrggbb`. */
    color: string;
    cap: CapId;
    size: number;
    drips: DripsId;
    flow: FlowId;
    /** Off: paint fades away a moment after it lands. On: it stays for the visit. */
    keep: boolean;
    /** The chisel's nib, degrees counter-clockwise from horizontal (R101): 0–179, 45 is /. */
    angle: number;
}
export const PAINT_DEFAULTS: PaintSettings = {
    color: '--title-hi',
    cap: 'soft',
    size: SIZE.default,
    drips: 'some',
    flow: 'normal',
    keep: false,
    angle: 45,
};

/** localStorage: the settings, and whether the Shift + scroll tip has done its job. */
export const PAINT_KEY = 'sl-paint';
export const PAINT_TIP_KEY = 'sl-paint-tip';
/** sessionStorage prefix for kept paint, one entry per page path. */
export const PAINT_ART_KEY = 'sl-paint-art:';

/** Settings from storage, with anything unknown or out of range back at its default. */
export function readSettings(raw: string | null): PaintSettings {
    let v: Partial<Record<keyof PaintSettings, unknown>> = {};
    try {
        const parsed: unknown = JSON.parse(raw ?? '{}');
        if (parsed && typeof parsed === 'object') v = parsed;
    } catch {
        /* corrupt: defaults */
    }
    const d = PAINT_DEFAULTS;
    const color =
        typeof v.color === 'string' &&
        (PAINT_TOKENS.some((t) => t.token === v.color) || /^#[0-9a-f]{6}$/i.test(v.color))
            ? v.color
            : d.color;
    const size =
        typeof v.size === 'number' && Number.isFinite(v.size)
            ? Math.round(Math.min(SIZE.max, Math.max(SIZE.min, v.size)))
            : d.size;
    return {
        color,
        cap: CAPS.some((c) => c.id === v.cap) ? (v.cap as CapId) : d.cap,
        size,
        drips: DRIPS.some((x) => x.id === v.drips) ? (v.drips as DripsId) : d.drips,
        flow: FLOWS.some((x) => x.id === v.flow) ? (v.flow as FlowId) : d.flow,
        keep: typeof v.keep === 'boolean' ? v.keep : d.keep,
        angle:
            typeof v.angle === 'number' && Number.isFinite(v.angle)
                ? ((Math.round(v.angle) % 180) + 180) % 180
                : d.angle,
    };
}
