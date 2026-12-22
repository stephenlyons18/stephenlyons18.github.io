import { expect, test, type Page } from '@playwright/test';

import { THEMES } from '../src/data/themes';
import { PAGES } from './pages';

// Readability (R115): every word on the site is at least 12px and 4.5:1 against what's behind it, in
// every colour theme. axe can't settle contrast over a background image, so over the brick wall it
// reports nothing; this measures against a lit brick, the worst case. Decorative art is left out.

test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => sessionStorage.setItem('sl-booted', '1'));
});

const MIN_PX = 12;
const MIN_RATIO = 4.5;

/** Every visible run of text (and placeholder) that is too small or too faint, as readable lines. */
const faults = (page: Page) =>
    page.evaluate(
        ([minPx, minRatio]) => {
            type RGBA = [number, number, number, number];
            const cv = document.createElement('canvas');
            cv.width = cv.height = 1;
            const g = cv.getContext('2d', { willReadFrequently: true })!;
            const rgba = (c: string): RGBA => {
                g.clearRect(0, 0, 1, 1);
                g.fillStyle = c;
                g.fillRect(0, 0, 1, 1);
                const d = g.getImageData(0, 0, 1, 1).data;
                return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
            };
            const over = (f: RGBA, b: RGBA): RGBA => [
                ...([0, 1, 2].map((i) => f[i]! * f[3] + b[i]! * (1 - f[3])) as [
                    number,
                    number,
                    number,
                ]),
                1,
            ];
            const lum = (c: RGBA) => {
                const [r, gr, b] = c.slice(0, 3).map((v) => {
                    const x = v / 255;
                    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
                }) as [number, number, number];
                return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
            };
            const ratio = (a: RGBA, b: RGBA) => {
                const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
                return (hi + 0.05) / (lo + 0.05);
            };
            const BRICK: RGBA = [13, 33, 45, 1];
            const behind = (el: Element) => {
                const layers: RGBA[] = [];
                for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
                    const c = rgba(getComputedStyle(e).backgroundColor);
                    if (c[3] > 0) layers.push(c);
                    if (c[3] > 0.99) break;
                }
                return layers.reverse().reduce((base, c) => over(c, base), BRICK);
            };
            const out = new Set<string>();
            const check = (el: Element, color: string, text: string) => {
                if (el.closest('.sr-only, svg, .ansi, [aria-hidden="true"], :disabled')) return;
                if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
                const c = rgba(color);
                // The skill list and disabled controls dim on purpose; opacity counts otherwise.
                for (let e: Element | null = el; e; e = e.parentElement)
                    c[3] *= +getComputedStyle(e).opacity;
                const bg = behind(el);
                const px = parseFloat(getComputedStyle(el).fontSize);
                const r = ratio(over(c, bg), bg);
                if (px < minPx || r < minRatio)
                    out.add(
                        `${el.tagName}.${el.className} "${text.trim().slice(0, 24)}" ${px}px ${r.toFixed(2)}:1`,
                    );
            };
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const el = n.parentElement!;
                if (n.textContent!.trim() && !el.closest('script, style'))
                    check(el, getComputedStyle(el).color, n.textContent!);
            }
            for (const el of document.querySelectorAll<HTMLInputElement>('[placeholder]'))
                check(el, getComputedStyle(el, '::placeholder').color, el.placeholder);
            return [...out];
        },
        [MIN_PX, MIN_RATIO] as const,
    );

for (const theme of THEMES)
    test(`${theme.label}: all text is ≥ 12px and ≥ 4.5:1, menus and terminal included`, async ({
        page,
        isMobile,
    }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' }); // everything revealed, nothing mid-fade
        await page.addInitScript((id) => localStorage.setItem('sl-theme', id), theme.id);
        for (const path of PAGES) {
            await page.goto(path);
            if (path === '/')
                await expect(page.locator('.hero-terminal__input')).toBeAttached({ timeout: 5000 });
            expect.soft(await faults(page), path).toEqual([]);
        }
        await page.goto('/projects/');
        await page.locator('.accessibility-btn').click();
        expect.soft(await faults(page), 'accessibility menu').toEqual([]);
        await page.keyboard.press('Escape');
        if (isMobile) {
            await page.locator('.nav-toggle').click();
            await expect(page.locator('.nav-links')).toBeVisible();
            expect.soft(await faults(page), 'phone menu').toEqual([]);
            await page.locator('.nav-toggle').click();
        }
        await page.locator('.nav-terminal-btn').click();
        await page.locator('#terminal-input').fill('help');
        await page.locator('#terminal-input').press('Enter');
        await expect(page.locator('#terminal-body')).toContainText('Tip: use Tab');
        await page.waitForTimeout(400);
        expect.soft(await faults(page), 'terminal').toEqual([]);
        // The paint menu needs motion on.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto('/404.html');
        await page.locator('.paint-fab--menu').click();
        await expect(page.locator('#paint-menu')).toBeVisible();
        await page.waitForTimeout(600);
        expect.soft(await faults(page), 'paint menu').toEqual([]);
    });

test('header, footer and corner controls are ≥ 44px tall, and phones ≥ 44px wide', async ({
    page,
    isMobile,
}) => {
    for (const path of PAGES) {
        await page.goto(path);
        for (const el of await page
            .locator(
                ':is(.site-header, .site-footer) :is(a, button):visible, .paint-kit button:visible',
            )
            .all()) {
            const box = (await el.boundingBox())!;
            const name = `${path} ${(await el.innerText()) || (await el.getAttribute('aria-label'))}`;
            expect(Math.round(box.height), name).toBeGreaterThanOrEqual(44);
            if (isMobile) expect(Math.round(box.width), name).toBeGreaterThanOrEqual(44);
        }
    }
});

test('phones: the corner paint kit never covers the end of the footer', async ({
    page,
    isMobile,
}) => {
    test.skip(!isMobile, 'on wide screens the kit sits outside the text column');
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto('/projects/');
        await page.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
        const kit = (await page.locator('.paint-kit').boundingBox())!;
        const text = (await page.locator('.site-footer p').boundingBox())!;
        await expect
            .poll(
                async () => {
                    const t = (await page.locator('.site-footer p').boundingBox())!;
                    return t.y + t.height - kit.y;
                },
                { message: `${width}px` },
            )
            .toBeLessThanOrEqual(0);
        expect(text.width).toBeLessThanOrEqual(width);
    }
});
