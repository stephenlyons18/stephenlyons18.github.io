/* ============================================================
   Site Interactivity (TypeScript port of main.js)
   ============================================================ */

import {
    ACCESSIBILITY_KEY,
    DEFAULT_THEME,
    DEFAULT_TITLE_STYLE,
    THEME_KEY,
    TITLE_STYLE_KEY,
} from '../data/themes';
import { PAINT_ART_KEY } from '../data/paint';
import { readStore, writeStore } from './storage';
import type { PaintApi } from './paintApi';

declare global {
    interface Window {
        openTerminal?: () => void;
        slPaint?: PaintApi;
    }
}

/** Reduced motion: the OS setting or the accessibility menu (BaseLayout's head script sets the attribute). */
const motionOff = () => document.documentElement.hasAttribute('data-reduce-motion');

interface HeroLine {
    prompt?: string;
    text?: string;
    output?: string;
    delay?: number;
}

function initActiveNav(): void {
    // Compare resolved paths (hrefs are relative after postbuild: "../about/"), slash-insensitive.
    const norm = (p: string) => p.replace(/(index)?\.html$/, '').replace(/\/$/, '') || '/';
    const here = norm(window.location.pathname);
    document.querySelectorAll<HTMLAnchorElement>('.nav-links a').forEach((a) => {
        a.classList.toggle('active', norm(a.pathname) === here);
    });
}

function initMobileNav(): void {
    const toggle = document.querySelector<HTMLButtonElement>('.nav-toggle');
    if (!toggle) return;
    // aria-expanded is the only state: the drawer and the cross are styled from it (global.css).
    const isOpen = () => toggle.ariaExpanded === 'true';
    const set = (open: boolean) => (toggle.ariaExpanded = `${open}`);
    toggle.addEventListener('click', () => set(!isOpen()));
    document.querySelector('.nav-links')?.addEventListener('click', () => set(false));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !isOpen()) return;
        set(false);
        toggle.focus();
    });
}

// ── Terminal: loaded lazily so its bundle (command engine + site data) never blocks first paint.
// URL is derived from this script's own src, so it works under postbuild's relative paths too.
const TERMINAL_SRC = (document.currentScript as HTMLScriptElement | null)?.src.replace(
    /site\.js(\?.*)?$/,
    'terminal.js',
);
let terminalLoading: Promise<void> | null = null;
function loadTerminal(): Promise<void> {
    if (window.openTerminal) return Promise.resolve();
    if (!terminalLoading && TERMINAL_SRC) {
        terminalLoading = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = TERMINAL_SRC;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('terminal failed to load'));
            document.head.appendChild(s);
        });
    }
    return terminalLoading ?? Promise.resolve();
}

// fx.js (interactive motion, Motion: card tilt, draggable art, drip taps) — only on pages with
// something to animate,
// only when motion is allowed, on idle.
const FX_SRC = TERMINAL_SRC?.replace(/terminal\.js$/, 'fx.js');
let fxLoaded = false;
function initFx(): void {
    if (!FX_SRC || !document.querySelector('[data-drips], .card, [data-drag]')) return;
    const load = () => {
        if (fxLoaded || motionOff()) return;
        fxLoaded = true;
        const s = document.createElement('script');
        s.src = FX_SRC;
        document.head.appendChild(s);
    };
    idle(load);
    // Reduced motion turned off from the accessibility menu later on: load it then.
    new MutationObserver(load).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-reduce-motion'],
    });
}

const idle = (cb: () => void) =>
    'requestIdleCallback' in window
        ? (window as Window & typeof globalThis).requestIdleCallback(cb, { timeout: 2000 })
        : setTimeout(cb, 1200);

function initTerminalLoader(): void {
    // Every [data-open-terminal] button (the 404 page has two), loading on demand.
    document
        .querySelectorAll<HTMLElement>('[data-open-terminal]')
        .forEach((btn) =>
            btn.addEventListener('click', () => loadTerminal().then(() => window.openTerminal?.())),
        );
    // Ctrl+K / ⌘K before the bundle arrives: load it, then open. (terminal.ts owns the shortcut
    // once it's loaded; this listener stands down then.)
    document.addEventListener('keydown', (e) => {
        if (window.openTerminal || !(e.ctrlKey || e.metaKey) || e.key !== 'k') return;
        e.preventDefault();
        loadTerminal().then(() => window.openTerminal?.());
    });
    idle(() => void loadTerminal());
}

