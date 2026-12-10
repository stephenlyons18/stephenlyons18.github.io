/**
 * The before-first-paint script (BaseLayout, inline in <head>): it puts the visitor's saved theme,
 * heading style and accessibility choices on <html> before anything renders, so nothing flashes.
 * It runs before any bundle, so it can't import; it's generated here from the same data the menu,
 * the terminal and site.ts use, so a new theme or key can't be forgotten in it.
 *
 * Saved values are untrusted (another script on the origin, or an old version, may have written
 * them): only known theme ids and plain attribute names get through, and any error (storage blocked,
 * bad JSON) leaves the defaults. No storage access happens outside the try.
 */
import {
    ACCESSIBILITY_KEY,
    DEFAULT_THEME,
    LEGACY_ACCESSIBILITY_KEY,
    THEME_KEY,
    THEMES,
    TITLE_STYLE_KEY,
} from '../data/themes';

export function prePaintScript(): string {
    const ids = THEMES.map((t) => t.id).filter((id) => id !== DEFAULT_THEME);
    for (const id of ids)
        if (!/^[a-z-]+$/.test(id)) throw new Error(`theme id "${id}" isn't [a-z-]+`);
    const q = JSON.stringify;
    // One statement per line here, joined without whitespace for the page (it ships in every <head>).
    // The accessibility lines move settings saved under the menu's old key (before R49) to the new one, once.
    return [
        'try {',
        '    var d = document.documentElement;',
        `    var t = localStorage.getItem(${q(THEME_KEY)});`,
        `    if (t && /^(${ids.join('|')})$/.test(t)) d.setAttribute('data-theme', t);`,
        `    if (localStorage.getItem(${q(TITLE_STYLE_KEY)}) === 'wild') d.setAttribute('data-title-style', 'wild');`,
        `    var a = localStorage.getItem(${q(ACCESSIBILITY_KEY)});`,
        `    if (a === null && (a = localStorage.getItem(${q(LEGACY_ACCESSIBILITY_KEY)})) !== null) {`,
        `        localStorage.setItem(${q(ACCESSIBILITY_KEY)}, a);`,
        `        localStorage.removeItem(${q(LEGACY_ACCESSIBILITY_KEY)});`,
        '    }',
        "    a = JSON.parse(a || '{}');",
        "    for (var k in a) if (a[k] && /^[a-z-]+$/.test(k)) d.setAttribute('data-accessibility-' + k, '');",
        "    if (a.motion || matchMedia('(prefers-reduced-motion: reduce)').matches)",
        "        d.setAttribute('data-reduce-motion', '');",
        '} catch (e) {}',
    ]
        .map((line) => line.trim())
        .join('');
}
