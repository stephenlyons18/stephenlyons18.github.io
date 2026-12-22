import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { Simulation } from 'd3-force';
import { skills, CATEGORY_META, type SkillCategory } from '../../data/skills';
import { placeCard } from '../../lib/placeCard';
import { countOverlaps, fitScale, relaxOverlaps } from '../../lib/graphLayout';
import {
    CATEGORY_ORDER,
    LABEL_PX_DESKTOP,
    MOBILE_BREAKPOINT,
    ZOOM_ZONE,
    graphLinks,
    initialNodes,
    layoutParams,
    type GraphLink,
    type GraphNode,
} from '../../lib/skillGraph/model';
import {
    MAX_ZOOM,
    MIN_ZOOM,
    centredOn,
    nodeAt,
    nodeBounds,
    toScreen,
    toSim,
    zoomAt as zoomCamera,
    type Camera,
} from '../../lib/skillGraph/camera';
import { SETTLE_TICKS, createSimulation } from '../../lib/skillGraph/simulation';
import { drawGraph, type GraphTheme } from '../../lib/skillGraph/draw';
import { CLUSTER_OFFSET, SKILL_ADJACENCY, SKILL_BY_NAME } from './graphData';
import ListView from './ListView';
import SkillCard from './SkillCard';

/*
 * The skill graph island (about page, client:visible): a d3-force layout drawn on a canvas, with a
 * list view of the same data. React owns the controls and the hover card; the canvas, camera and
 * simulation live in refs and are drawn imperatively, so pointer moves and simulation ticks never
 * re-render. The maths is pure and tested in src/lib/skillGraph/.
 */

type ViewMode = 'graph' | 'list';

function cssCoord(e: MouseEvent | Touch, c: HTMLCanvasElement): [number, number] {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
}
function touchDist(a: Touch, b: Touch): number {
    return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}