// ── Scroll progress (a pixel strip across the top) and the touch scrubber (a grip on the right
// edge). Both are positioned by CSS scroll-driven animations where supported, which run off the
// main thread; this rAF fallback only runs while scrolling, elsewhere.
const scrollTimeline = () => CSS.supports('animation-timeline: scroll()');
const scrollMax = () => document.documentElement.scrollHeight - window.innerHeight;
const progress = () => {
    const max = scrollMax();
    return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
};
function onScrollFrame(cb: () => void): void {
    let ticking = false;
    window.addEventListener(
        'scroll',
        () => {
            if (!ticking) requestAnimationFrame(() => ((ticking = false), cb()));
            ticking = true;
        },
        { passive: true },
    );
    cb();
}

function initScrollProgress(): void {
    const bar = document.querySelector<HTMLElement>('.scroll-progress');
    const fill = bar?.firstElementChild as HTMLElement | null;
    if (!bar || !fill || scrollTimeline()) return;
    onScrollFrame(() => {
        const p = progress();
        bar.style.transform = `translateX(${(p - 1) * 100}%)`;
        fill.style.transform = `translateX(${(1 - p) * 100}%)`;
    });
}

/**
 * Touch screens have no scrollbar to grab, so long pages get one: a grip on the right edge that
 * shows while the page scrolls (or is touched) and drags the page directly, like a phone's fast
 * scroller. Decorative to assistive tech (the page scrolls normally); never on mouse devices.
 */
function initScrubber(): void {
    const rail = document.querySelector<HTMLElement>('.scrub');
    const thumb = rail?.firstElementChild as HTMLElement | null;
    if (!rail || !thumb || !matchMedia('(pointer: coarse)').matches) return;
    let hide = 0;
    let drag: { from: number; top: number; span: number } | null = null;
    let want = -1;
    const show = () => {
        // Only worth it on pages a few screens long.
        if (scrollMax() < window.innerHeight * 1.5) return;
        rail.classList.add('is-on');
        clearTimeout(hide);
        if (!drag) hide = window.setTimeout(() => rail.classList.remove('is-on'), 1500);
    };
    window.addEventListener('scroll', show, { passive: true });
    if (!scrollTimeline())
        onScrollFrame(() => {
            if (!drag)
                thumb.style.transform = `translateY(${progress() * rail.clientHeight - progress() * thumb.offsetHeight}px)`;
        });
    thumb.addEventListener('pointerdown', (e) => {
        const r = rail.getBoundingClientRect();
        const t = thumb.getBoundingClientRect();
        drag = { from: e.clientY - t.top, top: r.top, span: r.height - t.height };
        thumb.setPointerCapture(e.pointerId);
        rail.classList.add('is-on', 'is-drag');
        clearTimeout(hide);
        e.preventDefault();
    });
    thumb.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const p = Math.min(1, Math.max(0, (e.clientY - drag.top - drag.from) / drag.span));
        if (want < 0)
            requestAnimationFrame(() => {
                // Instant, even though the page uses smooth scrolling: the grip follows the finger.
                window.scrollTo({ top: want * scrollMax(), behavior: 'instant' });
                if (!scrollTimeline())
                    thumb.style.transform = `translateY(${want * (rail.clientHeight - thumb.offsetHeight)}px)`;
                want = -1;
            });
        want = p;
    });
    const end = () => {
        if (!drag) return;
        drag = null;
        rail.classList.remove('is-drag');
        show();
    };
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
}

