import { describe, expect, test } from 'vitest';
import { cspFor, hashOf, inlineHashes, POLICY, withCsp } from '../../scripts/csp.mjs';

const page = (head: string, body = '') =>
    `<!DOCTYPE html><html><head><meta charset="UTF-8">${head}</head><body>${body}</body></html>`;

describe('content security policy (R69)', () => {
    test('hashes exactly the inline scripts that run and the inline styles', () => {
        const html = page(
            '<script>a()</script><script src="/x.js"></script><script type="application/ld+json">{}</script>',
            '<script type="module">b()</script><style>p{}</style><svg><style>q{}</style></svg><script>a()</script>',
        );
        const { scripts, styles } = inlineHashes(html);
        expect(scripts).toEqual([hashOf('a()'), hashOf('b()')]);
        expect(styles).toEqual([hashOf('p{}'), hashOf('q{}')]);
    });

    test('end tags close the way the HTML parser closes them', () => {
        const html = page('<script>a()</script ><SCRIPT>b()</SCRIPT foo><style>p{}</style\t>');
        const { scripts, styles } = inlineHashes(html);
        expect(scripts).toEqual([hashOf('a()'), hashOf('b()')]);
        expect(styles).toEqual([hashOf('p{}')]);
    });

    test('hashOf matches the browser’s base64 sha256 source', () => {
        // echo -n "alert(1)" | openssl dgst -sha256 -binary | base64
        expect(hashOf('alert(1)')).toBe("'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='");
    });

    test('the policy lists every directive, with the page’s hashes on script-src and style-src', () => {
        const csp = cspFor(page('<script>a()</script><style>p{}</style>'));
        const dirs = Object.fromEntries(csp.split(';').map((d) => [d.split(' ')[0], d]));
        expect(Object.keys(dirs)).toEqual(Object.keys(POLICY));
        expect(dirs['script-src']).toContain(hashOf('a()'));
        expect(dirs['style-src']).toContain(hashOf('p{}'));
        expect(dirs['object-src']).toBe("object-src 'none'");
        // Meta-delivered policies can't carry these; browsers would only warn.
        expect(csp).not.toMatch(/frame-ancestors|report-uri|sandbox/);
        expect(csp).not.toMatch(/'unsafe-(inline|eval)'.*script|script-src[^;]*'unsafe/);
    });

    test('the meta tag goes right after <meta charset>, before anything it governs', () => {
        const out = withCsp(page('<script>a()</script>'));
        expect(out).toMatch(
            /<head><meta charset="UTF-8"><meta http-equiv="content-security-policy" content="[^"]+"><script>/,
        );
        expect(() => withCsp('<p>no head</p>')).toThrow('no <head>');
    });
});
