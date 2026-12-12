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
            el: boardEl,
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
                    ? 'One finger sprays. Your canvas is kept until you clear it.'
                    : 'Drag to spray, [ and ] for width, Ctrl+Z to undo. Your canvas is kept until you clear it.',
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
        if (!attached) setGrid(measure());
    }).observe(boardEl);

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
