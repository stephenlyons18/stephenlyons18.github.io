/**
 * The canvas's view (R100): zoom and pan, as one transform on the board (translate, then scale,
 * from the top left). The board's cells never change with it; this only says where they show.
 *
 * Pure, in board px: `w` × `h` is the board (the whole canvas at zoom 1, which is also the
 * furthest out: the canvas always fills the board). `x`, `y` is where the canvas's top left
 * sits, so it runs from 0 (at the left/top edge) to w − w·z (at the right/bottom edge).
 */

export interface View {
    x: number;
    y: number;
    z: number;
}

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 8;
/** Where + and − stop: whole dots at 2× and up, so pixels stay even. */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8] as const;

export const FIT: View = { x: 0, y: 0, z: 1 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The zoom in range, and the canvas covering the board (no gap at any edge). */
export function clampView(v: View, w: number, h: number): View {
    const z = clamp(v.z, ZOOM_MIN, ZOOM_MAX);
    return { x: clamp(v.x, w - w * z, 0), y: clamp(v.y, h - h * z, 0), z };
}

/** Board point (px, py) → the canvas point under it (canvas px at zoom 1). */
export const toCanvas = (v: View, px: number, py: number): [number, number] => [
    (px - v.x) / v.z,
    (py - v.y) / v.z,
];

/** Zoom to `z`, keeping the canvas point under board point (px, py) where it is. */
export function zoomAt(v: View, z: number, px: number, py: number, w: number, h: number): View {
    const [ux, uy] = toCanvas(v, px, py);
    const nz = clamp(z, ZOOM_MIN, ZOOM_MAX);
    return clampView({ x: px - ux * nz, y: py - uy * nz, z: nz }, w, h);
}

/** Move the view by (dx, dy) board px: the canvas follows the hand (dragging right shows the left). */
export const panBy = (v: View, dx: number, dy: number, w: number, h: number): View =>
    clampView({ x: v.x + dx, y: v.y + dy, z: v.z }, w, h);

/** Put canvas point (ux, uy) in the middle of the board, as far as the edges allow. */
export const centerOn = (v: View, ux: number, uy: number, w: number, h: number): View =>
    clampView({ x: w / 2 - ux * v.z, y: h / 2 - uy * v.z, z: v.z }, w, h);

/**
 * The part of the canvas the board shows, in canvas px: what the map's frame outlines.
 */
export function visible(
    v: View,
    w: number,
    h: number,
): { x: number; y: number; w: number; h: number } {
    // `|| 0`: no −0 at the top left.
    return { x: -v.x / v.z || 0, y: -v.y / v.z || 0, w: w / v.z, h: h / v.z };
}

/** The next zoom stop in or out (dir 1 or −1) from `z`, which may sit between stops (a pinch). */
export function stepZoom(z: number, dir: 1 | -1): number {
    const eps = 1e-3;
    if (dir > 0) return ZOOM_STEPS.find((s) => s > z + eps) ?? ZOOM_MAX;
    return [...ZOOM_STEPS].reverse().find((s) => s < z - eps) ?? ZOOM_MIN;
}

/** A wheel notch (100 px of scroll) zooms by this much; a trackpad's small steps, smoothly less. */
export const WHEEL_NOTCH = 1.2;
/** Most scroll one wheel event counts (a fast flick or a page-sized step is still a few notches). */
const WHEEL_MAX = 300;

/**
 * The scroll wheel (R104): `dy` px of scroll → a zoom, toward the pointer. Up (negative) zooms in,
 * exponential, so a notch up and a notch down cancel out and every notch feels the same at any zoom.
 */
export function wheelZoom(z: number, dy: number): number {
    const d = clamp(dy, -WHEEL_MAX, WHEEL_MAX);
    return clamp(z * WHEEL_NOTCH ** (-d / 100), ZOOM_MIN, ZOOM_MAX);
}

/** The slider runs 0–100 on a log scale, so each doubling is the same distance. */
export const sliderToZoom = (t: number) =>
    ZOOM_MIN * (ZOOM_MAX / ZOOM_MIN) ** (clamp(t, 0, 100) / 100);
export const zoomToSlider = (z: number) =>
    (Math.log(clamp(z, ZOOM_MIN, ZOOM_MAX) / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN)) * 100;

/** Two fingers: the zoom follows their spread, and the canvas point between them stays between them. */
export function pinch(
    start: View,
    from: { cx: number; cy: number; d: number },
    to: { cx: number; cy: number; d: number },
    w: number,
    h: number,
): View {
    const [ux, uy] = toCanvas(start, from.cx, from.cy);
    const z = clamp((start.z * to.d) / Math.max(1, from.d), ZOOM_MIN, ZOOM_MAX);
    return clampView({ x: to.cx - ux * z, y: to.cy - uy * z, z }, w, h);
}

/** The zoom as people say it: 100%, 150%, 800%. */
export const zoomLabel = (z: number) => `${Math.round(z * 100)}%`;
