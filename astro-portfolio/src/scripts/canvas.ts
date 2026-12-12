/* ============================================================
   canvas.ts: canvas mode (R93). paint.ts loads it the first time the paint menu's
   "Open canvas" is used; nothing here runs before that.

   - A full-screen modal dialog: a toolbar, and a board showing a graffiti spot (src/lib/canvas/)
     that paint.ts paints on with the same engine, caps and menu as page paint.
   - The spot is drawn once per open, resize, spot, wear, variant or theme change: never per frame.
     Its colours are theme tokens, so a theme change re-colours it.
   - Paint is kept by default, per spot, in localStorage (paint.ts keeps it, gzipped).
   - Export: the spot and the paint as a crisp PNG (nearest-neighbour), downloaded.
   - Its stylesheet (canvas.css) loads with it, so the site's CSS doesn't carry it.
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
import { cssToHex, hexToPixel } from '../lib/paint/spray';
import { readStore, writeStore } from './storage';

const root = document.documentElement;
const SRC = (document.currentScript as HTMLScriptElement | null)?.src ?? '';
let settings = readCanvasSettings(readStore('local', CANVAS_KEY));
const save = () => writeStore('local', CANVAS_KEY, JSON.stringify(settings));
const spot = () => SURFACES.find((s) => s.id === settings.surface)!;
const seedOf = (id: SurfaceId) => settings.seeds[id] ?? 1;
const wearLevel = () => WEARS.find((w) => w.id === settings.wear)!.level;
/** Export scale: one dither dot (half a cell) as 4 px. */
const EXPORT_DOT = 4;
const THUMB = [48, 30] as const;

// ── The stylesheet, once ─────────────────────────────────────────────────────────────────────────
const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = SRC.replace(/canvas\.js(\?.*)?$/, 'canvas.css');
const cssReady = new Promise<void>((resolve) => {
    css.onload = css.onerror = () => resolve();
});
document.head.appendChild(css);

// ── The dialog (static markup; spot names come from data and go in as text) ──────────────────────
const dialog = document.createElement('dialog');
dialog.className = 'canvas';
dialog.setAttribute('aria-labelledby', 'canvas-title');
dialog.innerHTML = `<div class="canvas__bar">
<p class="canvas__title" id="canvas-title">Canvas</p>
<button type="button" popovertarget="canvas-spots" aria-haspopup="dialog"><span class="canvas__sr">Spot: </span><span data-canvas-spot-label></span></button>
<button type="button" class="canvas__undo" data-paint-undo disabled title="Undo (Ctrl+Z)"><svg viewBox="0 0 9 9" width="14" height="14" aria-hidden="true" shape-rendering="crispEdges"><path fill="currentColor" d="M0 3h1v2H0zM1 2h1v4H1zM2 1h1v6H2zM3 3h5v2H3zM7 4h2v4H7zM3 7h5v2H3z"></path></svg>Undo</button>
<button type="button" popovertarget="paint-menu" aria-haspopup="dialog">Paint</button>
<button type="button" class="canvas__export" data-canvas-export>Export PNG</button>
<button type="button" class="canvas__close" data-canvas-close aria-label="Close canvas">✕</button>
</div>
<div class="canvas__board" role="img" data-canvas-board><canvas class="canvas__bg" aria-hidden="true"></canvas></div>
<p class="canvas__status" role="status" aria-live="polite" data-canvas-status></p>
<div id="canvas-spots" class="paint-menu canvas-spots" popover role="dialog" aria-labelledby="canvas-spots-title">
<p class="paint-menu__title" id="canvas-spots-title">Spot</p>
<fieldset class="paint-group"><legend class="paint-group__label">Where</legend><div class="canvas-spots__grid" data-canvas-spots></div><p class="paint-group__hint" data-canvas-spot-desc></p></fieldset>
<fieldset class="paint-group"><legend class="paint-group__label">Wear</legend><div class="paint-seg" data-canvas-wear></div></fieldset>
<div class="paint-menu__foot"><button type="button" data-canvas-shuffle>New variant</button><button type="button" class="paint-menu__close" popovertarget="canvas-spots" popovertargetaction="hide">Done</button></div>
</div>`;
document.body.appendChild(dialog);

