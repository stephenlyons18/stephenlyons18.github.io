import { expect, test } from '@playwright/test';

import { ART_PAGES, PAGES } from './pages';

test.beforeEach(async ({ context }) => {
    // Skip the once-per-session boot animation so tests start on the real page.
    await context.addInitScript(() => sessionStorage.setItem('sl-booted', '1'));
});

for (const path of PAGES) {
    test(`${path} loads cleanly`, async ({ page }) => {
        const problems: string[] = [];
        page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
        page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
        page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));
        page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));

        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('h1').first()).toBeAttached();
        // Down the whole page, so what loads on scroll (the skill graph) has to load cleanly too.
        await page.evaluate(async () => {
            for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
                scrollTo({ top: y, behavior: 'instant' });
                await new Promise((r) => setTimeout(r, 50));
            }
        });
        await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
        await page.waitForLoadState('networkidle');

        // Nothing may push the page sideways at any viewport.
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(0);

        // ANSI art must fit its own box (it scales by container width, never scrolls or clips).
        const art = await page.$$eval('.ansi-title svg.ansi-svg', (els) =>
            els
                .filter((e) => e.getBoundingClientRect().width > 0)
                .map(
                    (e) =>
                        e.getBoundingClientRect().width -
                        (e.closest('.ansi-title') as HTMLElement).clientWidth,
                ),
        );
        if (ART_PAGES.includes(path))
            expect(art.length, 'a visible title piece').toBeGreaterThan(0);
        for (const over of art)
            expect(over, 'ANSI art wider than its container (px)').toBeLessThanOrEqual(1);
        expect(problems).toEqual([]);
    });
}

// R69: a Content-Security-Policy meta tag on every page (postbuild.mjs → csp.mjs), and it's enforced:
// the page's own scripts run (no violations above), an injected inline script doesn't.
for (const path of PAGES) {
    test(`${path} enforces its CSP`, async ({ page }) => {
        await page.goto(path);
        const meta = page.locator('head meta[http-equiv="content-security-policy"]');
        await expect(meta).toHaveCount(1);
        expect(await meta.getAttribute('content')).toContain("object-src 'none'");
        const result = await page.evaluate(
            () =>
                new Promise<{ ran: boolean; blocked: string }>((done) => {
                    const w = window as unknown as { __injected?: boolean };
                    let blocked = '';
                    document.addEventListener('securitypolicyviolation', (e) => {
                        blocked = e.effectiveDirective;
                    });
                    const s = document.createElement('script');
                    s.textContent = 'window.__injected = true';
                    document.body.append(s);
                    setTimeout(() => done({ ran: !!w.__injected, blocked }), 100);
                }),
        );
        expect(result).toEqual({ ran: false, blocked: 'script-src-elem' });
    });
}

// R112: if the contact form's script ever failed, the browser's own submit would put the message in the
// address bar (and the visitor's history). The policy's form-action stops it.
test('the contact form never submits by itself', async ({ page }) => {
    await page.goto('/contact/');
    await page.fill('#name', 'Test');
    const blocked = await page.evaluate(
        () =>
            new Promise<string>((done) => {
                document.addEventListener('securitypolicyviolation', (e) =>
                    done(e.effectiveDirective),
                );
                // submit() skips the submit event, as if the script had never run.
                document.querySelector<HTMLFormElement>('#contact-form')!.submit();
                setTimeout(() => done('not blocked'), 1000);
            }),
    );
    expect(blocked).toBe('form-action');
    // Read in the page: Playwright's own URL check waits for the navigation that was just blocked.
    expect(await page.evaluate(() => location.pathname + location.search)).toBe('/contact/');
});

// R68: every way to write in goes to the site's own address.
test('contact links and the form go to the site address', async ({ page }) => {
    await page.goto('/contact/');
    const hrefs = await page.$$eval('a[href^="mailto:"]', (as) =>
        as.map((a) => a.getAttribute('href')),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h).toBe('mailto:hello@stephenlyons.dev');
    await expect(page.locator('#contact-form')).toHaveAttribute(
        'data-to',
        'hello@stephenlyons.dev',
    );
    expect(await page.content()).not.toContain('gmail');
});
