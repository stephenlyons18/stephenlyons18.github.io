/* ============================================================
   paint.ts: spray paint over the page (R53). Lazy: site.ts loads it on first use (the corner kit,
   its menu, or the P key), or on idle when this page has kept paint. Never under reduced motion.

   - Paint mode is off until switched on (the corner can, the menu, or P). Off, the site and its
     cursor behave exactly as they do without it. On, a capture layer under the header takes the
     pointer: one pointer sprays, and on touch two fingers scroll.
   - In paint mode the mouse cursor is a dotted pixel ring the size of the spray, hollow so fresh
     paint shows through it. Shift + wheel resizes it; that listener is only bound while Shift is
     down in paint mode, so plain scrolling never waits on JS.
   - The grid, shades, fading and drips are pure (src/lib/paint/); this file draws the cells they
     report into chunk canvases, one 3px dither dot per canvas pixel, scaled up crisp.
   - One rAF loop, only while something is moving: a held can, a running drip, or paint fading out.
     It stops by itself when the page is still (ux.spec: no idle rAF).
   - Undo (R98): each stroke (with the drips it starts) and each Clear is a step. Ctrl/Cmd + Z
     undoes, Ctrl/Cmd + Shift + Z or Ctrl + Y redoes, and the kit (or the canvas bar) has a button.
   ============================================================ */

import {
    CAPS,
    DRIPS,
    PAINT_ART_KEY,
    PAINT_KEY,
    PAINT_TIP_KEY,
    PAINT_TOKENS,
    SIZE,
    capRadius,
    farOf,
    readSettings,
    widthLabel,
    type CapId,
    type DripsId,
    FLOWS,
    type FlowId,
} from '../data/paint';
import { rng } from '../lib/ansi/grid';
import { buildShades } from '../lib/paint/build';
import { Drips } from '../lib/paint/drips';
import {
    BL,
    BR,
    CAP_PROFILES,
    COVER_GAIN,
    capDist,
    capFlow,
    chillAfter,
    pressure,
    sputter,
    TL,
    TR,
    cssToHex,
    DIAL_R,
    dialRing,
    hexToPixel,
    nibPath,
    normalAngle,
    normalizeHex,
    stamp,
} from '../lib/paint/spray';
import { canZip, fromB64, gunzip, gzip, toB64 } from '../lib/paint/pack';
import { CELL_BYTES, CHUNK_ROWS, Surface, cellPx, type Chunk } from '../lib/paint/surface';
import { History, Step } from '../lib/paint/undo';
import type { BoardOpts, PaintApi } from './paintApi';
import { clearStore, readStore, writeStore } from './storage';

declare global {
    interface Window {
        slPaint?: PaintApi;
    }
}

const root = document.documentElement;
const motionOff = () => root.hasAttribute('data-reduce-motion');
let settings = readSettings(readStore('local', PAINT_KEY));
const saveSettings = () => writeStore('local', PAINT_KEY, JSON.stringify(settings));
let customHex = settings.color.startsWith('#') ? settings.color : '#ff3d9a';
const threshold = () => DRIPS.find((d) => d.id === settings.drips)!.threshold;

// ── Colour: a theme token (resolved once per theme change, never per frame) or a custom hex ──
let colorHex = '#22c7ff';
const isToken = (v: string) => PAINT_TOKENS.some((t) => t.token === v);
function resolveColor(): void {
    // Only ever a normalised #rrggbb: a known token's computed value, or a custom hex.
    colorHex =
        (isToken(settings.color)
            ? cssToHex(getComputedStyle(root).getPropertyValue(settings.color))
            : normalizeHex(settings.color)) ?? colorHex;
    root.style.setProperty('--paint-color', colorHex);
    drawRing();
    drawPreview();
}

// ── The surface: a document-sized layer of chunk canvases ────────────────────────────────────
let layer: HTMLDivElement | null = null;
let surface = new Surface(0, 0);
let drips = new Drips(surface);
/** Undo and redo for what's being painted (R98): the page's, or the board's while one is open. */
let history = new History();
/** The Flow option's viscosity, for every Drips the page makes. */
const viscosity = () => FLOWS.find((f) => f.id === settings.flow)!;
drips.viscosity = viscosity();
surface.fading = !settings.keep;
/** CSS px per cell (two dither dots), snapped so a dot is whole device pixels. */
let cell = 6;
let layerX = 0;
let layerY = 0;
const rnd = rng((Math.random() * 2 ** 32) >>> 0);

interface Tile {
    cv: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    img: ImageData;
    px: Uint32Array;
    w: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
let tiles = new Map<number, Tile>();
/** Pixels per palette index and shade of build (R103), worked out once per colour. */
const pixels: number[][] = [];
const pixelHex: string[] = [];

function ensureLayer(): void {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'paint-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    measure();
    // The body changes height as content loads or the window resizes: re-grid, keeping the paint.
    let queued = false;
    new ResizeObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => ((queued = false), measure()));
    }).observe(layer);
}

function measure(): void {
    if (!layer) return;
    const dpr = window.devicePixelRatio || 1;
    const next = cellPx(dpr);
    const r = layer.getBoundingClientRect();
    // A board (canvas mode) is fixed on screen: its cells are counted from its client box.
    layerX = r.left + (board ? 0 : window.scrollX);
    layerY = r.top + (board ? 0 : window.scrollY);
    // A board's layout size, not its zoomed one (R100): offsetWidth ignores the view's transform.
    const cols = Math.floor((board ? layer.offsetWidth : r.width) / next);
    const rows = Math.floor((board ? layer.offsetHeight : r.height) / next);
    if (cols === surface.cols && rows === surface.rows && next === cell) return;
    const now = performance.now() / 1000;
    const had = surface.chunks.size ? surface.serialize(now) : null;
    const scale = cell / next;
    const fading = surface.fading;
    // Deleting the entry being visited is safe in a Map's for-of.
    for (const i of tiles.keys()) dropTile(i);
    // Steps index cells by row × cols and colours by palette index: only a change of width or cell
    // size un-aligns them (the page growing or shrinking, as a phone page does while it loads,
    // keeps them, and the stroke going on).
    const recording = surface.step;
    const aligned = cols === surface.cols && next === cell;
    const palette = surface.palette.slice(1);
    cell = next;
    surface = new Surface(cols, rows);
    surface.fading = fading;
    surface.palette.push(...palette);
    drips = new Drips(surface);
    drips.viscosity = viscosity();
    if (had) surface.load(had.palette, had.data, now, scale);
    if (aligned) surface.step = recording;
    else {
        history.clear();
        syncUndo();
    }
    board?.onGrid(cols, rows, cell);
    wake();
}