const $ = <T extends Element>(sel: string) => dialog.querySelector<T>(sel)!;
const bar = $<HTMLElement>('.canvas__bar');
const boardEl = $<HTMLElement>('[data-canvas-board]');
const bg = $<HTMLCanvasElement>('.canvas__bg');
const statusEl = $<HTMLElement>('[data-canvas-status]');
const spotLabel = $<HTMLElement>('[data-canvas-spot-label]');
const spotDesc = $<HTMLElement>('[data-canvas-spot-desc]');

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
    ...dialog.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`),
];

// ── Colours and drawing ──────────────────────────────────────────────────────────────────────────
let colors: number[] = [];
let sunOn = false;
function resolvePalette(): void {
    const cs = getComputedStyle(root);
    colors = surfacePalette((t) => cssToHex(cs.getPropertyValue(t))).map(hexToPixel);
    // A theme that sets the sunset's tokens gets the sunset (R97).
    sunOn = !!cssToHex(cs.getPropertyValue('--sun-top'));
}

function paintInto(cv: HTMLCanvasElement, id: SurfaceId, cols: number, rows: number): SurfaceMap {
    const m = makeSurface(id, cols, rows, seedOf(id), wearLevel(), { sun: sunOn });
    cv.width = cols * 2;
    cv.height = rows * 2;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(cv.width, cv.height);
    surfaceDots(m, colors, new Uint32Array(img.data.buffer));
    ctx.putImageData(img, 0, 0);
    return m;
}

let grid = { cols: 0, rows: 0, cell: 6 };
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
    boardEl.setAttribute('aria-label', `${s.label}: your canvas. Drag on it to spray paint.`);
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

// ── Painting: paint.ts paints the board ──────────────────────────────────────────────────────────
function attach(): void {
    window.slPaint?.board({
        el: boardEl,
        key: CANVAS_ART_KEY + settings.surface,
        keep: settings.keep,
        onKeep: (keep) => {
            settings.keep = keep;
            save();
        },
        onGrid: (cols, rows, cell) => {
            grid = { cols, rows, cell };
            drawBg();
        },
        onStatus: say,
    });
}

// ── Open and close ───────────────────────────────────────────────────────────────────────────────
const paintMenu = () => document.getElementById('paint-menu');
let menuHome: { parent: Node; next: Node | null } | null = null;

async function open(): Promise<void> {
    if (dialog.open) return;
    await cssReady;
    const menu = paintMenu();
    // The paint menu works inside the canvas: it moves into the dialog (a modal makes the rest inert).
    if (menu?.matches(':popover-open')) menu.hidePopover();
    if (menu) {
        menuHome = { parent: menu.parentNode!, next: menu.nextSibling };
        dialog.appendChild(menu);
    }
    resolvePalette();
    syncUi();
    drawThumbs();
    root.classList.add('canvas-open');
    dialog.showModal();
    attach();
    say(
        matchMedia('(pointer: coarse)').matches
            ? 'One finger sprays. Your canvas is kept until you clear it.'
            : 'Drag to spray, [ and ] for width, Ctrl+Z to undo. Your canvas is kept until you clear it.',
    );
}

dialog.addEventListener('close', () => {
    window.slPaint?.board(null);
    for (const p of dialog.querySelectorAll<HTMLElement>(':popover-open')) p.hidePopover();
    const menu = paintMenu();
    if (menu && menuHome) menuHome.parent.insertBefore(menu, menuHome.next);
    menuHome = null;
    root.classList.remove('canvas-open');
    // Back to the paint settings button: the menu that opened the canvas has closed.
    document.querySelector<HTMLElement>('.paint-fab--menu')?.focus();
});
$('[data-canvas-close]').addEventListener('click', () => dialog.close());

// The bar wraps on a phone: popovers sit just under it, whatever its height.
new ResizeObserver(() =>
    dialog.style.setProperty('--canvas-bar-h', `${bar.offsetHeight}px`),
).observe(bar);

// ── The spot menu ────────────────────────────────────────────────────────────────────────────────
for (const r of radios('canvas-spot'))
    r.addEventListener('change', () => {
        const s = SURFACES.find((x) => x.id === r.value);
        if (!r.checked || !s) return;
        settings.surface = s.id;
        save();
        syncUi();
        // Each spot keeps its own paint: switching re-attaches the board under the spot's key.
        attach();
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

// ── Export ───────────────────────────────────────────────────────────────────────────────────────
function exportPng(): void {
    const { cols, rows } = grid;
    if (!cols || !window.slPaint) return;
    const out = document.createElement('canvas');
    out.width = cols * 2 * EXPORT_DOT;
    out.height = rows * 2 * EXPORT_DOT;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0, out.width, out.height);
    window.slPaint.drawPaint(ctx, EXPORT_DOT);
    const name = `graffiti-${settings.surface}-${new Date().toISOString().slice(0, 10)}.png`;
    out.toBlob((blob) => {
        if (!blob) return say('The export failed. Try again?');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        dialog.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        say(`Exported ${name}`);
    }, 'image/png');
}
$('[data-canvas-export]').addEventListener('click', exportPng);

// ── Theme and motion ─────────────────────────────────────────────────────────────────────────────
new MutationObserver(() => {
    if (!dialog.open) return;
    // No paint under reduced motion: the canvas closes with the rest of paint.
    if (root.hasAttribute('data-reduce-motion')) return dialog.close();
    resolvePalette();
    drawBg();
    drawThumbs();
}).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-reduce-motion'] });

// Another tab may have changed the settings: re-read them on open.
window.slCanvas = {
    open: () => {
        settings = readCanvasSettings(readStore('local', CANVAS_KEY));
        void open();
    },
};