function initHeroTyping(): void {
    const el = document.getElementById('hero-typed');
    if (!el) return;
    if (el.dataset['typed'] === '1') return;
    el.dataset['typed'] = '1';
    el.innerHTML = '';

    const lines: HeroLine[] = [
        { prompt: 'stephen@lyons:~$ ', text: 'whoami', delay: 80 },
        { output: 'Stephen Lyons — Cybersecurity Engineer', delay: 30 },
        { output: '', delay: 200 },
        { prompt: 'stephen@lyons:~$ ', text: 'cat mission.txt', delay: 70 },
        {
            output: 'Building secure, resilient systems at Yamaha Motor Corp.',
            delay: 30,
        },
        {
            output: 'Specializing in DevSecOps, Cloud Security & Threat Detection.',
            delay: 30,
        },
        { output: '', delay: 200 },
        { prompt: 'stephen@lyons:~$ ', text: 'ls skills/', delay: 70 },
        {
            output: 'terraform/   ansible/   crowdstrike/   netskope/   zscaler/',
            delay: 30,
        },
        {
            output: 'python/      siem/      aws/           azure/      intune/',
            delay: 30,
        },
    ];

    let lineIdx = 0;
    let charIdx = 0;
    let currentEl: HTMLElement | null = null;

    function createLine(): void {
        if (!el) return;
        if (lineIdx >= lines.length) {
            const cursor = document.createElement('span');
            cursor.className = 'typed-cursor';
            el.appendChild(cursor);
            return;
        }

        const line = lines[lineIdx]!;
        const div = document.createElement('div');

        if (line.prompt) {
            const promptSpan = document.createElement('span');
            promptSpan.className = 'hero-prompt';
            promptSpan.textContent = line.prompt;
            div.appendChild(promptSpan);

            const cmdSpan = document.createElement('span');
            cmdSpan.className = 'hero-command';
            div.appendChild(cmdSpan);
            currentEl = cmdSpan;
        } else {
            div.className = 'hero-output';
            currentEl = div;
        }

        el.appendChild(div);
        requestAnimationFrame(() => {
            el!.scrollTop = el!.scrollHeight;
        });
        charIdx = 0;

        if (line.text) {
            typeChar(line);
        } else if (line.output !== undefined) {
            currentEl!.textContent = line.output;
            requestAnimationFrame(() => {
                el!.scrollTop = el!.scrollHeight;
            });
            lineIdx++;
            setTimeout(createLine, motionOff() ? 0 : line.delay || 100);
        }
    }

    function typeChar(line: HeroLine): void {
        if (!line.text) return;
        if (charIdx < line.text.length) {
            currentEl!.textContent = (currentEl!.textContent || '') + line.text[charIdx];
            requestAnimationFrame(() => {
                el!.scrollTop = el!.scrollHeight;
            });
            charIdx++;
            setTimeout(() => typeChar(line), motionOff() ? 0 : line.delay || 60);
        } else {
            lineIdx++;
            setTimeout(createLine, motionOff() ? 0 : 300);
        }
    }

    setTimeout(createLine, motionOff() ? 0 : 800);
}

function initHeroTerminalInteractive(): void {
    const heroTerminal = document.querySelector<HTMLElement>('.hero-terminal');
    const heroBody = document.getElementById('hero-typed');
    if (!heroTerminal || !heroBody) return;

    // Wait until the intro animation inserts the cursor, then activate
    const observer = new MutationObserver(() => {
        const cursor = heroBody.querySelector('.typed-cursor');
        if (!cursor) return;
        observer.disconnect();

        // Remove blinking cursor — we'll replace with an input row
        cursor.remove();
        // Make container accessible for interaction
        heroTerminal.removeAttribute('role');
        heroTerminal.removeAttribute('aria-label');

        // Input row — appended to heroTerminal (parent), NOT inside scrollable heroBody,
        // so it's always visible at the bottom of the widget regardless of scroll position.
        const row = document.createElement('div');
        row.className = 'hero-terminal__input-row';
        row.innerHTML =
            '<span class="hero-prompt">stephen@lyons:~$ </span>' +
            '<input class="hero-terminal__input" type="text" autocomplete="off" ' +
            'autocorrect="off" autocapitalize="off" spellcheck="false" ' +
            'aria-label="Terminal input" placeholder="type a command…" />';
        heroTerminal.appendChild(row);

        const input = row.querySelector<HTMLInputElement>('.hero-terminal__input')!;
        const heroHistory: string[] = [];
        let heroHistIdx = -1;

        input.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (heroHistIdx < heroHistory.length - 1) heroHistIdx++;
                input.value = heroHistory[heroHistory.length - 1 - heroHistIdx] ?? '';
                return;
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (heroHistIdx > 0) {
                    heroHistIdx--;
                    input.value = heroHistory[heroHistory.length - 1 - heroHistIdx] ?? '';
                } else {
                    heroHistIdx = -1;
                    input.value = '';
                }
                return;
            }
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const raw = input.value.trim();
            input.value = '';
            heroHistIdx = -1;
            if (!raw) return;
            heroHistory.push(raw);

            // Echo the command into the scrollable body. The markup is static; what the visitor
            // typed only ever goes in as text, never parsed as HTML.
            const echo = document.createElement('div');
            echo.innerHTML =
                '<span class="hero-prompt">stephen@lyons:~$ </span><span class="hero-command"></span>';
            echo.lastElementChild!.textContent = raw;
            heroBody.appendChild(echo);

            // Dispatch via shared terminal engine (loaded by terminal.js)
            // Shared command engine from terminal.js (lazy-loaded; usually ready long before the
            // intro finishes typing).
            const outputAnchor = document.createElement('div');
            heroBody.appendChild(outputAnchor);
            loadTerminal()
                .then(() =>
                    window.runInElement?.(raw, outputAnchor, () => {
                        requestAnimationFrame(() => {
                            heroBody.scrollTop = heroBody.scrollHeight;
                        });
                        input.focus();
                    }),
                )
                .catch(() => {
                    outputAnchor.className = 'hero-output';
                    outputAnchor.style.color = 'var(--text-muted)';
                    outputAnchor.textContent = 'Terminal engine failed to load — try reloading.';
                });
            requestAnimationFrame(() => {
                heroBody.scrollTop = heroBody.scrollHeight;
            });
        });

        // Auto-scroll whenever new content is appended to heroBody
        const scrollObserver = new MutationObserver(() => {
            requestAnimationFrame(() => {
                heroBody.scrollTop = heroBody.scrollHeight;
            });
        });
        scrollObserver.observe(heroBody, { childList: true, subtree: true, characterData: true });

        // Focus input on click of the terminal widget
        heroTerminal.addEventListener('click', () => input.focus());
    });

    observer.observe(heroBody, { childList: true, subtree: true });
}

