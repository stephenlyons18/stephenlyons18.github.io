/**
 * Camera maths for the skill graph (R87): screen ↔ simulation coordinates, hit testing and zoom.
 * Screen = sim × scale + (x, y). Pure, unit-tested.
 */
import { clamp, type GraphNode } from './model';

export interface Camera {
    x: number;
    y: number;
    scale: number;
}

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 4;

export function toSim(cam: Camera, cx: number, cy: number): [number, number] {
    return [(cx - cam.x) / cam.scale, (cy - cam.y) / cam.scale];
}

export function toScreen(cam: Camera, sx: number, sy: number): [number, number] {
    return [sx * cam.scale + cam.x, sy * cam.scale + cam.y];
}

/** The topmost node under screen point (cx, cy). Small nodes get a 16px (screen) hit radius. */
export function nodeAt(nodes: GraphNode[], cam: Camera, cx: number, cy: number): GraphNode | null {
    const [sx, sy] = toSim(cam, cx, cy);
    for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i]!;
        if (n.x == null || n.y == null) continue;
        const hit = Math.max(n.r, 16 / cam.scale);
        if ((sx - n.x) ** 2 + (sy - n.y) ** 2 <= hit ** 2) return n;
    }
    return null;
}

/** Zoom by `factor` (clamped to MIN_ZOOM..MAX_ZOOM), keeping screen point (cx, cy) fixed. */
export function zoomAt(cam: Camera, cx: number, cy: number, factor: number): Camera {
    const scale = clamp(cam.scale * factor, MIN_ZOOM, MAX_ZOOM);
    const af = scale / cam.scale;
    return { x: cx - (cx - cam.x) * af, y: cy - (cy - cam.y) * af, scale };
}

/** Camera at `scale` that puts screen-space point (mx, my) at the centre of a w × h canvas. */
export function centredOn(mx: number, my: number, w: number, h: number, scale: number): Camera {
    return { x: w / 2 - mx, y: h / 2 - my, scale };
}

/** Sim-space extent of the positioned nodes. */
export function nodeBounds(nodes: GraphNode[]) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
        if (n.x == null || n.y == null) continue;
        minX = Math.min(minX, n.x);
        maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y);
        maxY = Math.max(maxY, n.y);
    }
    return { minX, minY, maxX, maxY };
}