function tileFor(c: Chunk): Tile {
    let t = tiles.get(c.index);
    if (t) return t;
    const rowsIn = Math.min(CHUNK_ROWS, surface.rows - c.index * CHUNK_ROWS);
    const cv = document.createElement('canvas');
    cv.width = surface.cols * 2;
    cv.height = rowsIn * 2;
    cv.style.cssText = `top:${c.index * CHUNK_ROWS * cell}px;width:${surface.cols * cell}px;height:${rowsIn * cell}px`;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(cv.width, cv.height);
    t = {
        cv,
        ctx,
        img,
        px: new Uint32Array(img.data.buffer),
        w: cv.width,
        x0: Infinity,
        y0: Infinity,
        x1: -1,
        y1: -1,
    };
    layer!.appendChild(cv);
    tiles.set(c.index, t);
    return t;
}

function dropTile(index: number): void {
    tiles.get(index)?.cv.remove();
    tiles.delete(index);
}

function pixelOf(i: number, tier: number): number {
    const hex = surface.palette[i]!;
    if (pixelHex[i] !== hex) {
        pixelHex[i] = hex;
        pixels[i] = buildShades(hex).map(hexToPixel);
    }
    return pixels[i]![tier]!;
}

function drawCell(
    c: Chunk,
    x: number,
    y: number,
    mask: number,
    color: number,
    under: number,
    underColor: number,
    tier: number,
    underTier: number,
): void {
    const t = tileFor(c);
    const p = mask ? pixelOf(color, tier) : 0;
    const u = under ? pixelOf(underColor, underTier) : 0;
    const o = y * 2 * t.w + x * 2;
    // Top coat dots, then the under layer through the gaps (the two masks never overlap).
    t.px[o] = mask & TL ? p : under & TL ? u : 0;
    t.px[o + 1] = mask & TR ? p : under & TR ? u : 0;
    t.px[o + t.w] = mask & BL ? p : under & BL ? u : 0;
    t.px[o + t.w + 1] = mask & BR ? p : under & BR ? u : 0;
    if (x * 2 < t.x0) t.x0 = x * 2;
    if (x * 2 + 1 > t.x1) t.x1 = x * 2 + 1;
    if (y * 2 < t.y0) t.y0 = y * 2;
    if (y * 2 + 1 > t.y1) t.y1 = y * 2 + 1;
}

function flush(): void {
    for (const t of tiles.values()) {
        if (t.x1 < 0) continue;
        t.ctx.putImageData(t.img, 0, 0, t.x0, t.y0, t.x1 - t.x0 + 1, t.y1 - t.y0 + 1);
        t.x0 = t.y0 = Infinity;
        t.x1 = t.y1 = -1;
    }
}

// ── The loop: only while something moves ────────────────────────────────────────────────────
let raf = 0;
let last = 0;
function wake(): void {
    if (!raf) raf = requestAnimationFrame(frame);
}
function frame(ms: number): void {
    raf = 0;
    const now = ms / 1000;
    const dt = last ? Math.min(0.05, Math.max(0, now - last)) : 1 / 60;
    last = now;
    if (stroke) sprayFrame(dt, now);
    const running = drips.step(dt, now);
    const fading = surface.update(now, drawCell, (c) => dropTile(c.index));
    flush();
    if (board && (stroke || running)) boardDirty = true;
    if (stroke || running || fading) wake();
    else {
        last = 0;
        // Fading paint that has all gone leaves nothing to undo.
        if (surface.fading && history.canUndo) {
            history.clear();
            syncUndo();
        }
        // The board is kept as soon as it's still (not only when the page goes away).
        if (board && boardDirty) void saveBoard();
    }
}

// ── Spraying ─────────────────────────────────────────────────────────────────────────────────
interface Stroke {
    id: number;
    x: number;
    y: number;
    pts: number[];
    /** A pen's flow from its pressure (0.25–1.75); 1 for mouse and touch. */
    pressure: number;
    /** Has a frame sprayed it yet? */
    sprayed: boolean;
    /** When it started (ms). */
    t0: number;
}
/** A second finger this soon after the first means two fingers (a pinch), not paint. */
const DAB_MS = 250;
let stroke: Stroke | null = null;

/** Client point → cell coordinates (fractional); on a zoomed board, back through its view (R100). */
function toCell(cx: number, cy: number): [number, number] {
    const v = board?.view?.();
    if (v) return [(cx - v.x) / v.z / cell, (cy - v.y) / v.z / cell];
    return [
        (cx + (board ? 0 : window.scrollX) - layerX) / cell,
        (cy + (board ? 0 : window.scrollY) - layerY) / cell,
    ];
}
/** On screen, a cell is this many times its size (a zoomed board, R100). */
const zoom = () => board?.view?.().z ?? 1;

/** The spray radius in cells for the current cap and width. */
const radius = () => capRadius(settings.cap, settings.size);

/**
 * The chisel's nib angle (R101): the setting, or while a pen that reports barrel rotation is
 * spraying, the setting turned by the pen's twist (clockwise twist turns the nib clockwise).
 */
let penTwist: number | null = null;
const nibAngle = () => normalAngle(settings.angle - (penTwist ?? 0));
function readTwist(e: PointerEvent): void {
    if (e.pointerType !== 'pen') penTwist = null;
    // 0 is also "this pen doesn't report it": only a pen that has turned at all counts.
    else if (e.twist || penTwist !== null) penTwist = e.twist;
    else return;
    if (settings.cap === 'chisel') drawRing();
}

