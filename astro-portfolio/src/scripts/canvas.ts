/* ============================================================
   canvas.ts: the canvas page (R93, its own page since R99: src/pages/canvas.astro).

   - Runs parser-blocking right after the page's markup, so the spot (src/lib/canvas/) is drawn
     before the first frame, and the view transition into the page reveals a finished canvas.
   - Paint comes from paint.js, which site.js loads as usual: once the page has parsed, this asks
     for it the way the paint menu does (its `toggle` event). paint.ts then paints the board
     through window.slPaint, with the same engine, caps and menu as page paint.
   - The spot is drawn once per load, resize, spot, wear, variant or theme change: never per frame.
     Its colours are theme tokens, so a theme change re-colours it.
   - Paint is kept by default, per spot, in localStorage (paint.ts keeps it, gzipped).
   - Export: the spot and the paint as a crisp PNG (nearest-neighbour), downloaded.
   - Under reduced motion there's no paint: the spot still shows and exports, and the page says
     how to turn painting back on (canvas.css).
   - Zoom and pan (R100): one transform on the view (src/lib/canvas/view.ts), never the cells.
     The scroll wheel (R104), + and − zoom toward the pointer, 0 fits; Space + drag, the middle
     button, the arrows or a sideways scroll move the view; the zoom bar and the map do both by
     hand. On touch, one finger sprays and two pinch. Ctrl + scroll (the browser's zoom), Shift +
     scroll (width) and Alt + scroll (nib) are left alone.
   ============================================================ */

import {
    CANVAS_ART_KEY,
    CANVAS_KEY,
    SURFACES,
    WEARS,
    readCanvasSettings,
    type SurfaceId,
    type WearId,
} from '../data/canvas';
import { makeSurface, surfaceDots, surfacePalette, type SurfaceMap } from '../lib/canvas/surfaces';
import {
    FIT,
    centerOn,
    clampView,
    panBy,
    pinch,
    sliderToZoom,
    stepZoom,
    visible,
    wheelZoom,
    zoomAt,
    zoomLabel,
    zoomToSlider,
    type View,
} from '../lib/canvas/view';
import { cellPx } from '../lib/paint/surface';
import { cssToHex, hexToPixel } from '../lib/paint/spray';
import { readStore, writeStore } from './storage';

const root = document.documentElement;
const page = document.querySelector<HTMLElement>('[data-canvas]');
if (page) init(page);

