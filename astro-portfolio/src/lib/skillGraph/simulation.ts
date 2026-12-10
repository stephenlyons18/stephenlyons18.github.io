/**
 * The skill graph's d3-force simulation (R87), built stopped: the caller ticks it (time-sliced, so the
 * 1200-tick settle never lands as one long task) and then runs relaxOverlaps. Unit-tested: the settled
 * layout has no label overlaps at its fitted scale.
 */
import {
    forceCenter,
    forceCollide,
    forceLink,
    forceManyBody,
    forceSimulation,
    forceX,
    forceY,
    type Simulation,
} from 'd3-force';
import type { SkillCategory } from '../../data/skills';
import { forceBounds, forceLabelBoxes } from '../graphLayout';
import { ZOOM_ZONE, type GraphLink, type GraphNode, type LayoutParams } from './model';

/** Ticks to settle a new layout. */
export const SETTLE_TICKS = 1200;

export function createSimulation(
    nodes: GraphNode[],
    links: GraphLink[],
    p: LayoutParams,
    cw: number,
    ch: number,
    offsets: Record<SkillCategory, [number, number]>,
): Simulation<GraphNode, GraphLink> {
    const cx = cw / 2;
    const cy = ch / 2;
    return (
        forceSimulation<GraphNode>(nodes)
            .force(
                'link',
                forceLink<GraphNode, GraphLink>(links)
                    .id((d) => d.id)
                    .distance(
                        (d) => (d.source as GraphNode).r + (d.target as GraphNode).r + p.linkPad,
                    )
                    .strength(0.15),
            )
            .force(
                'charge',
                forceManyBody<GraphNode>().strength((d) => -(d.r * 30 + p.chargeBase)),
            )
            .force('center', forceCenter(cx, cy).strength(0.02))
            // Circles keep a little air between nodes; the label-box force separates each node's
            // real footprint (circle + fixed-size label), and the bounds force keeps the whole
            // layout inside the canvas — so it settles near scale 1, where labels are sized right.
            .force('collide', forceCollide<GraphNode>((d) => d.r + p.clearance * 0.5).strength(0.7))
            .force('labels', forceLabelBoxes<GraphNode>(p.labelPx, 6))
            .force(
                'bounds',
                // Keep clear of the zoom controls (top-right, 3 × 36px buttons + gaps).
                forceBounds<GraphNode>(cw, ch, p.labelPx, 12, 0.5, ZOOM_ZONE(cw)),
            )
            // Cluster forces pull each category toward its designated zone. Strength
            // is slightly higher on mobile so the categories actually separate in the
            // tighter space.
            .force(
                'clusterX',
                forceX<GraphNode>((d) => {
                    const [ox] = offsets[d.skill.category];
                    return cx + ox * cw * 0.5;
                }).strength(p.clusterStrength),
            )
            .force(
                'clusterY',
                forceY<GraphNode>((d) => {
                    const [, oy] = offsets[d.skill.category];
                    return cy + oy * ch * 0.5;
                }).strength(p.clusterStrength),
            )
            .alphaDecay(0.012)
            .stop()
    );
}