// ── Can pressure (R94): a long spray cools the can; it recovers while the button is up ───────────
let chill = 0;
let chillT = 0;
let coldTold = false;
function cool(now: number, spraying: boolean): void {
    chill = chillAfter(chill, Math.max(0, now - chillT), spraying);
    chillT = now;
    if (spraying && !coldTold && pressure(chill) < 0.8) {
        coldTold = true;
        say('The can is getting cold: let go for a moment and it warms back up.');
    }
}

function sprayAt(cx: number, cy: number, dt: number, now: number, color: number): void {
    const cap = CAP_PROFILES[settings.cap];
    const far = farOf(settings.size);
    const r = radius();
    // Thin caps lay more paint per cell, wide ones (held farther) less; a pen's pressure opens the
    // valve, and a cold can (R94) has less to give and sputters. The block pen isn't a spray.
    const can = cap.pen ? 1 : pressure(chill);
    const sp = cap.pen ? 0 : sputter(can);
    const press = (stroke?.pressure ?? 1) * can;
    const { cover: kc, wet: kw } = capFlow(r, cap);
    const th = threshold();
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    stamp(
        cap,
        r,
        rnd,
        (dx, dy, w) => {
            // Sputter: droplets drop out of the pass, and now and then come out as a heavy spit.
            if (sp && rnd() < sp) {
                if (rnd() > 0.12) return;
                w *= 3;
            }
            const x = x0 + dx;
            const y = y0 + dy;
            const flow = cap.flow * press * dt * w;
            const wet = surface.deposit(
                x,
                y,
                cap.pen ? w : flow * kc * COVER_GAIN,
                flow * kw,
                color,
                now,
                cap.build,
            );
            if (wet > th) {
                surface.setWet(x, y, th);
                drips.overflow(x, y, wet - th, color);
            }
        },
        far,
        nibAngle(),
    );
}

/**
 * One frame of spray along the pointer's path since the last frame. Spray is laid down by time,
 * not distance: a slow pass leaves a thick coat, a fast one a thin speckle, and holding still
 * keeps building until it runs.
 */
function sprayFrame(dt: number, now: number): void {
    const s = stroke!;
    s.sprayed = true;
    cool(now, true);
    const color = surface.colorIndex(colorHex);
    const path = [s.x, s.y, ...s.pts];
    s.pts.length = 0;
    s.x = path[path.length - 2]!;
    s.y = path[path.length - 1]!;
    const cells: number[] = [];
    for (let i = 0; i < path.length; i += 2) cells.push(...toCell(path[i]!, path[i + 1]!));
    let total = 0;
    for (let i = 2; i < cells.length; i += 2)
        total += Math.hypot(cells[i]! - cells[i - 2]!, cells[i + 1]! - cells[i - 1]!);
    if (total < 0.01) {
        sprayAt(cells[0]!, cells[1]!, dt, now, color);
        return;
    }
    const stepLen = Math.max(0.5, radius() * (CAP_PROFILES[settings.cap].chisel ?? 1) * 0.4);
    for (let i = 2; i < cells.length; i += 2) {
        const [ax, ay, bx, by] = [cells[i - 2]!, cells[i - 1]!, cells[i]!, cells[i + 1]!];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.001) continue;
        const n = Math.ceil(len / stepLen);
        const share = (dt * (len / total)) / n;
        for (let k = 1; k <= n; k++)
            sprayAt(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, share, now, color);
    }
}

// ── Paint mode and the capture layer ────────────────────────────────────────────────────────
let on = false;
const capture = document.createElement('div');
capture.className = 'paint-capture';
capture.hidden = true;
capture.setAttribute('aria-hidden', 'true');
document.body.appendChild(capture);

const kit = document.querySelector<HTMLElement>('[data-paint-kit]');
const can = kit?.querySelector<HTMLButtonElement>('[data-paint-toggle]');
const menu = document.getElementById('paint-menu');
const toastEl = kit?.querySelector<HTMLElement>('[data-paint-toast]');
const onSwitch = menu?.querySelector<HTMLInputElement>('[data-paint-on]');
let usedTouch = matchMedia('(pointer: coarse)').matches;

let toastTimer = 0;
function toast(msg: string): void {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('is-on'), 3800);
}

function setOn(v: boolean): void {
    if (v && motionOff()) return;
    on = v;
    if (v) ensureLayer();
    else endStroke();
    capture.hidden = !v;
    if (!v) bindWheel(false);
    showRing();
    can?.setAttribute('aria-pressed', String(v));
    if (onSwitch) onSwitch.checked = v;
    toast(
        v
            ? usedTouch
                ? 'Paint on: one finger sprays, two fingers scroll. Tap the can to stop.'
                : 'Paint on: drag to spray. P or Esc to stop.'
            : 'Paint off.',
    );
}

/** Pen pressure → flow; a mouse or finger reports no real pressure. */
const penFlow = (e: PointerEvent) =>
    e.pointerType === 'pen' && e.pressure > 0 ? 0.25 + 1.5 * e.pressure : 1;

const pointers = new Map<number, [number, number]>();
let pan: number | null = null;
const mid = () => {
    let y = 0;
    for (const p of pointers.values()) y += p[1];
    return y / pointers.size;
};

function onDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    usedTouch = e.pointerType === 'touch';
    readTwist(e);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (pointers.size === 1) {
        stroke = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            pts: [],
            pressure: penFlow(e),
            sprayed: false,
            t0: performance.now(),
        };
        ring.classList.add('is-spraying');
        // Everything this stroke changes, and the runs it starts, is one undo step.
        surface.step = history.begin();
        // The can warmed up while the button was up.
        cool(performance.now() / 1000, false);
        if (e.pointerType !== 'touch') showTip();
        wake();
    } else {
        // A second finger: this is a scroll, not paint (on a board, a pinch or a pan: R100). Its
        // first finger landed a moment ago, so its dab wasn't meant: take it back.
        const dab = !!board && !!stroke && performance.now() - stroke.t0 < DAB_MS && surface.step;
        endStroke();
        // Only if the dab left paint (an empty step is dropped, and the one below isn't the dab's).
        if (dab && history.done.at(-1) === dab) {
            undo();
            history.undone.pop(); // nor can redo bring it back
            syncUndo();
        }
        if (!board) pan = mid();
    }
    e.preventDefault();
}
function onMove(e: PointerEvent): void {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pan !== null) {
        const m = mid();
        // Instant: the page uses smooth scrolling, but this follows the fingers.
        window.scrollTo({ top: window.scrollY - (m - pan), behavior: 'instant' });
        pan = m;
        return;
    }
    if (!stroke || e.pointerId !== stroke.id) return;
    stroke.pressure = penFlow(e);
    if (e.pointerType === 'pen') readTwist(e);
    const events = 'getCoalescedEvents' in e ? e.getCoalescedEvents() : [];
    for (const c of events.length ? events : [e]) stroke.pts.push(c.clientX, c.clientY);
}
const lift = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (stroke?.id === e.pointerId) {
        // A quick dab or flick can start and end between two frames: spray what the loop
        // hasn't, or it leaves no paint at all. (Not when the browser cancels the pointer.)
        if (e.type === 'pointerup' && (stroke.pts.length || !stroke.sprayed)) {
            sprayFrame(1 / 60, performance.now() / 1000);
            wake();
        }
        endStroke();
    }
    if (pointers.size < 2) pan = null;
};
function bindCapture(el: HTMLElement): void {
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', lift);
    el.addEventListener('pointercancel', lift);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindCapture(capture);

function endStroke(): void {
    stroke = null;
    ring.classList.remove('is-spraying');
    if (surface.step) {
        history.end(surface.step);
        // Kept (it changed something): runs still going are part of it from now on (R102).
        if (history.done.at(-1) === surface.step) drips.adopt(surface.step);
        surface.step = null;
        syncUndo();
    }
}

// ── Undo and redo (R98) ──────────────────────────────────────────────────────────────────────
/** One step back (or, with `redo`, forward again): its runs stop, its cells swap back. */
function undo(redo = false): void {
    endStroke();
    const s = redo ? history.redo() : history.undo();
    if (!s) return;
    drips.drop(s);
    surface.swap(s, (c) => dropTile(c.index));
    if (board) boardDirty = true;
    else if (s.chunks && keeping()) saveArt();
    syncUndo();
    wake();
}
/** The undo buttons: the kit's shows only when there's something to undo; the canvas bar's greys out. */
function syncUndo(): void {
    const any = history.canUndo;
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-paint-undo]')) {
        if (b.dataset.paintUndo === 'hide') b.hidden = !any;
        else b.disabled = !any;
    }
}
document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-paint-undo]')) undo();
});

// ── The spray cursor ─────────────────────────────────────────────────────────────────────────
const ring = document.createElement('div');
ring.className = 'spray-ring';
ring.hidden = true;
ring.setAttribute('aria-hidden', 'true');
ring.innerHTML =
    '<svg class="spray-ring__art" shape-rendering="crispEdges"></svg>' +
    '<p class="spray-ring__tip" hidden><kbd>Shift</kbd> + scroll to resize</p>';
document.body.appendChild(ring);
const ringArt = ring.firstElementChild as SVGSVGElement;
// The dots are two paths, built once and updated by attribute: no markup is ever parsed from data.
const [inkPath, paintPath] = [0, 1].map(() =>
    ringArt.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')),
) as [SVGPathElement, SVGPathElement];
inkPath.style.fill = 'var(--title-ink)';
const tip = ring.lastElementChild as HTMLElement;
let ringKey = '';
/** The pointer is over the paint surface (the capture layer), the only place the ring shows. */
let overSurface = false;

/**
 * The ring, in dither dots: the spray's reach as a dotted outline, nothing inside, so fresh paint
 * shows through it. Dots run paint colour, ink, gap, so it reads on any colour
 * (including its own paint).
 */
function drawRing(): void {
    const cap = CAP_PROFILES[settings.cap];
    // Never smaller than a few dots, so a needle still has a ring to aim with.
    const r = Math.max(0.75, radius());
    const angle = nibAngle();
    const z = zoom();
    const key = `${settings.cap}|${r}|${colorHex}|${cell}|${z}|${cap.chisel ? angle : ''}`;
    if (key === ringKey) return;
    ringKey = key;
    // A dot on screen: bigger on a zoomed board, so the ring is the spray's real reach.
    const dot = (cell * z) / 2;
    const n = Math.ceil(r * 2) + 1;
    // Dot (x, y) is inside the spray's shape: the block's square, or the cap's ring (d = 1).
    const inside = cap.square
        ? (x: number, y: number) => Math.max(Math.abs(x), Math.abs(y)) <= (r - 0.5) * 2
        : (x: number, y: number) => capDist(cap, x / 2, y / 2, r, angle) <= 1;
    let paint = '';
    let ink = '';
    for (let y = -n; y <= n; y++)
        for (let x = -n; x <= n; x++) {
            // The outline: dots inside the spray's shape with a neighbour outside it.
            if (!inside(x, y)) continue;
            if (inside(x + 1, y) && inside(x - 1, y) && inside(x, y + 1) && inside(x, y - 1))
                continue;
            // paint, ink, gap: dotted, and readable on the wall, on paint, and on its own colour.
            const k = (((x + y) % 3) + 3) % 3;
            if (k === 0) paint += `M${x - 0.5} ${y - 0.5}h1v1h-1z`;
            else if (k === 1) ink += `M${x - 0.5} ${y - 0.5}h1v1h-1z`;
        }
    const px = (2 * n + 1) * dot;
    ringArt.setAttribute('viewBox', `${-n - 0.5} ${-n - 0.5} ${2 * n + 1} ${2 * n + 1}`);
    ringArt.setAttribute('width', String(px));
    ringArt.setAttribute('height', String(px));
    inkPath.setAttribute('d', ink);
    paintPath.setAttribute('d', paint);
    paintPath.style.fill = colorHex;
    ring.style.setProperty('--ring-r', `${px / 2}px`);
}

