import { describe, expect, test } from 'vitest';
import {
    FIT,
    ZOOM_MAX,
    ZOOM_STEPS,
    centerOn,
    clampView,
    panBy,
    pinch,
    sliderToZoom,
    stepZoom,
    toCanvas,
    visible,
    wheelZoom,
    WHEEL_NOTCH,
    zoomAt,
    zoomLabel,
    zoomToSlider,
} from '../lib/canvas/view';

const W = 800;
const H = 500;

describe('canvas view: zoom and pan (R100)', () => {
    test('clamp: the zoom stays 1–8 and the canvas always covers the board', () => {
        expect(clampView({ x: 50, y: 50, z: 0.5 }, W, H)).toEqual(FIT);
        expect(clampView({ x: 0, y: 0, z: 20 }, W, H).z).toBe(ZOOM_MAX);
        // At 2× the canvas is 1600 × 1000: it can sit from 0 to −800 across and 0 to −500 down.
        expect(clampView({ x: -5000, y: -5000, z: 2 }, W, H)).toEqual({ x: -800, y: -500, z: 2 });
        expect(clampView({ x: 30, y: 30, z: 2 }, W, H)).toEqual({ x: 0, y: 0, z: 2 });
    });

    test('zoom about a point keeps the canvas point under it in place', () => {
        for (const [px, py] of [
            [100, 80],
            [400, 250],
            [700, 420],
        ] as const) {
            const before = toCanvas(FIT, px, py);
            const v = zoomAt(FIT, 3, px, py, W, H);
            const after = toCanvas(v, px, py);
            expect(after[0]).toBeCloseTo(before[0], 9);
            expect(after[1]).toBeCloseTo(before[1], 9);
            // And back out: fit again.
            expect(zoomAt(v, 1, px, py, W, H)).toEqual(FIT);
        }
        // At a corner the edge wins: zooming at the top left keeps (0, 0) there.
        expect(zoomAt(FIT, 4, 0, 0, W, H)).toEqual({ x: 0, y: 0, z: 4 });
    });

    test('pan follows the hand, stops at the edges, and does nothing at fit', () => {
        const v = zoomAt(FIT, 2, 400, 250, W, H);
        expect(panBy(v, 100, 0, W, H).x).toBe(v.x + 100);
        expect(panBy(v, 10_000, 10_000, W, H)).toEqual({ x: 0, y: 0, z: 2 });
        expect(panBy(FIT, 200, -200, W, H)).toEqual(FIT);
    });

    test('centre on a point, and the visible part of the canvas', () => {
        const v = centerOn({ x: 0, y: 0, z: 4 }, 400, 250, W, H);
        const r = visible(v, W, H);
        expect(r.x + r.w / 2).toBeCloseTo(400, 9);
        expect(r.y + r.h / 2).toBeCloseTo(250, 9);
        expect([r.w, r.h]).toEqual([200, 125]);
        // Near an edge it goes as far as it can.
        expect(visible(centerOn(v, 0, 0, W, H), W, H)).toMatchObject({ x: 0, y: 0 });
        expect(visible(FIT, W, H)).toEqual({ x: 0, y: 0, w: W, h: H });
    });

    test('steps: + and − walk the stops, from between stops too, and stop at the ends', () => {
        expect(stepZoom(1, 1)).toBe(1.5);
        expect(stepZoom(1.5, 1)).toBe(2);
        expect(stepZoom(2.4, 1)).toBe(3);
        expect(stepZoom(2.4, -1)).toBe(2);
        expect(stepZoom(8, 1)).toBe(8);
        expect(stepZoom(1, -1)).toBe(1);
        expect([...ZOOM_STEPS].sort((a, b) => a - b)).toEqual([...ZOOM_STEPS]);
    });

    test('the slider is logarithmic: each doubling the same distance, round trips', () => {
        expect(sliderToZoom(0)).toBe(1);
        expect(sliderToZoom(100)).toBeCloseTo(8, 9);
        expect(zoomToSlider(2)).toBeCloseTo(100 / 3, 9);
        expect(zoomToSlider(4)).toBeCloseTo(200 / 3, 9);
        for (const z of [1, 1.5, 2.7, 8]) expect(sliderToZoom(zoomToSlider(z))).toBeCloseTo(z, 9);
        expect(zoomLabel(1.5)).toBe('150%');
    });

    test('pinch: the spread sets the zoom and the point between the fingers stays put', () => {
        const from = { cx: 300, cy: 200, d: 100 };
        const v = pinch(FIT, from, { cx: 300, cy: 200, d: 250 }, W, H);
        expect(v.z).toBeCloseTo(2.5, 9);
        const u = toCanvas(v, 300, 200);
        expect(u[0]).toBeCloseTo(300, 9);
        expect(u[1]).toBeCloseTo(200, 9);
        // Both fingers moving together pans.
        const moved = pinch(v, from, { cx: 260, cy: 180, d: 100 }, W, H);
        expect(moved.z).toBeCloseTo(v.z, 9);
        expect(moved.x - v.x).toBeCloseTo(-40, 9);
        // A pinch can't go past the ends.
        expect(pinch(FIT, from, { ...from, d: 10 }, W, H)).toEqual(FIT);
    });

    test('the wheel (R104): a notch up zooms in, one down undoes it, a flick is a few notches', () => {
        expect(wheelZoom(1, -100)).toBeCloseTo(WHEEL_NOTCH, 6);
        expect(wheelZoom(wheelZoom(2, -100), 100)).toBeCloseTo(2, 6);
        // Small trackpad steps add up to the same as one notch.
        let z = 2;
        for (let i = 0; i < 25; i++) z = wheelZoom(z, -4);
        expect(z).toBeCloseTo(2 * WHEEL_NOTCH, 6);
        expect(wheelZoom(1, 100)).toBe(1);
        expect(wheelZoom(8, -100)).toBe(ZOOM_MAX);
        expect(wheelZoom(2, -100000)).toBeCloseTo(2 * WHEEL_NOTCH ** 3, 6);
    });
});
