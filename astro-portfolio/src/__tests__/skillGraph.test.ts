import { describe, expect, test } from 'vitest';
import { skills, type Skill } from '../data/skills';
import { countOverlaps, fitScale, relaxOverlaps } from '../lib/graphLayout';
import {
    MAX_ZOOM,
    MIN_ZOOM,
    centredOn,
    nodeAt,
    nodeBounds,
    toScreen,
    toSim,
    zoomAt,
} from '../lib/skillGraph/camera';
import { LABEL_MIN_SCALE, drawGraph, type GraphFrame } from '../lib/skillGraph/draw';
import {
    CATEGORY_ORDER,
    ZOOM_ZONE,
    adjacency,
    clusterOffsets,
    graphLinks,
    hexToRgba,
    initialNodes,
    layoutParams,
    weightToRadius,
    type GraphNode,
} from '../lib/skillGraph/model';
import { SETTLE_TICKS, createSimulation } from '../lib/skillGraph/simulation';

const skill = (name: string, connections: string[] = [], weight = 5): Skill =>
    ({ name, category: 'languages', weight, connections }) as Skill;
const node = (id: string, x: number, y: number, r = 10): GraphNode => ({
    id,
    skill: skill(id),
    r,
    labelHalfW: 20,
    x,
    y,
});

describe('skill graph model (src/lib/skillGraph/model.ts)', () => {
    test('weightToRadius maps 1..10 onto min..max and clamps outside it', () => {
        expect(weightToRadius(1, 8, 22)).toBe(8);
        expect(weightToRadius(10, 8, 22)).toBe(22);
        expect(weightToRadius(5.5, 8, 22)).toBe(15);
        expect(weightToRadius(0, 8, 22)).toBe(8);
        expect(weightToRadius(99, 8, 22)).toBe(22);
    });

    test('hexToRgba', () => {
        expect(hexToRgba('#ff3d9a', 0.5)).toBe('rgba(255,61,154,0.5)');
    });

    test('adjacency is symmetric and ignores self-links', () => {
        const adj = adjacency([skill('a', ['b', 'a']), skill('b'), skill('c', ['a'])]);
        expect([...adj.get('a')!].sort()).toEqual(['b', 'c']);
        expect([...adj.get('b')!]).toEqual(['a']);
        expect([...adj.get('c')!]).toEqual(['a']);
        for (const [a, ns] of adjacency(skills))
            for (const b of ns) expect(adjacency(skills).get(b)!.has(a)).toBe(true);
    });

    test('graphLinks lists each connected pair once', () => {
        const nodes = ['a', 'b', 'c'].map((id) => node(id, 0, 0));
        const links = graphLinks(nodes, adjacency([skill('a', ['b', 'c']), skill('b', ['a'])]));
        expect(links.map((l) => `${l.source.id}-${l.target.id}`).sort()).toEqual(['a-b', 'a-c']);
    });

    test('every category gets its own cluster direction, bigger categories sit further out', () => {
        const off = clusterOffsets(skills);
        const angles = CATEGORY_ORDER.map((c) => Math.atan2(off[c][1], off[c][0]));
        expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(CATEGORY_ORDER.length);
        const count = (c: string) => skills.filter((s) => s.category === c).length;
        const r = (c: (typeof CATEGORY_ORDER)[number]) => Math.hypot(...off[c]);
        const [small, big] = [...CATEGORY_ORDER].sort((a, b) => count(a) - count(b));
        expect(r(big!)).toBeGreaterThan(r(small!));
    });

    test('layoutParams eases between phone and desktop sizes', () => {
        const phone = layoutParams(375);
        const desk = layoutParams(1200);
        const mid = layoutParams(800);
        expect(phone.mobile).toBe(true);
        expect(desk.mobile).toBe(false);
        expect(layoutParams(320)).toEqual(phone); // clamped below 375
        expect(mid.labelPx).toBeGreaterThan(phone.labelPx);
        expect(mid.labelPx).toBeLessThan(desk.labelPx);
        expect([phone.labelPx, desk.labelPx]).toEqual([11, 13]);
    });

    test('initialNodes is deterministic (seeded jitter)', () => {
        const p = layoutParams(1200);
        const a = initialNodes(skills, 1200, 700, p, clusterOffsets(skills));
        const b = initialNodes(skills, 1200, 700, p, clusterOffsets(skills));
        expect(a.map((n) => [n.x, n.y])).toEqual(b.map((n) => [n.x, n.y]));
        expect(a).toHaveLength(skills.length);
    });
});