// Mouse and pen only, and only in paint mode over the page: everywhere else the normal cursor.
const showRing = () =>
    (ring.hidden = !((on || !!board) && (overSurface || stroke) && !motionOff()));
window.addEventListener(
    'pointermove',
    (e) => {
        if (e.pointerType === 'touch') return void (ring.hidden = true);
        ring.style.transform = `translate3d(${e.clientX}px,${e.clientY}px,0)`;
        showRing();
    },
    { passive: true },
);
document.addEventListener(
    'pointerover',
    (e) => {
        if (e.pointerType === 'touch') return;
        overSurface = e.target === capture || (!!board && e.target === board.capture);
        showRing();
    },
    { passive: true },
);
document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) {
        overSurface = false;
        showRing();
    }
});

// ── Size: the menu slider, [ and ], and Shift + wheel ──────────────────────────────────────
function setSize(n: number): void {
    const v = Math.min(SIZE.max, Math.max(SIZE.min, Math.round(n)));
    if (v === settings.size) return;
    settings.size = v;
    saveSettings();
    drawRing();
    syncMenu();
}

/** The chisel's nib angle (R101): the dial, Alt + scroll, Shift + [ ]. */
function setAngle(n: number): void {
    const v = normalAngle(n);
    if (v === settings.angle) return;
    settings.angle = v;
    saveSettings();
    drawRing();
    syncMenu();
}

let tipDone = readStore('local', PAINT_TIP_KEY) === '1';
function showTip(): void {
    if (!tipDone) tip.hidden = false;
}

/** Something under the pointer that scrolls sideways keeps Shift + wheel. */
function scrollsSideways(t: EventTarget | null): boolean {
    for (
        let el = t instanceof Element ? t : null;
        el && el !== document.body;
        el = el.parentElement
    ) {
        if (el.scrollWidth <= el.clientWidth) continue;
        if (/auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
}

let wheelAcc = 0;
/** Alt + scroll turned the nib during this Alt press (its keyup mustn't open a menu bar). */
let altTurned = false;
function onWheel(e: WheelEvent): void {
    if (!(on || board) || e.ctrlKey || e.metaKey) return;
    let d = e.deltaY || e.deltaX; // browsers differ in which one Shift turns the wheel into
    if (e.deltaMode === 1) d *= 16;
    else if (e.deltaMode === 2) d *= 400;
    // Alt + scroll turns the chisel's nib (R101), 15° a notch; wheel up turns it anticlockwise.
    if (e.altKey && !e.shiftKey) {
        if (settings.cap !== 'chisel') return;
        e.preventDefault();
        altTurned = true;
        wheelAcc += d;
        while (Math.abs(wheelAcc) >= 60) {
            setAngle(settings.angle + (wheelAcc < 0 ? 15 : -15));
            wheelAcc -= Math.sign(wheelAcc) * 60;
        }
        return;
    }
    if (!e.shiftKey || scrollsSideways(e.target)) return;
    e.preventDefault();
    wheelAcc += d;
    while (Math.abs(wheelAcc) >= 60) {
        setSize(settings.size + (wheelAcc < 0 ? 1 : -1)); // wheel up grows it
        wheelAcc -= Math.sign(wheelAcc) * 60;
        if (!tipDone) {
            tipDone = true;
            tip.hidden = true;
            writeStore('local', PAINT_TIP_KEY, '1');
        }
    }
}
let wheelBound = false;
const bindWheel = (v: boolean) => {
    if (v === wheelBound) return;
    wheelBound = v;
    wheelAcc = 0;
    if (v) window.addEventListener('wheel', onWheel, { passive: false });
    else window.removeEventListener('wheel', onWheel);
};

const typing = (t: EventTarget | null) =>
    t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]');

/** Shift + [ and Shift + ] turn the chisel's nib 15° (R101); true if the key was one of them. */
function turnKey(e: KeyboardEvent): boolean {
    if (!e.shiftKey || (e.code !== 'BracketLeft' && e.code !== 'BracketRight')) return false;
    if (settings.cap === 'chisel')
        setAngle(settings.angle + (e.code === 'BracketRight' ? -15 : 15));
    return true;
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Shift' || e.key === 'Alt') {
        if (e.key === 'Alt') altTurned = false;
        return bindWheel(on || !!board);
    }
    // Undo and redo, unless a field or the terminal has the keys (their own undo wins).
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !motionOff() && !typing(e.target)) {
        const k = e.key.toLowerCase();
        const redo = (k === 'z' && e.shiftKey) || (k === 'y' && !e.metaKey);
        if ((k === 'z' || redo) && !document.querySelector('.terminal-overlay.active')) {
            if (!(redo ? history.canRedo : history.canUndo)) return;
            e.preventDefault();
            undo(redo);
        }
        return;
    }
    if (motionOff() || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    // On a board (the canvas page) paint is always on: P and Escape have nothing to switch.
    if (turnKey(e)) return;
    if (board) {
        if (e.key === '[') setSize(settings.size - 1);
        else if (e.key === ']') setSize(settings.size + 1);
        return;
    }
    if (document.querySelector('.terminal-overlay.active')) return;
    if (e.key === 'p' || e.key === 'P') setOn(!on);
    else if (e.key === 'Escape' && on && !document.querySelector(':popover-open')) setOn(false);
    else if (e.key === '[') setSize(settings.size - 1);
    else if (e.key === ']') setSize(settings.size + 1);
});
document.addEventListener('keyup', (e) => {
    if (e.key === 'Alt' && altTurned) e.preventDefault();
    if ((e.key === 'Shift' && !e.altKey) || (e.key === 'Alt' && !e.shiftKey)) bindWheel(false);
});
window.addEventListener('blur', () => bindWheel(false));

