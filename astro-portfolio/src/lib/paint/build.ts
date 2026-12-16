/**
 * Paint build-up (R103). Holding the can on an area lays more paint there, and its colour gets
 * deeper and richer, up to a limit: a quick pass and a long hold don't end up the same pixel value.
 *
 * Each cell keeps its build, 0–1, grown from the paint mass sprayed onto it (the wet load, so a
 * fine speckle builds slowly and a hold quickly; a porous wall drinks paint and builds slower
 * still), at the cap's own rate: a tight jet lands rich, a wide mist light, a pen opaque at once. It shows as one of three shades, so it stays pixel art: a light coat, a second coat,
 * and full build, which is the colour picked. A thin coat has less chroma and is a little darker,
 * as a film of paint over a dark wall looks with the wall showing through. Drip runs are thick
 * paint, so they're at full build. Pure: no DOM.
 */

/**
 * Build per wet coat sprayed onto a cell, × the cap's own rate (`Cap.build`, R105). The default cap
 * held still reaches full build in about a quarter of a second on a smooth wall and under half a
 * second on brick, well before it runs on Some; one pass at an ordinary speed stays a light coat,
 * a slow one makes a second coat.
 */
export const BUILD_GAIN = 0.85;
/** Shades of build: light coat, second coat, full. */
export const TIERS = 3;
export const FULL_TIER = TIERS - 1;
/** Where a shade starts: a cell is at its second coat from 0.4, at full build at 1. */
const TIER_AT = [0, 0.4, 1] as const;

/** Build (0–1) → shade (0 light coat … FULL_TIER the colour picked). */
export function tierOf(build: number): number {
    if (build >= TIER_AT[2]) return 2;
    return build >= TIER_AT[1] ? 1 : 0;
}

/** The build a shade stands for (kept paint stores the shade, and comes back at it). */
export const tierBuild = (tier: number) => TIER_AT[Math.min(FULL_TIER, Math.max(0, tier))]!;

/** Each shade's chroma and lightness, × the colour picked's (OKLCH). */
export const SHADES = [
    { c: 0.68, l: 0.86 },
    { c: 0.84, l: 0.93 },
    { c: 1, l: 1 },
] as const;

// sRGB ↔ OKLab (Björn Ottosson's matrices).
const toLinear = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function toOklab(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    const r = toLinear(n >> 16);
    const g = toLinear((n >> 8) & 255);
    const b = toLinear(n & 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

/** OKLab → linear sRGB (may fall outside 0–1: out of gamut). */
function toLinearRgb(L: number, a: number, b: number): [number, number, number] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, v)))) * 255);

/** A `#rrggbb` colour's shades of build, light coat first; the last is the colour itself. */
export function buildShades(hex: string): string[] {
    const [L, a, b] = toOklab(hex);
    return SHADES.map(({ c, l }, t) => {
        if (t === FULL_TIER) return hex;
        // Less chroma at a lower lightness can leave the gamut (a vivid hue): pull chroma in more.
        let k = c;
        for (let i = 0; i < 24 && !inGamut(toLinearRgb(L * l, a * k, b * k)); i++) k *= 0.95;
        const rgb = toLinearRgb(L * l, a * k, b * k);
        return '#' + rgb.map((v) => byte(v).toString(16).padStart(2, '0')).join('');
    });
}