describe('skill graph camera (src/lib/skillGraph/camera.ts)', () => {
    const cam = { x: 40, y: -20, scale: 2 };

    test('toSim and toScreen are inverses', () => {
        const [sx, sy] = toSim(cam, 300, 150);
        expect(toScreen(cam, sx, sy)).toEqual([300, 150]);
    });

    test('zoomAt keeps the point under the cursor still, within MIN..MAX', () => {
        const before = toSim(cam, 300, 150);
        const z = zoomAt(cam, 300, 150, 1.5);
        expect(z.scale).toBe(3);
        const after = toSim(z, 300, 150);
        expect(after[0]).toBeCloseTo(before[0]);
        expect(after[1]).toBeCloseTo(before[1]);
        expect(zoomAt(cam, 0, 0, 100).scale).toBe(MAX_ZOOM);
        expect(zoomAt(cam, 0, 0, 0.0001).scale).toBe(MIN_ZOOM);
        expect(cam).toEqual({ x: 40, y: -20, scale: 2 }); // not mutated
    });

    test('nodeAt hits the topmost node, with a 16px minimum target', () => {
        const nodes = [node('under', 100, 100, 30), node('over', 110, 100, 30)];
        const id = { x: 0, y: 0, scale: 1 };
        expect(nodeAt(nodes, id, 112, 100)?.id).toBe('over');
        expect(nodeAt(nodes, id, 500, 500)).toBeNull();
        const tiny = [node('tiny', 0, 0, 2)];
        expect(nodeAt(tiny, id, 15, 0)?.id).toBe('tiny'); // 16px screen target
        expect(nodeAt(tiny, id, 17, 0)).toBeNull();
    });

    test('centredOn and nodeBounds', () => {
        expect(centredOn(50, 30, 400, 200, 1.5)).toEqual({ x: 150, y: 70, scale: 1.5 });
        expect(nodeBounds([node('a', -5, 2), node('b', 7, -3)])).toEqual({
            minX: -5,
            minY: -3,
            maxX: 7,
            maxY: 2,
        });
    });
});

describe('skill graph layout (simulation + relax), the real data', () => {
    // The canvas sizes the e2e devices really get (desktop and laptop: 766 × 700; a 390 × 844 phone:
    // the container's 356.797 wide, and 1.05 × the viewport tall).
    for (const [w, h] of [
        [766, 700],
        [356.797, 886],
    ] as const) {
        test(`${w}×${h}: settles with no label overlaps at the scale it opens at`, () => {
            const p = layoutParams(w);
            const off = clusterOffsets(skills);
            const nodes = initialNodes(skills, w, h, p, off);
            const sim = createSimulation(nodes, graphLinks(nodes, adjacency(skills)), p, w, h, off);
            for (let i = 0; i < SETTLE_TICKS; i++) sim.tick();
            relaxOverlaps(nodes, p.labelPx, w, h, { avoid: ZOOM_ZONE(w) });
            const fit = fitScale(nodes, p.labelPx, w, h, {
                minScale: MIN_ZOOM,
                maxScale: 1.25,
            }).scale;
            // As the component does: phones never shrink below scale 1 (readable labels, pan to see more).
            const scale = p.mobile ? Math.max(fit, 1) : fit;
            expect(countOverlaps(nodes, p.labelPx, scale)).toBe(0);
            for (const n of nodes) expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
        });
    }
});

describe('skill graph drawing (src/lib/skillGraph/draw.ts)', () => {
    /** Records what drawGraph asks of a canvas. */
    function recorder() {
        const calls: string[] = [];
        const ctx = new Proxy(
            {},
            {
                get: (_t, k) =>
                    k === 'createLinearGradient'
                        ? () => ({ addColorStop: () => {} })
                        : (...a: unknown[]) => calls.push(`${String(k)}(${a.join(',')})`),
                set: (_t, k, v) => (calls.push(`${String(k)}=${v}`), true),
            },
        ) as unknown as CanvasRenderingContext2D;
        return { ctx, calls };
    }
    const nodes = [node('a', 0, 0), node('b', 50, 0)];
    nodes[1]!.skill = { ...nodes[1]!.skill, category: 'cloud' };
    const frame = (o: Partial<GraphFrame>): GraphFrame => ({
        dpr: 1,
        cam: { x: 0, y: 0, scale: 1 },
        nodes,
        links: [{ source: nodes[0]!, target: nodes[1]! }],
        hovered: null,
        hlSet: null,
        active: new Set(),
        labelPx: 13,
        theme: { accent: '#3cc4ff', halo: '#000', label: '#fff', font: 'monospace' },
        ...o,
    });

    test('draws every edge, circle and label', () => {
        const { ctx, calls } = recorder();
        drawGraph(ctx, 100, 100, frame({}));
        expect(calls.filter((c) => c.startsWith('arc(')).length).toBe(2);
        expect(calls.filter((c) => c.startsWith('fillText(')).map((c) => c.split(',')[0])).toEqual([
            'fillText(a',
            'fillText(b',
        ]);
    });

    test(`hides labels below scale ${LABEL_MIN_SCALE}`, () => {
        const { ctx, calls } = recorder();
        drawGraph(ctx, 100, 100, frame({ cam: { x: 0, y: 0, scale: LABEL_MIN_SCALE - 0.01 } }));
        expect(calls.some((c) => c.startsWith('fillText('))).toBe(false);
    });

    test('a category filter dims the others (no halo on their labels)', () => {
        const { ctx, calls } = recorder();
        drawGraph(ctx, 100, 100, frame({ active: new Set(['cloud']) }));
        const halos = calls.filter((c) => c.startsWith('strokeText('));
        expect(halos.map((c) => c.split(',')[0])).toEqual(['strokeText(b']);
    });
});