// ── The menu ─────────────────────────────────────────────────────────────────────────────────
const q = <T extends Element>(sel: string) => menu?.querySelector<T>(sel) ?? null;
const radios = (name: string) => [
    ...(menu?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ?? []),
];
const wheel = q<HTMLInputElement>('[data-paint-wheel]');
const hex = q<HTMLInputElement>('[data-paint-hex]');
const sizeInput = q<HTMLInputElement>('[data-paint-size]');
const sizeOut = q<HTMLOutputElement>('[data-paint-size-value]');
const keep = q<HTMLInputElement>('[data-paint-keep]');
const keepHint = q<HTMLElement>('[data-paint-keep-hint]');
const customTile = q<HTMLElement>('[data-paint-custom-tile]');
const capHint = q<HTMLElement>('[data-paint-cap-hint]');
const nibRow = q<HTMLElement>('[data-paint-nib]');
// The nib dial (R101): fixed markup, no data in it; its cells are drawn below.
if (nibRow)
    nibRow.innerHTML =
        '<div class="paint-dial" role="slider" tabindex="0" aria-label="Nib angle" aria-valuemin="0" aria-valuemax="179" data-paint-angle>' +
        `<svg viewBox="${-DIAL_R - 0.5} ${-DIAL_R - 0.5} ${2 * DIAL_R + 1} ${2 * DIAL_R + 1}" width="60" height="60" aria-hidden="true" shape-rendering="crispEdges">` +
        '<path class="paint-dial__ring"></path><path class="paint-dial__nib"></path></svg></div>' +
        '<p class="paint-nib__text"><span class="paint-group__label">Nib <output data-paint-angle-value></output></span>' +
        '<span class="paint-group__hint">Drag the dial<span class="only-kbd">, or hold Alt and scroll, or press Shift + [ and ]</span>.</span></p>';
const dial = q<HTMLElement>('[data-paint-angle]');
const dialNib = q<SVGPathElement>('.paint-dial__nib');
q('.paint-dial__ring')?.setAttribute('d', dialRing());
const angleOut = q<HTMLOutputElement>('[data-paint-angle-value]');

function syncMenu(): void {
    for (const r of radios('paint-color'))
        r.checked = settings.color.startsWith('#')
            ? r.value === 'custom'
            : r.value === settings.color;
    for (const r of radios('paint-cap')) r.checked = r.value === settings.cap;
    if (capHint) capHint.textContent = CAPS.find((c) => c.id === settings.cap)!.desc;
    if (nibRow) nibRow.hidden = settings.cap !== 'chisel';
    if (
        dial &&
        (dial.getAttribute('aria-valuenow') !== String(settings.angle) ||
            !dialNib?.getAttribute('d'))
    ) {
        dial.setAttribute('aria-valuenow', String(settings.angle));
        dial.setAttribute('aria-valuetext', `${settings.angle}°`);
        dialNib?.setAttribute('d', nibPath(settings.angle));
        if (angleOut) angleOut.textContent = `${settings.angle}°`;
        drawPreview();
    }
    for (const r of radios('paint-drips')) r.checked = r.value === settings.drips;
    for (const r of radios('paint-flow')) r.checked = r.value === settings.flow;
    if (wheel) wheel.value = customHex;
    if (hex && document.activeElement !== hex) hex.value = customHex;
    customTile?.style.setProperty('--sw', customHex);
    if (sizeInput) sizeInput.value = String(settings.size);
    if (sizeOut) sizeOut.textContent = widthLabel(settings.cap, settings.size);
    if (keep) keep.checked = keeping();
    if (keepHint)
        keepHint.textContent = keeping()
            ? board
                ? 'On: this canvas stays, even after you leave, until you clear it'
                : 'On: paint stays on this page until you clear it or reload'
            : 'Off: paint fades a moment after it lands';
    if (onSwitch) onSwitch.checked = on;
}

function apply(): void {
    saveSettings();
    resolveColor();
    syncMenu();
}

const setCustom = (h: string) => {
    customHex = h;
    settings.color = h;
    apply();
};

for (const r of radios('paint-color'))
    r.addEventListener('change', () => {
        if (!r.checked) return;
        if (r.value === 'custom') settings.color = customHex;
        else if (isToken(r.value)) settings.color = r.value;
        else return;
        apply();
    });
wheel?.addEventListener('input', () => {
    const h = normalizeHex(wheel.value);
    if (h) setCustom(h);
});
hex?.addEventListener('input', () => {
    const h = normalizeHex(hex.value);
    hex.setAttribute('aria-invalid', String(!h));
    if (h) setCustom(h);
});
hex?.addEventListener('blur', () => ((hex.value = customHex), hex.removeAttribute('aria-invalid')));
for (const r of radios('paint-cap'))
    r.addEventListener('change', () => {
        if (r.checked && CAPS.some((c) => c.id === r.value)) settings.cap = r.value as CapId;
        apply();
    });
for (const r of radios('paint-drips'))
    r.addEventListener('change', () => {
        if (r.checked && DRIPS.some((d) => d.id === r.value)) settings.drips = r.value as DripsId;
        apply();
    });
// Bound once (R94: these used to be added inside syncMenu, so every menu sync added another set,
// and each change ran apply() once per set: doubling with every Flow change).
for (const r of radios('paint-flow'))
    r.addEventListener('change', () => {
        if (r.checked && FLOWS.some((f) => f.id === r.value)) settings.flow = r.value as FlowId;
        drips.viscosity = viscosity();
        apply();
    });