function touchMid(a: Touch, b: Touch, c: HTMLCanvasElement): [number, number] {
    return cssCoord(
        { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 } as Touch,
        c,
    );
}
/** Read a CSS custom property once (callers cache the result — never per frame). */
function cssVar(name: string, fallback: string): string {
    if (typeof document === 'undefined') return fallback;
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export default function SkillGraph({ height = 700 }: { height?: number }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const simRef = useRef<Simulation<GraphNode, GraphLink> | null>(null);
    /** Bumped by every startSimulation, so a superseded (e.g. resized) settle stops early. */
    const settleGenRef = useRef(0);
    const nodesRef = useRef<GraphNode[]>([]);
    const linksRef = useRef<GraphLink[]>([]);
    const cameraRef = useRef<Camera>({ x: 0, y: 0, scale: 1 });
    const hoveredRef = useRef<GraphNode | null>(null);
    /** The hovered node + its neighbours; recomputed only when the hover changes. */
    const hlSetRef = useRef<Set<string> | null>(null);
    const draggedRef = useRef<GraphNode | null>(null);
    const isPanRef = useRef(false);
    const panStartRef = useRef({ camX: 0, camY: 0, mx: 0, my: 0 });
    const pinchRef = useRef<{ dist: number; mx: number; my: number } | null>(null);
    const activeCatRef = useRef<Set<SkillCategory>>(new Set());
    const labelPxRef = useRef(LABEL_PX_DESKTOP);
    /** Theme colours, read from CSS once and refreshed when the theme changes. */
    const themeRef = useRef<GraphTheme>({
        accent: '#00FF41',
        halo: 'rgba(11, 13, 16, 0.92)',
        label: '#E6EDF3',
        font: "'Departure Mono', monospace",
    });

    const [zoomLevel, setZoomLevel] = useState(1);
    const [activeCategories, setActiveCategories] = useState<Set<SkillCategory>>(new Set());
    const [hoveredName, setHoveredName] = useState<string | null>(null);
    // Start as the built HTML does (wide, graph), or React can't match it and redraws the lot (R122);
    // a phone switches to its list before anything is painted.
    const [viewMode, setViewMode] = useState<ViewMode>('graph');
    const [isMobile, setIsMobile] = useState(false);
    useLayoutEffect(() => {
        if (window.innerWidth >= MOBILE_BREAKPOINT) return;
        // oxlint-disable-next-line react/set-state-in-effect -- the width isn't known until after hydration
        setIsMobile(true);
        setViewMode('list');
    }, []);

    // On mobile, cap the canvas height so users can still scroll past it without
    // getting trapped in the canvas. ~70% of viewport height feels right.
    const effectiveHeight = isMobile
        ? Math.min(900, Math.max(520, Math.round(window.innerHeight * 1.05)))
        : height;

    function setHover(n: GraphNode | null) {
        hoveredRef.current = n;
        hlSetRef.current = n ? new Set([n.id, ...(SKILL_ADJACENCY.get(n.id) ?? [])]) : null;
        setHoveredName(n?.id ?? null);
    }

    // ─── Camera ───────────────────────────────────────────────────────────────

    function zoomAt(cx: number, cy: number, factor: number) {
        cameraRef.current = zoomCamera(cameraRef.current, cx, cy, factor);
        setZoomLevel(cameraRef.current.scale);
    }

    function fitAll(w: number, h: number) {
        const nodes = nodesRef.current;
        if (!nodes.length) return;
        // Labels are drawn at a fixed screen size, so the fit has to account for them at the
        // candidate scale (not in sim units) — fitScale binary-searches that.
        const { scale, box } = fitScale(nodes, labelPxRef.current, w, h, {
            minScale: MIN_ZOOM,
            maxScale: 1.25,
        });
        cameraRef.current = centredOn((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, w, h, scale);
        setZoomLevel(scale);
    }

    /** Publish label-overlap count on the canvas (read by e2e: initial layout must be 0). */
    function reportOverlaps() {
        const c = canvasRef.current;
        if (!c) return;
        c.dataset.overlaps = String(
            countOverlaps(nodesRef.current, labelPxRef.current, cameraRef.current.scale),
        );
        c.dataset.scale = cameraRef.current.scale.toFixed(3);
    }

    // On mobile the graph shouldn't shrink itself down until every node fits
    // the viewport — that's how you end up with unreadably tiny text. Instead,
    // settle at a readable scale and centre the camera on the graph's mass;
    // the user pans/pinches to reach whatever falls outside the initial view.
    // If the graph is small enough to fit fully at that scale anyway, fitAll's
    // (possibly larger) scale wins and nothing is lost.
    function settleCameraMobile(w: number, h: number) {
        fitAll(w, h);
        const MIN_READABLE_SCALE = 1;
        if (cameraRef.current.scale >= MIN_READABLE_SCALE) return;
        const nodes = nodesRef.current;
        if (!nodes.length) return;
        const b = nodeBounds(nodes);
        const midX = (b.minX + b.maxX) / 2;
        const midY = (b.minY + b.maxY) / 2;
        cameraRef.current = centredOn(
            midX * MIN_READABLE_SCALE,
            midY * MIN_READABLE_SCALE,
            w,
            h,
            MIN_READABLE_SCALE,
        );
        setZoomLevel(MIN_READABLE_SCALE);
    }

    // ─── Card anchoring ───────────────────────────────────────────────────────
    //
    // Called at the end of every draw(), so the card follows its node through
    // simulation ticks, drags, pans and zooms — it is positioned by writing
    // style directly (no React re-render per frame) and clamped/flipped to stay
    // inside the canvas.

    function positionCard() {
        const card = cardRef.current;
        const canvas = canvasRef.current;
        const n = hoveredRef.current;
        if (!card || !canvas || !n || n.x == null || n.y == null) return;
        const [sx, sy] = toScreen(cameraRef.current, n.x, n.y);
        const nr = n.r * cameraRef.current.scale;
        // Node panned/zoomed out of view → hide the card rather than pin it to an edge.
        const offscreen =
            sx + nr < 0 ||
            sy + nr < 0 ||
            sx - nr > canvas.clientWidth ||
            sy - nr > canvas.clientHeight;
        card.style.visibility = offscreen ? 'hidden' : 'visible';
        canvas.dataset.anchor = `${Math.round(sx)},${Math.round(sy)},${Math.round(nr)}`;
        if (offscreen) return;
        const p = placeCard(
            { x: sx - nr, y: sy - nr, w: nr * 2, h: nr * 2 },
            { w: card.offsetWidth, h: card.offsetHeight },
            { x: 0, y: 0, w: canvas.clientWidth, h: canvas.clientHeight },
            { prefer: 'above', gap: 10 },
        );
        card.style.transform = `translate(${p.left}px, ${p.top}px)`;
        // Anchor point for e2e tests (cheap: two attribute writes per frame while hovering).
        canvas.dataset.anchor = `${Math.round(sx)},${Math.round(sy)},${Math.round(nr)}`;
        card.style.visibility = 'visible';
    }

    // ─── Draw ──────────────────────────────────────────────────────────────────

    function draw() {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        drawGraph(ctx, canvas.width, canvas.height, {
            dpr: Math.min(window.devicePixelRatio || 1, 2),
            cam: cameraRef.current,
            nodes: nodesRef.current,
            links: linksRef.current,
            hovered: hoveredRef.current,
            hlSet: hlSetRef.current,
            active: activeCatRef.current,
            labelPx: labelPxRef.current,
            theme: themeRef.current,
        });
        positionCard();
    }

    // ─── Simulation ───────────────────────────────────────────────────────────

    function startSimulation(cw: number, ch: number) {
        // Until the new layout is published, no drag can restart a simulation mid-settle.
        simRef.current?.stop();
        simRef.current = null;
        const params = layoutParams(cw);
        const { labelPx } = params;
        labelPxRef.current = labelPx;
        const nodes = initialNodes(skills, cw, ch, params, CLUSTER_OFFSET);
        const links = graphLinks(nodes, SKILL_ADJACENCY);

        // A rebuilt simulation means new node objects — drop any stale hover.
        if (hoveredRef.current) {
            const id = hoveredRef.current.id;
            setHover(nodes.find((n) => n.id === id) ?? null);
        }

        const sim = createSimulation(nodes, links, params, cw, ch, CLUSTER_OFFSET);

        // Settle the layout in ~6 ms slices, yielding between them, instead of 1200 ticks in one
        // go: that was a 300 ms task on a laptop (over a second on a phone) landing mid-scroll as
        // the graph came into view. Same ticks in the same order, so the layout is identical.
        const gen = ++settleGenRef.current;
        let left = SETTLE_TICKS;
        const slice = () => {
            if (gen !== settleGenRef.current) return;
            const until = performance.now() + 6;
            while (left > 0 && performance.now() < until) {
                sim.tick();
                left--;
            }
            if (left > 0) {
                setTimeout(slice, 0);
                return;
            }
            // Untangle any last label collisions with only the label/bounds forces running.
            relaxOverlaps(nodes, labelPx, cw, ch, { avoid: ZOOM_ZONE(cw) });
            // Published only now, so nothing (a font-load redraw, a hover) draws a half-settled
            // layout, and no drag reheats one (d3's timer would tick alongside these slices).
            simRef.current = sim;
            nodesRef.current = nodes;
            linksRef.current = links;
            if (params.mobile) settleCameraMobile(cw, ch);
            else fitAll(cw, ch);
            draw();
            reportOverlaps();
            // The layout is final: the simulation only runs again while a node is being dragged
            // (no idle "breathing", which re-ran every force and nudged labels back together).
            sim.on('tick', draw).on('end', reportOverlaps);
        };
        slice();
    }

    // ─── Effects ─────────────────────────────────────────────────────────────
    // draw() and friends read only refs, so the effects call them as Effect Events: always the
    // latest, and never a reason to re-subscribe.

    const redraw = useEffectEvent(draw);
    const hover = useEffectEvent(setHover);
    const zoom = useEffectEvent(zoomAt);
    const anchorCard = useEffectEvent(positionCard);
    const rebuild = useEffectEvent(startSimulation);

    // Theme colours + label font: read once, re-read when the terminal `theme` command flips
    // data-theme or the accessibility menu flips the readable font on <html>; redraw once web fonts land.
    useEffect(() => {
        const read = () => {
            themeRef.current = {
                accent: cssVar('--ui', '#00FF41'),
                halo: cssVar('--graph-halo', 'rgba(11, 13, 16, 0.92)'),
                label: cssVar('--graph-label', '#E6EDF3'),
                font: cssVar('--font-body', "'Departure Mono', monospace"),
            };
            redraw();
        };
        read();
        document.fonts?.ready.then(() => redraw());
        const mo = new MutationObserver(read);
        mo.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme', 'data-accessibility-font'],
        });
        return () => mo.disconnect();
    }, []);

    useEffect(() => {
        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!container || !canvas) return;

        const ro = new ResizeObserver((entries) => {
            const w = entries[0]!.contentRect.width;
            // Skip when the container is CSS-hidden (display:none → width=0)
            if (w <= 0) return;
            const h = effectiveHeight;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = w * dpr;
            canvas.height = h * dpr;
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
            rebuild(w, h);
        });
        ro.observe(container);

        // Track viewport size to flip mobile/desktop layout when the user rotates
        // the device or resizes the window. Re-running the effect on `isMobile`
        // change rebuilds the simulation with the right radius/clearance.
        const onResize = () => {
            const mobile = window.innerWidth < MOBILE_BREAKPOINT;
            setIsMobile((prev) => (prev !== mobile ? mobile : prev));
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);

        // Browsers replay a tap as mousemove/mousedown/mouseup ~instantly after
        // touchend. By then the tapped node may have drifted, so the replayed
        // hit-test would clear the card the tap just opened — ignore them.
        let lastTouch = 0;
        const fromTouch = () => performance.now() - lastTouch < 800;

        // A press on a node only becomes a drag once the pointer moves a few pixels. A plain
        // click/tap just shows the card — it must not pin the node or reheat the simulation
        // (which would undo the overlap-free initial layout).
        let press: { node: GraphNode; x: number; y: number } | null = null;
        const DRAG_SLOP = 5;
        function maybeStartDrag(cx: number, cy: number) {
            if (!press || draggedRef.current) return;
            // Not while a new layout settles, nor on a node from the layout it replaced.
            if (!simRef.current || !nodesRef.current.includes(press.node)) return;
            if (Math.hypot(cx - press.x, cy - press.y) < DRAG_SLOP) return;
            const n = press.node;
            draggedRef.current = n;
            n.fx = n.x;
            n.fy = n.y;
            simRef.current?.alphaTarget(0.3).restart();
            canvas!.style.cursor = 'grabbing';
        }

        // Mouse
        function onMouseMove(e: MouseEvent) {
            if (fromTouch()) return;
            const [cx, cy] = cssCoord(e, canvas!);
            maybeStartDrag(cx, cy);
            if (draggedRef.current) {
                const [sx, sy] = toSim(cameraRef.current, cx, cy);
                draggedRef.current.x = sx;
                draggedRef.current.y = sy;
                draggedRef.current.fx = sx;
                draggedRef.current.fy = sy;
                simRef.current?.alpha(0.2).restart();
                redraw();
                return;
            }
            if (isPanRef.current) {
                const { camX, camY, mx, my } = panStartRef.current;
                cameraRef.current.x = camX + (cx - mx);
                cameraRef.current.y = camY + (cy - my);
                redraw();
                return;
            }
            const hit = nodeAt(nodesRef.current, cameraRef.current, cx, cy);
            if (hit?.id !== hoveredRef.current?.id) {
                hover(hit);
                canvas!.style.cursor = hit ? 'grab' : 'default';
                redraw();
            }
        }
        function onMouseDown(e: MouseEvent) {
            if (fromTouch()) return;
            const [cx, cy] = cssCoord(e, canvas!);
            const hit = nodeAt(nodesRef.current, cameraRef.current, cx, cy);
            if (hit) {
                press = { node: hit, x: cx, y: cy };
            } else {
                isPanRef.current = true;
                panStartRef.current = {
                    camX: cameraRef.current.x,
                    camY: cameraRef.current.y,
                    mx: cx,
                    my: cy,
                };
                canvas!.style.cursor = 'move';
            }
        }
        function onMouseUp() {
            press = null;
            if (draggedRef.current) {
                // Node stays pinned — fx/fy intentionally kept
                simRef.current?.alphaTarget(0);
                draggedRef.current = null;
            }
            isPanRef.current = false;
            canvas!.style.cursor = hoveredRef.current ? 'grab' : 'default';
        }
        function onDblClick(e: MouseEvent) {
            const [cx, cy] = cssCoord(e, canvas!);
            const hit = nodeAt(nodesRef.current, cameraRef.current, cx, cy);
            if (hit) {
                hit.fx = null;
                hit.fy = null;
                simRef.current?.alpha(0.3).restart();
            }
        }
        function onMouseLeave() {
            if (fromTouch()) return;
            if (draggedRef.current) {
                simRef.current?.alphaTarget(0);
                draggedRef.current = null;
            }
            isPanRef.current = false;
            hover(null);
            canvas!.style.cursor = 'default';
            redraw();
        }
        function onWheel(e: WheelEvent) {
            e.preventDefault();
            const [cx, cy] = cssCoord(e, canvas!);
            zoom(cx, cy, Math.pow(0.999, e.deltaY));
            redraw();
        }

        // Touch — preventDefault ONLY when we're actually interacting (dragging a
        // node or pinch-zooming). When the user starts a one-finger gesture on
        // empty canvas, we let the browser handle vertical scrolling so the page
        // doesn't get scroll-trapped inside the graph.
        function onTouchStart(e: TouchEvent) {
            lastTouch = performance.now();
            const ts = e.touches;
            if (ts.length === 2) {
                e.preventDefault();
                draggedRef.current = null;
                isPanRef.current = false;
                const [mx, my] = touchMid(ts[0], ts[1], canvas!);
                pinchRef.current = { dist: touchDist(ts[0], ts[1]), mx, my };
                return;
            }
            pinchRef.current = null;
            const [cx, cy] = cssCoord(ts[0], canvas!);
            const hit = nodeAt(nodesRef.current, cameraRef.current, cx, cy);
            if (hit) {
                // Touching a node → show its card, and swallow the gesture from the page in case
                // it turns into a drag (which starts only after DRAG_SLOP px of movement).
                e.preventDefault();
                press = { node: hit, x: cx, y: cy };
                hover(hit);
                redraw();
            } else {
                // Empty canvas → let the browser scroll the page. We do NOT enable
                // one-finger panning here on touch; users have pinch-zoom + the fit/
                // zoom buttons, and they need the canvas to be scroll-pass-through.
                hover(null);
                redraw();
            }
        }
        function onTouchMove(e: TouchEvent) {
            const ts = e.touches;
            if (ts.length === 2 && pinchRef.current) {
                e.preventDefault();
                const nd = touchDist(ts[0], ts[1]);
                const [mx, my] = touchMid(ts[0], ts[1], canvas!);
                // Two-finger drag pans (translate by how much the midpoint moved)
                // and pinching zooms — both anchored at the new midpoint, so the
                // combined gesture feels natural instead of only supporting zoom.
                cameraRef.current.x += mx - pinchRef.current.mx;
                cameraRef.current.y += my - pinchRef.current.my;
                zoom(mx, my, nd / pinchRef.current.dist);
                pinchRef.current = { dist: nd, mx, my };
                redraw();
                return;
            }
            if (ts.length === 1 && press) {
                const [px, py] = cssCoord(ts[0], canvas!);
                maybeStartDrag(px, py);
            }
            if (ts.length === 1 && draggedRef.current) {
                e.preventDefault();
                const [cx, cy] = cssCoord(ts[0], canvas!);
                const [sx, sy] = toSim(cameraRef.current, cx, cy);
                draggedRef.current.x = sx;
                draggedRef.current.y = sy;
                draggedRef.current.fx = sx;
                draggedRef.current.fy = sy;
                simRef.current?.alpha(0.2).restart();
                redraw();
            }
            // Otherwise (1 finger, not dragging a node) → don't preventDefault.
        }
        function onTouchEnd(e: TouchEvent) {
            lastTouch = performance.now();
            press = null;
            if (e.touches.length < 2) pinchRef.current = null;
            if (draggedRef.current) {
                simRef.current?.alphaTarget(0);
                draggedRef.current = null;
            }
            if (e.touches.length === 0) isPanRef.current = false;
        }

        canvas.addEventListener('mousemove', onMouseMove);
        canvas.addEventListener('mousedown', onMouseDown);
        canvas.addEventListener('mouseup', onMouseUp);
        canvas.addEventListener('dblclick', onDblClick);
        canvas.addEventListener('mouseleave', onMouseLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        canvas.addEventListener('touchstart', onTouchStart, { passive: false });
        canvas.addEventListener('touchmove', onTouchMove, { passive: false });
        canvas.addEventListener('touchend', onTouchEnd, { passive: false });

        return () => {
            ro.disconnect();
            // A counter, not a DOM ref: bumping its live value is the point.
            // oxlint-disable-next-line react-hooks/exhaustive-deps
            settleGenRef.current++; // a settle in progress stops at its next slice
            simRef.current?.stop();
            simRef.current?.stop();
            window.removeEventListener('resize', onResize);
            window.removeEventListener('orientationchange', onResize);
            canvas.removeEventListener('mousemove', onMouseMove);
            canvas.removeEventListener('mousedown', onMouseDown);
            canvas.removeEventListener('mouseup', onMouseUp);
            canvas.removeEventListener('dblclick', onDblClick);
            canvas.removeEventListener('mouseleave', onMouseLeave);
            canvas.removeEventListener('wheel', onWheel);
            canvas.removeEventListener('touchstart', onTouchStart);
            canvas.removeEventListener('touchmove', onTouchMove);
            canvas.removeEventListener('touchend', onTouchEnd);
        };
    }, [effectiveHeight]);

    // The card mounts after the hover state renders — anchor it immediately so
    // it never flashes at the origin.
    useLayoutEffect(() => {
        if (hoveredName) anchorCard();
    }, [hoveredName]);

    useEffect(() => {
        activeCatRef.current = activeCategories;
        redraw();
    }, [activeCategories]);

    function toggleCategory(cat: SkillCategory) {
        setActiveCategories((prev) => {
            const next = new Set(prev);
            if (next.has(cat)) next.delete(cat);
            else next.add(cat);
            return next;
        });
    }

    // ─── Zoom button handlers ─────────────────────────────────────────────────

    function handleZoomIn() {
        const c = canvasRef.current;
        if (c) {
            zoomAt(c.clientWidth / 2, c.clientHeight / 2, 1.3);
            draw();
        }
    }
    function handleZoomOut() {
        const c = canvasRef.current;
        if (c) {
            zoomAt(c.clientWidth / 2, c.clientHeight / 2, 1 / 1.3);
            draw();
        }
    }
    function handleFit() {
        const c = canvasRef.current;
        if (c) {
            fitAll(c.clientWidth, c.clientHeight);
            draw();
        }
    }

    const hoveredSkill = hoveredName ? SKILL_BY_NAME.get(hoveredName) : undefined;

    // ─── Render ──────────────────────────────────────────────────────────────

    return (
        <div className="skill-graph">
            {/* ── View toggle ── */}
            <div className="sg-toggle" role="group" aria-label="Skill view">
                {(['graph', 'list'] as ViewMode[]).map((m) => (
                    <button
                        key={m}
                        type="button"
                        onClick={() => setViewMode(m)}
                        aria-pressed={viewMode === m}
                        className="sg-btn"
                    >
                        {m === 'graph' ? '⬡ Graph' : '≡ List'}
                    </button>
                ))}
            </div>

            {/* ── List view — always mounted, shown/hidden via CSS ── */}
            <div hidden={viewMode !== 'list'}>
                <ListView />
            </div>

            {/* ── Graph view — always mounted so ResizeObserver stays alive ── */}
            <div hidden={viewMode !== 'graph'}>
                <div ref={containerRef} className="sg-canvas-wrap">
                    <canvas
                        ref={canvasRef}
                        role="img"
                        aria-label="Interactive skill graph. Hover or tap a skill to see where it was used, drag to pin, double-click to unpin, scroll or pinch to zoom. The List view has the same content."
                        // touch-action: pan-y lets the browser scroll the page vertically
                        // when the user drags inside the canvas with one finger on empty
                        // space; our touchstart handler only calls preventDefault when the
                        // gesture actually hits a node or starts a pinch.
                        style={{ display: 'block', width: '100%', touchAction: 'pan-y' }}
                    />

                    {/* Zoom buttons */}
                    <div className="sg-zoom" aria-label="Zoom controls">
                        <button
                            type="button"
                            onClick={handleZoomIn}
                            disabled={zoomLevel >= MAX_ZOOM}
                            aria-label="Zoom in"
                            title="Zoom in"
                        >
                            +
                        </button>
                        <button
                            type="button"
                            onClick={handleFit}
                            aria-label="Fit all nodes"
                            title="Fit all"
                        >
                            ⊙
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            disabled={zoomLevel <= MIN_ZOOM}
                            aria-label="Zoom out"
                            title="Zoom out"
                        >
                            −
                        </button>
                    </div>

                    {/* Card — anchored to the hovered node by positionCard() every frame. */}
                    {hoveredSkill && (
                        <SkillCard
                            key={hoveredSkill.name}
                            skill={hoveredSkill}
                            cardRef={cardRef}
                            style={{
                                position: 'absolute',
                                left: 0,
                                top: 0,
                                visibility: 'hidden',
                                pointerEvents: 'none',
                            }}
                        />
                    )}
                </div>

                {/* Legend / filter — multi-select. Click multiple categories to
                    highlight them all at once; click again to remove. */}
                <div
                    className="sg-legend"
                    role="group"
                    aria-label="Filter by category (multi-select)"
                >
                    {CATEGORY_ORDER.map((cat) => {
                        const { label, color } = CATEGORY_META[cat];
                        const on = activeCategories.has(cat);
                        return (
                            <button
                                key={cat}
                                type="button"
                                onClick={() => toggleCategory(cat)}
                                aria-pressed={on}
                                className="sg-chip"
                                style={{ ['--cat' as string]: color }}
                            >
                                <span className="sg-chip__dot" aria-hidden="true" />
                                {label}
                            </button>
                        );
                    })}
                    {activeCategories.size > 0 && (
                        <button
                            type="button"
                            className="sg-chip sg-chip--clear"
                            onClick={() => setActiveCategories(new Set())}
                        >
                            clear
                        </button>
                    )}
                </div>

                <p className="sg-hint">
                    {isMobile
                        ? 'tap a skill · pinch to zoom · two-finger drag to pan · ⊙ fits everything'
                        : 'hover a skill · scroll / pinch to zoom · drag to pin · double-click to release'}
                </p>
            </div>
        </div>
    );
}