// (Title glitch: pure CSS, .glitch:hover. It used to restart from JS with a forced reflow on every
// mouseenter, which stalled scrolling over cards.)

function initHeaderScroll(): void {
    const header = document.querySelector<HTMLElement>('.site-header');
    if (!header) return;
    // One class flip when crossing the threshold, not a style write on every scroll frame.
    let past: boolean | null = null;
    const update = () => {
        const now = window.scrollY > 50;
        if (now !== past) header.classList.toggle('is-scrolled', (past = now));
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
}

function initBootSequence(): void {
    // Once per visit. Without storage there's no way to remember it, so it never plays.
    if (readStore('session', 'sl-booted') || !writeStore('session', 'sl-booted', '1')) return;

    const overlay = document.createElement('div');
    overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 100000;
    background: var(--bg-primary); display: flex;
    align-items: center; justify-content: center;
    flex-direction: column; font-family: var(--font-body);
    color: var(--ui); font-size: 0.85rem;
    transition: opacity 0.5s ease;
  `;

    const lines = [
        'BIOS v3.14.15 ... OK',
        'Loading kernel modules ...',
        'Mounting /dev/portfolio ...',
        'Initializing security protocols ...',
        'stephen@lyons:~$ startx',
        '',
        'Welcome, Stephen Lyons.',
    ];

    overlay.innerHTML = '<div id="boot-lines" style="max-width:600px;padding:2rem;"></div>';
    document.body.appendChild(overlay);

    const container = overlay.querySelector<HTMLDivElement>('#boot-lines')!;
    let i = 0;

    function showLine(): void {
        if (i >= lines.length) {
            setTimeout(() => {
                overlay.style.opacity = '0';
                setTimeout(() => overlay.remove(), 500);
            }, 400);
            return;
        }
        const p = document.createElement('div');
        p.textContent = lines[i]!;
        p.style.marginBottom = '0.3rem';
        container.appendChild(p);
        i++;
        setTimeout(showLine, 120 + Math.random() * 80);
    }
    showLine();
}

function initReveal(): void {
    // Skip if the browser doesn't support IntersectionObserver (very old browsers)
    // or if the user prefers reduced motion (CSS already handles that case).
    if (!('IntersectionObserver' in window)) return;
    if (motionOff()) return;

    // Signal to CSS that JS-driven reveal is active (hides elements until observed)
    document.body.classList.add('js-reveal-ready');

    const observer = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    (entry.target as HTMLElement).classList.add('revealed');
                    observer.unobserve(entry.target);
                }
            });
        },
        { threshold: 0.1, rootMargin: '0px 0px -40px 0px' },
    );

    document.querySelectorAll<HTMLElement>('.reveal').forEach((el) => {
        observer.observe(el);
    });
}

// ── Wall pieces (wall.ts, R32): random graffiti in the free wall, generated in the browser on idle.
// Never under "Hide wall texture"; turning it off later loads it then.
const WALL_SRC = TERMINAL_SRC?.replace(/terminal\.js$/, 'wall.js');
let wallLoaded = false;
function initWallPieces(): void {
    if (!WALL_SRC) return;
    const load = () => {
        if (wallLoaded || document.documentElement.hasAttribute('data-accessibility-wall')) return;
        wallLoaded = true;
        const s = document.createElement('script');
        s.src = WALL_SRC;
        document.head.appendChild(s);
    };
    idle(load);
    new MutationObserver(load).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-accessibility-wall'],
    });
}

// ── Spray paint (PaintKit.astro, paint.ts, R53) ─────────────────────────────────────────────
// paint.js loads on first use (the corner kit, its menu, or the P key), or on idle when this page
// has paint kept from earlier in the visit. Never under reduced motion: the kit is hidden then.
const PAINT_SRC = TERMINAL_SRC?.replace(/terminal\.js$/, 'paint.js');
let paintLoading: Promise<void> | null = null;
function loadPaint(): Promise<void> {
    if (window.slPaint || motionOff() || !PAINT_SRC) return Promise.resolve();
    paintLoading ??= new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = PAINT_SRC;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('paint failed to load'));
        document.head.appendChild(s);
    });
    return paintLoading;
}
function initPaint(): void {
    const kit = document.querySelector<HTMLElement>('[data-paint-kit]');
    if (!kit) return;
    // Before the engine is here, the can loads it and switches paint on (after that, paint.ts
    // owns the button).
    kit.querySelector('[data-paint-toggle]')?.addEventListener('click', () => {
        if (!window.slPaint) loadPaint().then(() => window.slPaint?.toggle(true));
    });
    document.getElementById('paint-menu')?.addEventListener('toggle', () => void loadPaint());
    const kept = readStore('session', PAINT_ART_KEY + location.pathname) !== null;
    if (kept) idle(() => void loadPaint().catch(() => {}));
    // P switches paint on before the engine is here (paint.ts owns the key once it's loaded).
    document.addEventListener('keydown', (e) => {
        if (window.slPaint || (e.key !== 'p' && e.key !== 'P')) return;
        if (
            e.ctrlKey ||
            e.metaKey ||
            e.altKey ||
            document.querySelector('.terminal-overlay.active')
        )
            return;
        const t = e.target;
        if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) return;
        loadPaint().then(() => window.slPaint?.toggle(true));
    });
}

// ── Accessibility menu (Header.astro) ────────────────────────────────────────
// Each switch mirrors a data-accessibility-<key> attribute on <html>, persisted as JSON in localStorage.
// "motion" also drives data-reduce-motion, which stays on regardless when the OS asks for it.
function initAccessibilityMenu(): void {
    const menu = document.getElementById('accessibility-menu');
    if (!menu) return;
    const root = document.documentElement;
    const switches = [...menu.querySelectorAll<HTMLInputElement>('input[data-accessibility]')];
    const osCalm = matchMedia('(prefers-reduced-motion: reduce)');

    const save = () => {
        const prefs: Record<string, boolean> = {};
        for (const s of switches)
            if (s.checked && !s.disabled) prefs[s.dataset['accessibility']!] = true;
        // Without storage the choice still applies to this page.
        writeStore('local', ACCESSIBILITY_KEY, JSON.stringify(prefs));
    };
    const apply = (key: string, on: boolean) => {
        root.toggleAttribute(`data-accessibility-${key}`, on);
        if (key === 'motion') root.toggleAttribute('data-reduce-motion', on || osCalm.matches);
    };
    const sync = () => {
        for (const s of switches) {
            const key = s.dataset['accessibility']!;
            const forced = key === 'motion' && osCalm.matches;
            s.checked = forced || root.hasAttribute(`data-accessibility-${key}`);
            s.disabled = forced;
            const hint = menu.querySelector<HTMLElement>(`[data-hint="${key}"]`);
            if (hint && key === 'motion')
                hint.textContent = forced
                    ? 'On: your device asks for less motion'
                    : 'Stop animations and transitions';
        }
    };

    for (const s of switches)
        s.addEventListener('change', () => {
            apply(s.dataset['accessibility']!, s.checked);
            save();
        });
    const headings = initHeadingPicker(menu);
    menu.querySelector('[data-accessibility-reset]')?.addEventListener('click', () => {
        headings.reset();
        for (const s of switches) apply(s.dataset['accessibility']!, false);
        writeStore('local', ACCESSIBILITY_KEY, null);
        sync();
    });
    osCalm.addEventListener('change', () => {
        root.toggleAttribute(
            'data-reduce-motion',
            osCalm.matches || root.hasAttribute('data-accessibility-motion'),
        );
        sync();
    });
    sync();
}

// ── Heading style + colours (Header.astro, R30) ─────────────────────────────
// Two radio groups that set <html data-title-style> and <html data-theme>, the same attributes and
// localStorage keys as the terminal's `style` and `theme` (src/data/themes.ts). CSS does the rest:
// every title style is already in the page, and every colour is a token, so nothing re-renders.
// The preview box is drawn from the same tokens; hovering or focusing a colour previews it there.
function initHeadingPicker(menu: HTMLElement): { reset: () => void } {
    const root = document.documentElement;
    const styles = [...menu.querySelectorAll<HTMLInputElement>('[data-title-style-opt]')];
    const themes = [...menu.querySelectorAll<HTMLInputElement>('[data-theme-opt]')];
    const preview = menu.querySelector<HTMLElement>('[data-accessibility-preview]');
    const name = menu.querySelector<HTMLElement>('[data-accessibility-preview-name]');
    // Without storage the choice still applies to this page.
    const store = (key: string, value: string | null) => writeStore('local', key, value || null);
    const label = (input: HTMLInputElement | undefined) =>
        input?.closest('label')?.textContent?.trim() ?? '';
    const sync = () => {
        const style = root.getAttribute('data-title-style') || DEFAULT_TITLE_STYLE;
        const theme = root.getAttribute('data-theme') || DEFAULT_THEME;
        for (const r of styles) r.checked = r.value === style;
        for (const r of themes) r.checked = r.value === theme;
        if (name)
            name.textContent = `${label(themes.find((r) => r.checked))} · ${label(styles.find((r) => r.checked))}`;
    };
    // A default is no attribute and nothing saved.
    const pick = (attr: string, key: string, none: string) => (v: string) => {
        if (v === none) root.removeAttribute(attr);
        else root.setAttribute(attr, v);
        store(key, v === none ? null : v);
    };
    const setStyle = pick('data-title-style', TITLE_STYLE_KEY, DEFAULT_TITLE_STYLE);
    const setTheme = pick('data-theme', THEME_KEY, DEFAULT_THEME);
    for (const r of styles) r.addEventListener('change', () => r.checked && setStyle(r.value));
    for (const r of themes) {
        r.addEventListener('change', () => r.checked && setTheme(r.value));
        // Preview a colour before picking it: the box takes that theme's tokens.
        const tile = r.closest('label')!;
        const show = () => preview?.setAttribute('data-theme', r.value);
        const hide = () => preview?.removeAttribute('data-theme');
        tile.addEventListener('pointerenter', show);
        tile.addEventListener('pointerleave', hide);
        r.addEventListener('focus', show);
        r.addEventListener('blur', hide);
    }
    // The terminal can change either one while the menu exists: keep the radios true.
    new MutationObserver(sync).observe(root, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-title-style'],
    });
    sync();
    return {
        reset: () => {
            setStyle(DEFAULT_TITLE_STYLE);
            setTheme(DEFAULT_THEME);
        },
    };
}

// Each feature starts on its own (R81): one that throws (an odd browser, blocked storage, an
// extension's DOM) is reported and skipped, never taking the navigation and the rest down with it.
const FEATURES: (() => void)[] = [
    initAccessibilityMenu,
    initBootSequence,
    initActiveNav,
    initMobileNav,
    initReveal,
    initWallPieces,
    initHeroTyping,
    initHeroTerminalInteractive,
    initHeaderScroll,
    initTerminalLoader,
    initFx,
    initScrollProgress,
    initScrubber,
    initPaint,
];

function init(): void {
    for (const start of FEATURES) {
        try {
            start();
        } catch (e) {
            console.error(e);
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}