sizeInput?.addEventListener('input', () => setSize(Number(sizeInput.value)));
// The nib dial (R101): drag round it (the nib points at the pointer, 5° steps), or the arrow keys.
if (dial) {
    const fromPoint = (e: PointerEvent) => {
        const r = dial.getBoundingClientRect();
        const deg =
            (Math.atan2(r.top + r.height / 2 - e.clientY, e.clientX - r.left - r.width / 2) * 180) /
            Math.PI;
        setAngle(Math.round(deg / 5) * 5);
    };
    dial.addEventListener('pointerdown', (e) => {
        dial.setPointerCapture(e.pointerId);
        fromPoint(e);
        e.preventDefault();
    });
    dial.addEventListener('pointermove', (e) => {
        if (dial.hasPointerCapture(e.pointerId)) fromPoint(e);
    });
    dial.addEventListener('keydown', (e) => {
        const step: Record<string, number> = {
            ArrowUp: 5,
            ArrowRight: 5,
            ArrowDown: -5,
            ArrowLeft: -5,
            PageUp: 15,
            PageDown: -15,
        };
        if (e.key in step) setAngle(settings.angle + step[e.key]!);
        else if (e.key === 'Home') setAngle(0);
        else if (e.key === 'End') setAngle(90);
        else return;
        e.preventDefault();
    });
}
keep?.addEventListener('change', () => {
    surface.setFading(!keep.checked, performance.now() / 1000);
    // Every cell's paint time just moved: old steps would put back stale times.
    history.clear();
    syncUndo();
    // On a board the switch is the canvas's own (on by default); the page's stays as it was.
    if (board) {
        board.keep = keep.checked;
        board.onKeep(keep.checked);
    } else settings.keep = keep.checked;
    if (!keep.checked) writeStore(artStore, artKey, null);
    wake();
    apply();
});
onSwitch?.addEventListener('change', () => setOn(onSwitch.checked));
function clearPaint(): void {
    endStroke();
    drips.clear();
    // Clear is a step too: undo brings the paint back.
    const had = surface.chunks.size > 0;
    if (had) {
        const s = new Step();
        s.chunks = new Map(surface.chunks);
        history.push(s);
    }
    surface.clear((c) => dropTile(c.index));
    writeStore(artStore, artKey, null);
    boardDirty = false;
    syncUndo();
    say(
        had
            ? usedTouch
                ? 'Paint cleared. Undo brings it back.'
                : 'Paint cleared. Ctrl+Z brings it back.'
            : 'Paint cleared.',
    );
}
q('[data-paint-clear]')?.addEventListener('click', clearPaint);
/** A message where the visitor will see it: the canvas's status line, or the page's toast. */
const say = (msg: string) => (board ? board.onStatus(msg) : toast(msg));
can?.addEventListener('click', () => setOn(!on));

// The menu's test patch: the same caps, shades and drips: a short wave of spray at up to radius 4,
// then a moment's hold at three points on it, run to rest, so Drips and Flow show what they do.
const previewCv = q<HTMLCanvasElement>('[data-paint-preview]');
function drawPreview(): void {
    if (!previewCv || !menu?.matches(':popover-open')) return;
    const W = previewCv.width / 2;
    const H = previewCv.height / 2;
    const s = new Surface(W, H);
    s.fading = false;
    const d = new Drips(s);
    d.viscosity = viscosity();
    const col = s.colorIndex(colorHex);
    const cap = CAP_PROFILES[settings.cap];
    const size = Math.min(radius(), 4);
    const { cover: kc, wet: kw } = capFlow(size, cap);
    const th = threshold();
    const band = Math.min(H * 0.4, 12);
    const r = rng(7);
    const waveY = (x: number) => band / 2 + 1 + Math.sin(x / 7) * (band / 2 - 1) * 0.6;
    const spray = (x: number, amount: number) =>
        stamp(
            cap,
            size,
            r,
            (dx, dy, w) => {
                const cx = Math.floor(x) + dx;
                const cy = Math.floor(waveY(x)) + dy;
                const a = w * amount;
                const wet = s.deposit(cx, cy, cap.pen ? w : a * kc, a * kw, col, 0, cap.build);
                if (wet > th) {
                    s.setWet(cx, cy, th);
                    d.overflow(cx, cy, wet - th, col);
                }
            },
            0,
            settings.angle,
        );
    for (let x = size + 1; x < W - size - 1; x += 0.5) spray(x, 0.06);
    // Hold still at three points for a moment: what a visitor does to make it run.
    for (const hx of [W * 0.25, W * 0.5, W * 0.75])
        for (let t = 0; t < 40; t++) {
            spray(hx, cap.flow / 60);
            d.step(1 / 60, 0);
        }
    for (let i = 0; i < 60 * 8 && d.step(1 / 60, 0); i++);
    const ctx = previewCv.getContext('2d')!;
    const img = ctx.createImageData(previewCv.width, previewCv.height);
    const px = new Uint32Array(img.data.buffer);
    const shades = buildShades(colorHex).map(hexToPixel);
    s.update(0, (_c, cx, cy, m, _col, _u, _ucol, tier) => {
        const p = shades[tier]!;
        const o = cy * 2 * previewCv.width + cx * 2;
        if (m & TL) px[o] = p;
        if (m & TR) px[o + 1] = p;
        if (m & BL) px[o + previewCv.width] = p;
        if (m & BR) px[o + previewCv.width + 1] = p;
    });
    ctx.putImageData(img, 0, 0);
}
menu?.addEventListener('toggle', () => {
    syncMenu();
    drawPreview();
});
// Changing anything in the menu redraws the patch (apply → resolveColor → drawPreview).
menu?.addEventListener('input', () => drawPreview());

// ── Kept paint: per page, for this visit (sessionStorage); a reload starts clean ──────────────
let artKey = PAINT_ART_KEY + location.pathname;
/** Page paint is kept for the visit (sessionStorage); a canvas board for good (localStorage). */
let artStore: 'local' | 'session' = 'session';
const navType = (
    performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
)?.type;
if (navType === 'reload') clearStore('session', PAINT_ART_KEY);

const keeping = () => (board ? board.keep : settings.keep);
const record = (palette: string[], data: Uint8Array, z: boolean) =>
    JSON.stringify({ v: CELL_BYTES, cell, z: z ? 1 : 0, palette, data: toB64(data) });

