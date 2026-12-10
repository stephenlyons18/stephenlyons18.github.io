/**
 * The skill graph's model (R87): node and link types, sizes, category clusters, adjacency and the
 * initial layout. Pure (no DOM), unit-tested in src/__tests__/skillGraph.test.ts.
 */
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';
import type { Skill, SkillCategory } from '../../data/skills';

export interface GraphNode extends SimulationNodeDatum {
    id: string;
    skill: Skill;
    r: number;
    /** Half the estimated pixel width of this node's label — used so the
     *  collision force reserves room for long label text, not just the circle. */
    labelHalfW: number;
}

export interface GraphLink extends SimulationLinkDatum<GraphNode> {
    source: GraphNode;
    target: GraphNode;
}

export const MOBILE_BREAKPOINT = 768;

// Radius bounds (desktop / mobile). Mobile uses smaller nodes so the graph
// uses the available canvas space rather than clumping into the center.
const DESKTOP_MIN_R = 8;
const DESKTOP_MAX_R = 22;
const MOBILE_MIN_R = 5;
const MOBILE_MAX_R = 14;

export const LABEL_PX_DESKTOP = 13;
const LABEL_PX_MOBILE = 11;

// Collision radius padding: allows labels to breathe without overcrowding.
const LABEL_CLEARANCE_DESKTOP = 32;
const LABEL_CLEARANCE_MOBILE = 18;

export function clamp(v: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, v));
}

/** Weight 1–10 → a radius between minR and maxR (out-of-range weights are clamped). */
export function weightToRadius(w: number, minR: number, maxR: number): number {
    const clamped = Math.max(1, Math.min(10, w));
    return minR + ((clamped - 1) / 9) * (maxR - minR);
}

/** Top-right area covered by the zoom buttons (3 × 36px + gaps, 12px inset) — nodes stay out. */
export const ZOOM_ZONE = (cw: number) => ({ x0: cw - 64, y0: 0, x1: cw, y1: 140 });

// Visual (clockwise, starting at the top) order for the category clusters.
// Jobs are not nodes: they show up as "Used at" context on each skill's card.
export const CATEGORY_ORDER: SkillCategory[] = [
    'languages',
    'frameworks',
    'cloud',
    'security-skills',
    'security-tools',
];

/**
 * Cluster centroids sit on a circle around the canvas centre, but unlike a
 * fixed pentagon of equal slices, each category claims an angular arc
 * proportional to how many skills it holds and is pushed to a radius that
 * also grows with its member count. A fixed equal-slice layout crammed the
 * two ~12-13 node security categories while leaving the small cloud category
 * surrounded by disproportionate empty space — this keeps categories grouped
 * but gives each roughly the canvas area it needs.
 * Values are fractions of half-canvas width/height.
 */
export function clusterOffsets(
    list: readonly Skill[],
    order: readonly SkillCategory[] = CATEGORY_ORDER,
): Record<SkillCategory, [number, number]> {
    const counts = new Map<SkillCategory, number>();
    for (const s of list) counts.set(s.category, (counts.get(s.category) ?? 0) + 1);
    const total = list.length;
    const offsets = {} as Record<SkillCategory, [number, number]>;
    let angle = -Math.PI / 2; // start at the top
    for (const cat of order) {
        const count = counts.get(cat) ?? 1;
        const sector = (count / total) * Math.PI * 2;
        const mid = angle + sector / 2;
        const radius = 0.4 + 0.075 * Math.sqrt(count);
        offsets[cat] = [Math.cos(mid) * radius, Math.sin(mid) * radius];
        angle += sector;
    }
    return offsets;
}

/** Bidirectional adjacency from each skill's `connections` (tests enforce symmetry; this also normalises any slip). */
export function adjacency(list: readonly Skill[]): Map<string, Set<string>> {
    const m = new Map<string, Set<string>>();
    for (const s of list) {
        if (!m.has(s.name)) m.set(s.name, new Set());
        for (const c of s.connections ?? []) {
            if (c === s.name) continue;
            m.get(s.name)!.add(c);
            if (!m.has(c)) m.set(c, new Set());
            m.get(c)!.add(s.name);
        }
    }
    return m;
}

/** '#rrggbb' + alpha → 'rgba(r,g,b,a)'. */
export function hexToRgba(hex: string, a: number): string {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
}

export interface LayoutParams {
    mobile: boolean;
    minR: number;
    maxR: number;
    labelPx: number;
    clearance: number;
    linkPad: number;
    chargeBase: number;
    clusterStrength: number;
}

/**
 * Sizes and force strengths for a canvas `cw` wide. Continuous interpolation across the
 * 375–1200px range instead of a hard cutoff at MOBILE_BREAKPOINT, so intermediate widths
 * (tablet / small laptop) ease between the two states rather than "popping".
 */
export function layoutParams(cw: number): LayoutParams {
    const t = clamp((cw - 375) / (1200 - 375), 0, 1);
    const lerp = (a: number, b: number) => a + (b - a) * t;
    return {
        mobile: cw < MOBILE_BREAKPOINT,
        minR: lerp(MOBILE_MIN_R, DESKTOP_MIN_R),
        maxR: lerp(MOBILE_MAX_R, DESKTOP_MAX_R),
        labelPx: lerp(LABEL_PX_MOBILE, LABEL_PX_DESKTOP),
        clearance: lerp(LABEL_CLEARANCE_MOBILE, LABEL_CLEARANCE_DESKTOP),
        // Link distance scales with canvas size so clusters can actually reach the
        // edges on wide screens but stay tight on mobile.
        linkPad: lerp(36, 70),
        chargeBase: lerp(160, 280),
        clusterStrength: lerp(0.24, 0.15),
    };
}

/**
 * One node per skill, started near its cluster centre to reduce initial overlap chaos. The
 * jitter is seeded (not Math.random) so every load produces the same, checked layout.
 */
export function initialNodes(
    list: readonly Skill[],
    cw: number,
    ch: number,
    p: LayoutParams,
    offsets: Record<SkillCategory, [number, number]>,
): GraphNode[] {
    const cx = cw / 2;
    const cy = ch / 2;
    // Rough per-character glyph width for the label font, used so the
    // collision force reserves enough room for long label text rather than
    // just the node circle — this is what stops long names like "Endpoint
    // Detection & Response" from overlapping their neighbours.
    const charW = p.labelPx * 0.64; // Departure Mono advance is 0.636em
    let seed = 0x9e3779b9;
    const jitter = () => {
        seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
        return seed / 4294967296 - 0.5;
    };
    return list.map((s) => {
        const [ox, oy] = offsets[s.category];
        return {
            id: s.name,
            skill: s,
            r: weightToRadius(s.weight, p.minR, p.maxR),
            labelHalfW: Math.max(10, (s.name.length * charW) / 2 + 6),
            x: cx + ox * cw * 0.5 + jitter() * 40,
            y: cy + oy * ch * 0.5 + jitter() * 40,
        };
    });
}

/** One link per connected pair (the adjacency lists each edge from both ends). */
export function graphLinks(nodes: GraphNode[], adj: Map<string, Set<string>>): GraphLink[] {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const seen = new Set<string>();
    const links: GraphLink[] = [];
    for (const [aid, neighbours] of adj) {
        for (const bid of neighbours) {
            const key = aid < bid ? `${aid}||${bid}` : `${bid}||${aid}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const s = nodeMap.get(aid);
            const t = nodeMap.get(bid);
            if (s && t) links.push({ source: s, target: t });
        }
    }
    return links;
}
