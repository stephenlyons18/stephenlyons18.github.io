/**
 * Draws the skill graph on a 2D canvas (R87): edges and circles in simulation space through the
 * camera, then labels at a fixed screen size on top. No DOM reads: colours come in as `theme`
 * (read from CSS once per theme change by the component), so nothing is computed per frame.
 */
import { CATEGORY_META, type SkillCategory } from '../../data/skills';
import { toScreen, type Camera } from './camera';
import { hexToRgba, type GraphLink, type GraphNode } from './model';

export interface GraphTheme {
    accent: string;
    halo: string;
    label: string;
    font: string;
}

export interface GraphFrame {
    dpr: number;
    cam: Camera;
    nodes: GraphNode[];
    links: GraphLink[];
    hovered: GraphNode | null;
    /** The hovered node and its neighbours. */
    hlSet: Set<string> | null;
    /** Category filter; empty shows every category. */
    active: Set<SkillCategory>;
    labelPx: number;
    theme: GraphTheme;
}

/** Labels are hidden below this camera scale (they'd be an unreadable smear). */
export const LABEL_MIN_SCALE = 0.3;

export function drawGraph(ctx: CanvasRenderingContext2D, w: number, h: number, f: GraphFrame) {
    const { dpr, cam, hovered, hlSet, active } = f;
    const hasCatFilter = active.size > 0;
    const { accent, halo, label } = f.theme;
    ctx.clearRect(0, 0, w, h);

    // Pass 1 — edges (sim space via camera)
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.scale, cam.scale);

    for (const lk of f.links) {
        const s = lk.source;
        const t = lk.target;
        if (s.x == null || s.y == null || t.x == null || t.y == null) continue;
        // An edge is highlighted only when the hovered node is one of its own endpoints.
        // Using hlSet here would also highlight edges between two neighbors, which is wrong.
        const isHighlighted = hovered !== null && (s.id === hovered.id || t.id === hovered.id);
        const dim =
            (hasCatFilter && !active.has(s.skill.category) && !active.has(t.skill.category)) ||
            (hovered !== null && !isHighlighted);
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
        if (dim) {
            ctx.strokeStyle = 'rgba(46,58,74,0.14)';
            ctx.lineWidth = 1 / cam.scale;
        } else if (isHighlighted) {
            // Blend the two category colours for the highlighted edge
            const sc = CATEGORY_META[s.skill.category].color;
            const tc = CATEGORY_META[t.skill.category].color;
            const grad = ctx.createLinearGradient(s.x, s.y, t.x, t.y);
            grad.addColorStop(0, hexToRgba(sc, 0.85));
            grad.addColorStop(1, hexToRgba(tc, 0.85));
            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.5 / cam.scale;
        } else {
            ctx.strokeStyle = hexToRgba(accent, 0.16);
            ctx.lineWidth = 1.25 / cam.scale;
        }
        ctx.stroke();
    }

    // Pass 2 — circles (sim space)
    for (const n of f.nodes) {
        if (n.x == null || n.y == null) continue;
        const meta = CATEGORY_META[n.skill.category];
        const isSelf = hovered?.id === n.id;
        const isNear = hlSet?.has(n.id) ?? false;
        const dim = (hasCatFilter && !active.has(n.skill.category)) || (hlSet !== null && !isNear);

        if (isSelf) {
            ctx.save();
            ctx.shadowColor = meta.color;
            ctx.shadowBlur = 18 / cam.scale;
        }
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = dim
            ? hexToRgba(meta.color, 0.07)
            : isSelf
              ? hexToRgba(meta.color, 0.3)
              : hexToRgba(meta.color, 0.18);
        ctx.strokeStyle = dim
            ? hexToRgba(meta.color, 0.12)
            : isSelf
              ? meta.color
              : hexToRgba(meta.color, 0.7);
        ctx.lineWidth = (isSelf ? 2 : 1) / cam.scale;
        ctx.fill();
        ctx.stroke();
        if (isSelf) ctx.restore();
    }

    ctx.restore();

    // Pass 3 — labels (screen space, fixed size). Drawn LAST and over the top
    // of edges, with a dark halo stroke so they stay readable when edges run
    // through them.
    if (cam.scale < LABEL_MIN_SCALE) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `${f.labelPx}px ${f.theme.font}`;
    // miter joins on text strokes spike at sharp corners — round is cleaner.
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    for (const n of f.nodes) {
        if (n.x == null || n.y == null) continue;
        const [sx, sy] = toScreen(cam, n.x, n.y);
        const meta = CATEGORY_META[n.skill.category];
        const isSelf = hovered?.id === n.id;
        const isNear = hlSet?.has(n.id) ?? false;
        const dim = (hasCatFilter && !active.has(n.skill.category)) || (hlSet !== null && !isNear);

        const ty = sy + n.r * cam.scale + 3;

        // Halo: thick dark stroke first, then bright fill on top. Skip halo on
        // dimmed labels — they should recede into the background.
        if (!dim) {
            ctx.lineWidth = 4;
            ctx.strokeStyle = halo;
            ctx.strokeText(n.skill.name, sx, ty);
        }

        ctx.fillStyle = dim ? 'rgba(139,148,158,0.30)' : isSelf ? meta.color : label;
        ctx.fillText(n.skill.name, sx, ty);
    }
    ctx.restore();
}
