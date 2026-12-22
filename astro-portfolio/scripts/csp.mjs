/**
 * Content-Security-Policy for the built pages (R69).
 *
 * GitHub Pages can't send response headers, so the policy is a <meta http-equiv> tag, written by
 * postbuild.mjs once each page's HTML is final. It hashes exactly the inline <script> and <style>
 * elements that page ships. (Astro's own `security.csp` hashes before postbuild rewrites URLs inside
 * inline styles, so its hashes stop matching.)
 *
 * Can't be set from a meta tag, so not here: frame-ancestors, X-Frame-Options, nosniff, report-uri.
 * Style attributes stay allowed (style-src-attr): the markup uses them for layout values, and a
 * style attribute can't run script.
 */
import { createHash } from 'node:crypto';

/** Every directive and its sources, before the per-page hashes. */
export const POLICY = {
    // Nothing by default: each kind the site loads is named below; frames, workers, media and the
    // rest stay off (R112).
    'default-src': ["'none'"],
    'font-src': ["'self'"],
    'img-src': ["'self'", 'data:'],
    // The Cloudflare Web Analytics beacon (deployed site only) loads from static.cloudflareinsights.com
    // and reports to cloudflareinsights.com.
    'connect-src': ["'self'", 'https://cloudflareinsights.com'],
    'script-src': ["'self'", 'https://static.cloudflareinsights.com'],
    'style-src': ["'self'"],
    'style-src-attr': ["'unsafe-inline'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    // The contact form only builds a mailto: link in script. If that script ever fails, this stops
    // the browser's own submit from putting the message in the page's address.
    'form-action': ["'none'"],
};

/** Script types the browser runs (and CSP governs); JSON-LD and other data blocks are skipped. */
const RUNNABLE = new Set(['', 'text/javascript', 'module', 'application/javascript']);

/** sha256 source for an inline element's text, as the browser hashes it. */
export const hashOf = (text) =>
    `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/**
 * Hashes of the page's inline scripts (that run) and inline <style> elements, deduplicated. An end
 * tag closes the element the way the HTML parser does: any case, with or without trailing space or
 * attributes (`</script >`, `</SCRIPT foo>`).
 */
export function inlineHashes(html) {
    const scripts = new Set();
    const styles = new Set();
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)) {
        const attrs = m[1];
        if (/\ssrc\s*=/i.test(attrs)) continue;
        const type = (/\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? '').toLowerCase();
        if (!RUNNABLE.has(type)) continue;
        scripts.add(hashOf(m[2]));
    }
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi))
        styles.add(hashOf(m[1]));
    return { scripts: [...scripts], styles: [...styles] };
}

/** The policy string for one page. */
export function cspFor(html) {
    const { scripts, styles } = inlineHashes(html);
    const extra = { 'script-src': scripts, 'style-src': styles };
    return Object.entries(POLICY)
        .map(([d, src]) => [d, ...src, ...(extra[d] ?? [])].join(' '))
        .join(';');
}

/** The page with its CSP meta tag first in <head>, before any script or style it governs. */
export function withCsp(html) {
    const meta = `<meta http-equiv="content-security-policy" content="${cspFor(html)}">`;
    const head = /<head\b[^>]*>/i.exec(html);
    if (!head) throw new Error('withCsp: no <head>');
    const at = head.index + head[0].length;
    // Keep <meta charset> first: browsers only look for it in the first 1024 bytes.
    const charset = /^\s*<meta charset[^>]*>/i.exec(html.slice(at));
    const pos = at + (charset ? charset[0].length : 0);
    return html.slice(0, pos) + meta + html.slice(pos);
}