/** Keep what's painted now, synchronously (the page is going away): raw, never zipped. */
function saveArt(): void {
    if (board && !boardDirty) return;
    if (!keeping() || !surface.chunks.size) {
        writeStore(artStore, artKey, null);
        return;
    }
    const { palette, data } = surface.serialize(performance.now() / 1000);
    // Undone back to nothing: nothing to keep.
    writeStore(artStore, artKey, data.length ? record(palette, data, false) : null);
}

/** Keep the board, gzipped (a board of paint is big; localStorage isn't). */
async function saveBoard(): Promise<void> {
    if (!board) return;
    boardDirty = false;
    // Everything is read before the first await, so the board can change while this finishes.
    const key = artKey;
    const status = board.onStatus;
    if (!board.keep || !surface.chunks.size) return void writeStore('local', key, null);
    const { palette, data } = surface.serialize(performance.now() / 1000);
    if (!data.length) return void writeStore('local', key, null);
    const z = canZip();
    const json = record(palette, z ? await gzip(data) : data, z);
    if (!writeStore('local', key, json))
        status('The browser has no room left to keep this canvas: export it to save it.');
}

async function loadArt(): Promise<void> {
    const raw = readStore(artStore, artKey);
    if (!raw || !keeping()) return;
    const key = artKey;
    const store = artStore;
    try {
        const v = JSON.parse(raw) as {
            v?: number;
            cell: number;
            z?: number;
            palette: string[];
            data: string;
        };
        // Paint saved in an older layout (before layers) can't be read: start clean.
        if (v.v !== CELL_BYTES) throw new Error('old kept paint');
        let data = fromB64(v.data);
        if (v.z) data = await gunzip(data);
        if (artKey !== key) return; // moved on to another board meanwhile
        if (!board) ensureLayer();
        surface.load(v.palette, data, performance.now() / 1000, v.cell / cell);
        wake();
    } catch {
        writeStore(store, key, null);
    }
}
window.addEventListener('pagehide', saveArt);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        saveArt();
        endStroke();
    }
});

// ── Theme and motion ─────────────────────────────────────────────────────────────────────────
new MutationObserver((records) => {
    if (records.some((r) => r.attributeName === 'data-theme')) resolveColor();
    if (motionOff()) {
        // Leave a board first, so its kept paint isn't wiped with the page's.
        exitBoard();
        // Motion turned off: paint goes away entirely (the kit is hidden by CSS too).
        if (on) setOn(false);
        drips.clear();
        surface.clear((c) => dropTile(c.index));
        history.clear();
        syncUndo();
        ring.hidden = true;
    }
}).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-reduce-motion'] });

// The palette tokens must exist (a typo would paint black): fall back to the first.
if (settings.color.startsWith('--') && !PAINT_TOKENS.some((t) => t.token === settings.color))
    settings.color = PAINT_TOKENS[0]!.token;

// ── Canvas mode (R93): the same engine paints a board on the canvas page (R99) ────────────────
// canvas.ts owns the page and the spot; here the board just swaps in for the page: its own layer,
// surface, drips and kept paint, while the page's wait untouched until the canvas closes.
interface Board extends BoardOpts {
    capture: HTMLDivElement;
    ro: ResizeObserver;
}
let board: Board | null = null;
let boardDirty = false;
let pageState: {
    layer: HTMLDivElement | null;
    surface: Surface;
    drips: Drips;
    tiles: Map<number, Tile>;
    cell: number;
    layerX: number;
    layerY: number;
    artKey: string;
    history: History;
} | null = null;

function enterBoard(o: BoardOpts): void {
    exitBoard();
    endStroke();
    saveArt();
    pageState = { layer, surface, drips, tiles, cell, layerX, layerY, artKey, history };
    tiles = new Map();
    // Each board (spot) has its own steps, for as long as it's open.
    history = new History();
    layer = document.createElement('div');
    layer.className = 'paint-layer';
    layer.setAttribute('aria-hidden', 'true');
    const cap = document.createElement('div');
    cap.className = 'paint-capture';
    cap.setAttribute('aria-hidden', 'true');
    o.el.append(layer, cap);
    bindCapture(cap);
    let queued = false;
    const ro = new ResizeObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            measure();
        });
    });
    board = { ...o, capture: cap, ro };
    artKey = o.key;
    artStore = 'local';
    boardDirty = false;
    surface = new Surface(0, 0);
    surface.fading = !o.keep;
    drips = new Drips(surface);
    drips.viscosity = viscosity();
    measure();
    ro.observe(layer);
    syncMenu();
    syncUndo();
    void loadArt();
}

function exitBoard(): void {
    if (!board || !pageState) return;
    endStroke();
    if (boardDirty) void saveBoard();
    drips.clear();
    board.ro.disconnect();
    layer?.remove();
    board.capture.remove();
    ({ layer, surface, drips, tiles, cell, layerX, layerY, artKey, history } = pageState);
    artStore = 'session';
    board = null;
    pageState = null;
    overSurface = false;
    measure();
    syncMenu();
    syncUndo();
    showRing();
    wake();
}

/** Draw the board's paint onto an export canvas: every chunk, one dither dot = `scale` px. */
function drawPaint(ctx: CanvasRenderingContext2D, scale: number): void {
    surface.update(performance.now() / 1000, drawCell, (c) => dropTile(c.index));
    flush();
    ctx.imageSmoothingEnabled = false;
    for (const [i, t] of tiles)
        ctx.drawImage(t.cv, 0, i * CHUNK_ROWS * 2 * scale, t.cv.width * scale, t.cv.height * scale);
}

resolveColor();
syncMenu();
void loadArt();
window.slPaint = {
    toggle: (v?: boolean) => {
        if (!board) setOn(v ?? !on);
    },
    board: (o) => (o ? enterBoard(o) : exitBoard()),
    texture: (t) => {
        if (board) surface.texture = t;
    },
    drawPaint,
    clear: clearPaint,
    undo: () => undo(),
    viewChanged: drawRing,
};
// The canvas page (R99) attaches its board as soon as the engine is here.
document.dispatchEvent(new Event('sl-paint-ready'));