function init(el: HTMLElement): void {
    let settings = readCanvasSettings(readStore('local', CANVAS_KEY));
    const save = () => writeStore('local', CANVAS_KEY, JSON.stringify(settings));
    const spot = () => SURFACES.find((s) => s.id === settings.surface)!;
    const seedOf = (id: SurfaceId) => settings.seeds[id] ?? 1;
    const wearLevel = () => WEARS.find((w) => w.id === settings.wear)!.level;
    const motionOff = () => root.hasAttribute('data-reduce-motion');
    /** Export scale: one dither dot (half a cell) as 4 px. */
    const EXPORT_DOT = 4;
    const THUMB = [48, 30] as const;

    const $ = <T extends Element>(sel: string) => el.querySelector<T>(sel)!;
    const bar = $<HTMLElement>('.canvas__bar');
    const boardEl = $<HTMLElement>('[data-canvas-board]');
    const bg = $<HTMLCanvasElement>('.canvas__bg');
    const statusEl = $<HTMLElement>('[data-canvas-status]');
    const spotLabel = $<HTMLElement>('[data-canvas-spot-label]');
    const spotDesc = $<HTMLElement>('[data-canvas-spot-desc]');
    const spotsMenu = $<HTMLElement>('#canvas-spots');
    const viewEl = $<HTMLElement>('[data-canvas-view]');
    const mapEl = $<HTMLElement>('[data-canvas-map]');
    const mapCv = mapEl.querySelector('canvas')!;
    const frame = mapEl.querySelector<HTMLElement>('.canvas__frame')!;
    const range = $<HTMLInputElement>('[data-canvas-zoom-range]');
    const zoomText = $<HTMLElement>('[data-canvas-zoom-label]');
    const fitBtn = $<HTMLButtonElement>('[data-canvas-fit]');

    /** One radio option, built from data with textContent. */
    function option(name: string, value: string, label: string, extra?: Node): HTMLLabelElement {
        const l = document.createElement('label');
        l.className = 'paint-opt';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        const text = document.createElement('span');
        text.textContent = label;
        l.append(input, ...(extra ? [extra] : []), text);
        return l;
    }

    const thumbs = new Map<SurfaceId, HTMLCanvasElement>();
    for (const s of SURFACES) {
        const cv = document.createElement('canvas');
        cv.width = THUMB[0] * 2;
        cv.height = THUMB[1] * 2;
        cv.setAttribute('aria-hidden', 'true');
        thumbs.set(s.id, cv);
        const o = option('canvas-spot', s.id, s.label, cv);
        o.classList.add('canvas-spot');
        $('[data-canvas-spots]').append(o);
    }
    for (const w of WEARS) $('[data-canvas-wear]').append(option('canvas-wear', w.id, w.label));
    const radios = (name: string) => [
        ...el.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`),
    ];

    // ── Colours and drawing ──────────────────────────────────────────────────────────────────
    let colors: number[] = [];
    let sunOn = false;
    function resolvePalette(): void {
        const cs = getComputedStyle(root);
        colors = surfacePalette((t) => cssToHex(cs.getPropertyValue(t))).map(hexToPixel);
        // A theme that sets the sunset's tokens gets the sunset (R97).
        sunOn = !!cssToHex(cs.getPropertyValue('--sun-top'));
    }

    function paintInto(
        cv: HTMLCanvasElement,
        id: SurfaceId,
        cols: number,
        rows: number,
    ): SurfaceMap {
        const m = makeSurface(id, cols, rows, seedOf(id), wearLevel(), { sun: sunOn });
        cv.width = cols * 2;
        cv.height = rows * 2;
        const ctx = cv.getContext('2d')!;
        const img = ctx.createImageData(cv.width, cv.height);
        surfaceDots(m, colors, new Uint32Array(img.data.buffer));
        ctx.putImageData(img, 0, 0);
        return m;
    }

    /** The board's grid: paint.ts reports it once attached; until then it's measured here, the same way. */
    let grid = { cols: 0, rows: 0, cell: 6 };
    function measure(): typeof grid {
        const cell = cellPx(window.devicePixelRatio || 1);
        const r = boardEl.getBoundingClientRect();
        return { cols: Math.floor(r.width / cell), rows: Math.floor(r.height / cell), cell };
    }
    function setGrid(g: typeof grid, force = false): void {
        if (!force && g.cols === grid.cols && g.rows === grid.rows && g.cell === grid.cell) return;
        grid = g;
        drawBg();
    }

    function drawBg(): void {
        const { cols, rows, cell } = grid;
        if (!cols || !rows) return;
        const m = paintInto(bg, settings.surface, cols, rows);
        // The paint feels the spot (R94): its tooth per cell, how much it soaks, how fast runs go.
        const s = spot();
        window.slPaint?.texture({
            cols,
            rows,
            tooth: m.tooth,
            absorb: s.absorb,
            speed: s.slip * s.slope,
        });
        bg.style.width = `${cols * cell}px`;
        bg.style.height = `${rows * cell}px`;
        drawMap();
    }

    function drawThumbs(): void {
        for (const [id, cv] of thumbs) paintInto(cv, id, THUMB[0], THUMB[1]);
    }

    function syncUi(): void {
        const s = spot();
        spotLabel.textContent = s.label;
        spotDesc.textContent = s.desc;
        boardEl.setAttribute(
            'aria-label',
            motionOff()
                ? `${s.label}: the canvas. Painting is off while motion is reduced.`
                : `${s.label}: your canvas. Drag on it to spray paint.`,
        );
        for (const r of radios('canvas-spot')) r.checked = r.value === s.id;
        for (const r of radios('canvas-wear')) r.checked = r.value === settings.wear;
    }

    let statusTimer = 0;
    function say(msg: string): void {
        statusEl.textContent = msg;
        statusEl.classList.add('is-on');
        clearTimeout(statusTimer);
        statusTimer = window.setTimeout(() => statusEl.classList.remove('is-on'), 4200);
    }

    // ── Painting: paint.ts paints the board ──────────────────────────────────────────────────
    let attached = false;
    function attach(): void {
        if (!window.slPaint || motionOff()) return;
        const first = !attached;
        attached = true;
        window.slPaint.board({
            el: viewEl,
            // Where the view puts the canvas on screen, for paint to land under the pointer.
            view: () => ({ x: box.left + view.x, y: box.top + view.y, z: view.z }),
            key: CANVAS_ART_KEY + settings.surface,
            keep: settings.keep,
            onKeep: (keep) => {
                settings.keep = keep;
                save();
            },
            onGrid: (cols, rows, cell) => setGrid({ cols, rows, cell }, true),
            onStatus: say,
        });
        if (first)
            say(
                matchMedia('(pointer: coarse)').matches
                    ? 'One finger sprays; pinch with two to zoom and move. Your canvas is kept until you clear it.'
                    : 'Drag to spray. Scroll or + and − zoom, Space + drag moves, Ctrl+Z undoes. Your canvas is kept until you clear it.',
            );
    }
    /** Ask site.js for paint.js, as opening the paint menu does (it never loads under reduced motion). */
    const askForPaint = () =>
        document.getElementById('paint-menu')?.dispatchEvent(new Event('toggle'));
    // paint.ts says when it's ready (it may already be, coming back from the back/forward cache).
    document.addEventListener('sl-paint-ready', attach);

    // ── Leaving: back to where the visitor came from (with its own transition), else home ───────
    $<HTMLAnchorElement>('[data-canvas-back]').addEventListener('click', (e) => {
        let same = false;
        try {
            same = !!document.referrer && new URL(document.referrer).origin === location.origin;
        } catch {
            /* no referrer */
        }
        if (same && history.length > 1) {
            e.preventDefault();
            history.back();
        }
    });

    // Popovers hang under the bar, whatever its height (it wraps on a phone).
    new ResizeObserver(() =>
        root.style.setProperty('--canvas-bar-bottom', `${bar.getBoundingClientRect().bottom}px`),
    ).observe(bar);
    // Before paint is attached (or under reduced motion, without it) the spot follows the board's size.
    new ResizeObserver(() => {
        measureBox();
        if (!attached) setGrid(measure());
    }).observe(boardEl);

    // ── Zoom and pan (R100) ──────────────────────────────────────────────────────────────────
    let view: View = FIT;
    /** The board on screen: measured on resize, never in a pointer handler. */
    let box = { left: 0, top: 0, w: 1, h: 1 };
    /** The map's size (CSS px) and the last pointer over the board (client px), for + and −. */
    let mapW = 1;
    let pointerAt: [number, number] | null = null;
    let queued = false;
    let easeTimer = 0;

    function measureBox(): void {
        const r = boardEl.getBoundingClientRect();
        box = { left: r.left, top: r.top, w: r.width || 1, h: r.height || 1 };
        // The map keeps the board's shape, its longer side this long.
        const most = matchMedia('(max-width: 720px)').matches ? 120 : 168;
        mapW = Math.round(most * Math.min(1, box.w / box.h));
        const mapH = Math.round(most * Math.min(1, box.h / box.w));
        const dpr = window.devicePixelRatio || 1;
        mapCv.width = Math.round(mapW * dpr);
        mapCv.height = Math.round(mapH * dpr);
        mapCv.style.width = `${mapW}px`;
        mapCv.style.height = `${mapH}px`;
        setView(view);
        drawMap();
    }

    /** A new view (clamped), shown next frame; `ease` glides there (buttons and keys). */
    function setView(v: View, ease = false): void {
        view = clampView(v, box.w, box.h);
        if (ease && !motionOff()) {
            viewEl.classList.add('is-easing');
            clearTimeout(easeTimer);
            easeTimer = window.setTimeout(() => viewEl.classList.remove('is-easing'), 220);
        }
        if (queued) return;
        queued = true;
        requestAnimationFrame(showView);
    }
    function showView(): void {
        queued = false;
        viewEl.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
        const zoomed = view.z > 1.001;
        const label = zoomLabel(view.z);
        el.classList.toggle('is-zoomed', zoomed);
        range.value = String(Math.round(zoomToSlider(view.z)));
        range.setAttribute('aria-valuetext', label);
        zoomText.textContent = label;
        fitBtn.setAttribute('aria-label', `${label}: fit the canvas to the screen`);
        if (mapEl.hidden === zoomed) {
            mapEl.hidden = !zoomed;
            drawMap();
        }
        // The map's frame: the part of the canvas on screen.
        const r = visible(view, box.w, box.h);
        const k = mapW / box.w;
        frame.style.transform = `translate(${r.x * k}px,${r.y * k}px)`;
        frame.style.width = `${r.w * k}px`;
        frame.style.height = `${r.h * k}px`;
        window.slPaint?.viewChanged();
    }

    /** The map: the spot and its paint, small. Redrawn when they change, not as the view moves. */
    function drawMap(): void {
        if (mapEl.hidden || !grid.cols) return;
        const ctx = mapCv.getContext('2d')!;
        const k = mapCv.width / box.w;
        ctx.clearRect(0, 0, mapCv.width, mapCv.height);
        ctx.drawImage(bg, 0, 0, grid.cols * grid.cell * k, grid.rows * grid.cell * k);
        for (const cv of viewEl.querySelectorAll<HTMLCanvasElement>('.paint-layer canvas'))
            ctx.drawImage(
                cv,
                0,
                parseFloat(cv.style.top) * k,
                parseFloat(cv.style.width) * k,
                parseFloat(cv.style.height) * k,
            );
    }
    // After paint changes (a stroke and its drips, undo, clear), soon and once runs have run.
    let mapTimers: number[] = [];
    function mapSoon(): void {
        if (mapEl.hidden) return;
        for (const t of mapTimers) clearTimeout(t);
        mapTimers = [150, 1600].map((ms) => window.setTimeout(drawMap, ms));
    }
    for (const type of ['pointerup', 'keyup', 'click'])
        document.addEventListener(type, mapSoon, { passive: true });

    /** Zoom one stop, toward the pointer if it's over the board, else the middle. */
    function zoomStep(dir: 1 | -1, atPointer: boolean): void {
        const [px, py] =
            atPointer && pointerAt
                ? [pointerAt[0] - box.left, pointerAt[1] - box.top]
                : [box.w / 2, box.h / 2];
        setView(zoomAt(view, stepZoom(view.z, dir), px, py, box.w, box.h), true);
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-canvas-zoom]'))
        b.addEventListener('click', () => zoomStep(b.dataset.canvasZoom === '1' ? 1 : -1, false));
    fitBtn.addEventListener('click', () => setView(FIT, true));
    range.addEventListener('input', () =>
        setView(zoomAt(view, sliderToZoom(+range.value), box.w / 2, box.h / 2, box.w, box.h)),
    );

    // The scroll wheel zooms toward the pointer (R104); a sideways scroll (a trackpad's) moves the
    // view. Ctrl (the browser's zoom), Shift (width) and Alt (nib) keep theirs.
    boardEl.addEventListener(
        'wheel',
        (e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            // Lines (a wheel in Firefox: 3 a notch) and pages, as px.
            const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? box.h : 1;
            const [dx, dy] = [e.deltaX * k, e.deltaY * k];
            if (Math.abs(dx) > Math.abs(dy)) {
                setView(panBy(view, -dx, 0, box.w, box.h));
                return;
            }
            const z = wheelZoom(view.z, dy);
            const px = e.clientX - box.left;
            const py = e.clientY - box.top;
            // A mouse wheel's notches glide; a trackpad's stream of small steps is smooth already.
            setView(zoomAt(view, z, px, py, box.w, box.h), Math.abs(dy) >= 50);
        },
        { passive: false },
    );

    // Keys: + and − zoom toward the pointer, 0 fits, arrows move, Space + drag moves.
    const typing = (t: EventTarget | null) =>
        t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]');
    const onBoard = (t: EventTarget | null) => t === document.body || boardEl.contains(t as Node);
    let space = false;
    const grab = (v: boolean) => {
        space = v;
        root.classList.toggle('canvas-grab', v);
    };
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
        if (document.querySelector('.terminal-overlay.active')) return;
        const k = e.key;
        if (k === '+' || k === '=') zoomStep(1, true);
        else if (k === '-' || k === '_') zoomStep(-1, true);
        else if (k === '0') setView(FIT, true);
        else if (k.startsWith('Arrow') && onBoard(e.target) && view.z > 1.001) {
            const step = Math.round(box.w * 0.15);
            const dx = k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0;
            const dy = k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0;
            setView(panBy(view, dx, dy, box.w, box.h), true);
        } else if (k === ' ' && onBoard(e.target)) {
            if (!e.repeat) grab(true);
        } else return;
        e.preventDefault();
    });
    document.addEventListener('keyup', (e) => {
        if (e.key === ' ') grab(false);
    });
    addEventListener('blur', () => grab(false));

    // Dragging the view: Space + drag, the middle button, or (with no paint) any drag. Two fingers
    // pinch: zoom with their spread, move with their middle. paint.ts takes everything else.
    let drag: { id: number; x: number; y: number } | null = null;
    const touches = new Map<number, [number, number]>();
    let pinchFrom: { view: View; at: { cx: number; cy: number; d: number } } | null = null;
    const spread = () => {
        const [[ax, ay], [bx, by]] = [...touches.values()] as [[number, number], [number, number]];
        return {
            cx: (ax + bx) / 2 - box.left,
            cy: (ay + by) / 2 - box.top,
            d: Math.hypot(ax - bx, ay - by),
        };
    };
    function startDrag(e: PointerEvent): void {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        boardEl.setPointerCapture(e.pointerId);
        el.classList.add('is-grabbing');
    }
    boardEl.addEventListener(
        'pointerdown',
        (e) => {
            if (e.pointerType === 'touch') {
                touches.set(e.pointerId, [e.clientX, e.clientY]);
                if (touches.size === 2) {
                    pinchFrom = { view, at: spread() };
                    drag = null;
                } else if (touches.size === 1 && !attached) startDrag(e);
                return;
            }
            const middle = e.pointerType === 'mouse' && e.button === 1;
            if (!space && !middle && (attached || e.button !== 0)) return;
            // Not paint: paint.ts never sees this pointer.
            e.stopImmediatePropagation();
            e.preventDefault();
            startDrag(e);
        },
        { capture: true },
    );
    boardEl.addEventListener(
        'pointermove',
        (e) => {
            pointerAt = [e.clientX, e.clientY];
            if (touches.has(e.pointerId)) {
                touches.set(e.pointerId, [e.clientX, e.clientY]);
                if (pinchFrom && touches.size === 2)
                    return setView(pinch(pinchFrom.view, pinchFrom.at, spread(), box.w, box.h));
            }
            if (drag?.id !== e.pointerId) return;
            setView(panBy(view, e.clientX - drag.x, e.clientY - drag.y, box.w, box.h));
            drag.x = e.clientX;
            drag.y = e.clientY;
        },
        { capture: true, passive: true },
    );
    const release = (e: PointerEvent) => {
        touches.delete(e.pointerId);
        if (touches.size < 2) pinchFrom = null;
        if (drag?.id === e.pointerId) {
            drag = null;
            el.classList.remove('is-grabbing');
        }
    };
    for (const type of ['pointerup', 'pointercancel'] as const)
        boardEl.addEventListener(type, release, { capture: true });
    boardEl.addEventListener('pointerleave', () => (pointerAt = null));
    // The middle button would start the browser's autoscroll.
    boardEl.addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault());

    // The map: press or drag on it to centre the view there.
    let mapBox: DOMRect | null = null;
    const mapTo = (e: PointerEvent) => {
        const k = box.w / mapW;
        setView(
            centerOn(
                view,
                (e.clientX - mapBox!.left) * k,
                (e.clientY - mapBox!.top) * k,
                box.w,
                box.h,
            ),
        );
    };
    mapEl.addEventListener('pointerdown', (e) => {
        mapBox = mapCv.getBoundingClientRect();
        mapEl.setPointerCapture(e.pointerId);
        e.preventDefault();
        mapTo(e);
    });
    mapEl.addEventListener('pointermove', (e) => {
        if (mapBox && mapEl.hasPointerCapture(e.pointerId)) mapTo(e);
    });
    mapEl.addEventListener('lostpointercapture', () => (mapBox = null));

    // ── The spot menu ────────────────────────────────────────────────────────────────────────
    spotsMenu.addEventListener('toggle', () => {
        if (spotsMenu.matches(':popover-open')) drawThumbs();
    });
    for (const r of radios('canvas-spot'))
        r.addEventListener('change', () => {
            const s = SURFACES.find((x) => x.id === r.value);
            if (!r.checked || !s) return;
            settings.surface = s.id;
            save();
            syncUi();
            // Each spot keeps its own paint: switching re-attaches the board under the spot's key.
            if (attached) attach();
            else drawBg();
        });
    for (const r of radios('canvas-wear'))
        r.addEventListener('change', () => {
            const w = WEARS.find((x) => x.id === r.value);
            if (!r.checked || !w) return;
            settings.wear = w.id as WearId;
            save();
            drawBg();
            drawThumbs();
        });
    $('[data-canvas-shuffle]').addEventListener('click', () => {
        const id = settings.surface;
        settings.seeds = { ...settings.seeds, [id]: (Math.random() * 2 ** 32) >>> 0 };
        save();
        drawBg();
        paintInto(thumbs.get(id)!, id, THUMB[0], THUMB[1]);
    });

    // ── Export ───────────────────────────────────────────────────────────────────────────────
    function exportPng(): void {
        const { cols, rows } = grid;
        if (!cols) return;
        const out = document.createElement('canvas');
        out.width = cols * 2 * EXPORT_DOT;
        out.height = rows * 2 * EXPORT_DOT;
        const ctx = out.getContext('2d')!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(bg, 0, 0, out.width, out.height);
        // The spot alone if there's no paint engine (reduced motion).
        if (attached) window.slPaint?.drawPaint(ctx, EXPORT_DOT);
        const name = `graffiti-${settings.surface}-${new Date().toISOString().slice(0, 10)}.png`;
        out.toBlob((blob) => {
            if (!blob) return say('The export failed. Try again?');
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = name;
            el.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
            say(`Exported ${name}`);
        }, 'image/png');
    }
    $('[data-canvas-export]').addEventListener('click', exportPng);

    // ── Theme and motion ─────────────────────────────────────────────────────────────────────
    new MutationObserver((records) => {
        if (records.some((r) => r.attributeName === 'data-reduce-motion')) {
            // paint.ts leaves the board by itself when motion goes off; when it's back, paint again.
            if (motionOff()) attached = false;
            else if (window.slPaint) attach();
            else askForPaint();
            syncUi();
        }
        if (records.some((r) => r.attributeName === 'data-theme')) {
            resolvePalette();
            drawBg();
            if (spotsMenu.matches(':popover-open')) drawThumbs();
        }
    }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-reduce-motion'] });

    // Another tab may have changed the settings: they're read on every load.
    settings = readCanvasSettings(readStore('local', CANVAS_KEY));
    resolvePalette();
    syncUi();
    setGrid(measure());
    // Once the page has parsed, site.js is listening: ask it for paint (or attach, if it's here).
    const start = () => (window.slPaint ? attach() : askForPaint());
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
}
