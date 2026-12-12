import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Spray paint (R53): the spray cursor, paint mode, drips/fade, Shift + wheel, kept paint, touch.

// Past the first-visit boot screen, which covers the page (and the paint) for its first ~2s.
test.beforeEach(({ page }) => page.addInitScript(() => sessionStorage.setItem('sl-booted', '1')));

/** Painted (non-transparent) canvas pixels across the paint layer. */
const painted = (page: Page) =>
    page.evaluate(() => {
        let n = 0;
        for (const cv of document.querySelectorAll<HTMLCanvasElement>('.paint-layer canvas')) {
            const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
        }
        return n;
    });

/** Mouse pages: switch paint on with P (which loads paint.js) and wake the cursor. */
async function ready(page: Page, path = '/') {
    await page.goto(path);
    await page.mouse.move(400, 400);
    await page.keyboard.press('p');
    await expect(page.locator('.paint-fab--can')).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(420, 420);
}

async function drag(page: Page, from: [number, number], to: [number, number], steps = 20) {
    await page.mouse.move(...from);
    await page.mouse.down();
    // A frame per step, like a hand: spray is laid down by time, so a drag that fits in one
    // frame (a fast, idle runner) would leave a thin speckle instead of a stroke.
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(
            from[0] + ((to[0] - from[0]) * i) / steps,
            from[1] + ((to[1] - from[1]) * i) / steps,
        );
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
    await page.mouse.up();
}

test.describe('mouse', () => {
    test.skip(({ isMobile }) => isMobile, 'mouse devices');

    test('paint off is the normal site; paint on gives the hollow spray ring', async ({ page }) => {
        await page.goto('/');
        await page.mouse.move(400, 400);
        await page.waitForTimeout(2500);
        // Off: no engine, no ring, the native cursor, and a drag is a normal drag.
        expect(await page.evaluate(() => !!window.slPaint)).toBe(false);
        await expect(page.locator('.spray-ring')).toHaveCount(0);
        expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('auto');
        await drag(page, [200, 500], [600, 520]);
        expect(await painted(page)).toBe(0);
        // That drag can end as a click in the hero terminal, which focuses its prompt (P would
        // type there, as it should).
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

        await page.keyboard.press('p');
        await expect(page.locator('.paint-fab--can')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-paint-toast]')).toContainText('Paint on');
        await page.mouse.move(420, 420);
        const art = page.locator('.spray-ring__art');
        await expect(art).toBeVisible();
        expect(await page.locator('.spray-ring').evaluate((el) => el.style.transform)).toContain(
            '420px',
        );
        // Hollow: the ring's own dots fill nothing at its centre (0, 0 in its viewBox) or just
        // inside its edge. (Its geometry, not a hit-test: the ring takes no pointer events.)
        expect(
            await art.evaluate((svg) => {
                const paths = [...svg.querySelectorAll('path')];
                const at = (x: number) => paths.some((p) => p.isPointInFill(new DOMPoint(x, 0)));
                const edge = Math.abs((svg as SVGSVGElement).viewBox.baseVal.x) - 2;
                return {
                    centre: at(0),
                    inside: at(edge - 2),
                    dots: paths.some((p) => p.getAttribute('d')),
                };
            }),
        ).toEqual({ centre: false, inside: false, dots: true });
        await drag(page, [200, 500], [600, 520]);
        await expect.poll(() => painted(page)).toBeGreaterThan(200);
        // Over the header the normal cursor is back.
        await page.mouse.move(400, 20);
        await expect(art).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(page.locator('.paint-fab--can')).toHaveAttribute('aria-pressed', 'false');
        await page.mouse.move(420, 420);
        await expect(art).toBeHidden();
    });

    test('painting over a link sprays instead of following it', async ({ page }) => {
        await ready(page);
        const cta = (await page.locator('.hero a.btn').first().boundingBox())!;
        const url = page.url();
        await page.mouse.click(cta.x + cta.width / 2, cta.y + cta.height / 2);
        await page.waitForTimeout(300);
        expect(page.url()).toBe(url);
        // The header stays usable while painting.
        await expect(page.locator('.nav-links a').first()).toBeVisible();
    });

    test('a dab that starts and ends between two frames still leaves paint', async ({ page }) => {
        await ready(page, '/contact/');
        // Hold every frame back, so down, move and up all land before the loop runs once.
        await page.evaluate(() => {
            const held: FrameRequestCallback[] = [];
            const orig = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = (cb) => (held.push(cb), held.length);
            (window as unknown as { release: () => void }).release = () => {
                window.requestAnimationFrame = orig;
                for (const cb of held.splice(0)) orig(cb);
            };
        });
        await page.mouse.move(300, 500);
        await page.mouse.down();
        await page.mouse.up();
        await page.evaluate(() => (window as unknown as { release: () => void }).release());
        await expect.poll(() => painted(page)).toBeGreaterThan(0);
    });

    test('paint fades by default and the loop stops after', async ({ page }) => {
        // Not the home page: its hero terminal types its intro with rAF for ~9s after load.
        await ready(page, '/contact/');

        await drag(page, [300, 500], [700, 500]);
        await expect.poll(() => painted(page)).toBeGreaterThan(0);
        await expect.poll(() => painted(page), { timeout: 6000 }).toBe(0);
        await expect(page.locator('.paint-layer canvas')).toHaveCount(0);
        const callbacks = await page.evaluate(
            () =>
                new Promise<number>((resolve) => {
                    let n = 0;
                    const orig = window.requestAnimationFrame.bind(window);
                    window.requestAnimationFrame = (cb) => (n++, orig(cb));
                    setTimeout(() => resolve(n), 800);
                }),
        );
        expect(callbacks, 'paint idles with no rAF').toBeLessThanOrEqual(2);
    });

    test('holding still drips down the page', async ({ page }) => {
        await page.addInitScript(() =>
            localStorage.setItem('sl-paint', JSON.stringify({ drips: 'lots', keep: true })),
        );
        await ready(page);
        await page.mouse.move(700, 300);
        await page.mouse.down();
        await page.waitForTimeout(1500);
        await page.mouse.up();
        // The lowest painted row keeps moving down after the can lifts, then settles.
        const lowest = () =>
            page.evaluate(() => {
                let low = 0;
                for (const cv of document.querySelectorAll<HTMLCanvasElement>(
                    '.paint-layer canvas',
                )) {
                    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
                    for (let i = d.length - 1; i >= 3; i -= 4)
                        if (d[i]) {
                            const y = Math.floor((i - 3) / 4 / cv.width) / cv.height;
                            low = Math.max(
                                low,
                                cv.getBoundingClientRect().top + y * cv.offsetHeight,
                            );
                            break;
                        }
                }
                return low;
            });
        const first = await lowest();
        await expect.poll(lowest, { timeout: 5000 }).toBeGreaterThan(first + 12);
    });

    test('Shift + wheel resizes without scrolling; the tip shows once, then goes', async ({
        page,
    }) => {
        await ready(page);
        const tip = page.locator('.spray-ring__tip');

        await expect(tip).toBeHidden();
        await drag(page, [300, 500], [500, 500]);
        await expect(tip).toBeVisible();
        const size = () => page.evaluate(() => JSON.parse(localStorage.getItem('sl-paint')!).size);
        const before = await page.evaluate(() => scrollY);
        await page.mouse.move(600, 400);
        await page.keyboard.down('Shift');
        await page.mouse.wheel(0, -120);
        await page.mouse.wheel(0, -120);
        await page.keyboard.up('Shift');
        await expect.poll(size).toBe(6); // the default width step 2, plus four
        expect(await page.evaluate(() => scrollY)).toBe(before);
        await expect(tip).toBeHidden();
        // Plain scrolling is untouched.
        await page.mouse.wheel(0, 400);
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
        // Done for good: it doesn't come back on the next visit.
        await ready(page, '/about/');
        await drag(page, [300, 500], [500, 500]);
        await expect(tip).toBeHidden();
    });

    test('kept paint stays with the page for the visit; a reload clears it', async ({ page }) => {
        await ready(page);
        await page.locator('.paint-fab--menu').click();
        await page.locator('[data-paint-keep]').check({ force: true });
        await page.keyboard.press('Escape');
        await drag(page, [300, 500], [700, 520]);
        await page.waitForTimeout(3500); // past the fade time: kept paint doesn't fade
        const n = await painted(page);
        expect(n).toBeGreaterThan(200);
        await page.keyboard.press('Escape'); // paint off: the header link is a link again
        await page.locator('.nav-links a[href*="about"]').click();
        await page.waitForURL(/about/);
        await page.goBack();
        await expect.poll(() => painted(page), { timeout: 8000 }).toBeGreaterThan(n * 0.8);
        await page.reload();
        await page.waitForTimeout(2500);
        expect(await painted(page)).toBe(0);
    });

    test('kept paint: a new colour sprayed over fresh paint covers it (R75)', async ({ page }) => {
        test.setTimeout(60_000); // four solid coats, a frame per step
        await page.addInitScript(() =>
            localStorage.setItem(
                'sl-paint',
                JSON.stringify({ color: '#ff0000', keep: true, drips: 'off', size: 4 }),
            ),
        );
        await ready(page, '/contact/');
        // Dots by colour along the stroke's middle row of cells.
        const counts = () =>
            page.evaluate(() => {
                const out = { red: 0, blue: 0 };
                for (const cv of document.querySelectorAll<HTMLCanvasElement>(
                    '.paint-layer canvas',
                )) {
                    const r = cv.getBoundingClientRect();
                    const y = Math.round(((500 - r.top) / r.height) * cv.height);
                    if (y < 0 || y >= cv.height) continue;
                    const x0 = Math.round(((350 - r.left) / r.width) * cv.width);
                    const x1 = Math.round(((550 - r.left) / r.width) * cv.width);
                    const d = cv.getContext('2d')!.getImageData(x0, y - 2, x1 - x0, 4).data;
                    // By hue: paint builds up (R103), so a coat is any shade of its colour.
                    for (let i = 0; i < d.length; i += 4) {
                        const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
                        if (r > 150 && r > g + 80 && r > b + 80) out.red++;
                        if (b > 150 && b > r + 80 && b > g + 80) out.blue++;
                    }
                }
                return out;
            });
        // A solid coat: slow passes, there and back, twice. Paint goes on by time, so this holds on a
        // fast machine and a slow CI runner alike.
        const coat = async () => {
            for (let k = 0; k < 2; k++) {
                await drag(page, [300, 500], [600, 500], 40);
                await drag(page, [600, 500], [300, 500], 40);
            }
        };
        await coat();
        const red = (await counts()).red;
        expect(red).toBeGreaterThan(0);
        await page.locator('.paint-fab--menu').click();
        await page.locator('[data-paint-hex]').fill('#0000ff');
        await page.keyboard.press('Escape');
        await page.mouse.move(420, 420);
        // One light pass already shows on top (before R75 it showed nothing at all) ...
        await drag(page, [300, 500], [600, 500]);
        expect((await counts()).blue).toBeGreaterThan(0);
        // ... and a solid coat covers the red: it shows only through the blue's last gaps.
        await coat();
        const after = await counts();
        expect(after.blue).toBeGreaterThan(after.red * 2);
        expect(after.red).toBeLessThan(red / 2);
    });

    test('menu: colours follow the theme until a custom one is picked', async ({ page }) => {
        await ready(page);
        const color = () =>
            page.evaluate(() => document.documentElement.style.getPropertyValue('--paint-color'));
        expect(await color()).toBe('#22c7ff'); // Burner's --title-hi
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'sunset'));
        await expect.poll(color).toBe('#ffd23f');
        await page.locator('.paint-fab--menu').click();
        const hex = page.locator('[data-paint-hex]');
        await hex.fill('#12ab34');
        await expect.poll(color).toBe('#12ab34');
        await expect(page.locator('input[name="paint-color"][value="custom"]')).toBeChecked();
        await hex.fill('nope');
        await expect(hex).toHaveAttribute('aria-invalid', 'true');
        // Each cap reads its width as the line it makes (R76).
        const width = page.locator('[data-paint-size-value]');
        await page.locator('.paint-cap', { hasText: 'Jumbo' }).click();
        await expect(width).toHaveText(/^\d+ cm line$/);
        await page.locator('.paint-cap', { hasText: 'Needle' }).click();
        await expect(width).toHaveText(/^0\.\d cm line$/);
        await page.locator('.paint-cap', { hasText: 'Block' }).click();
        await expect(width).toHaveText(/^\d+ × \d+ cells$/);
        await page.locator('.paint-opt', { hasText: 'Lots' }).click();
        await page.locator('.paint-opt', { hasText: 'Thin' }).click();
        expect(
            await page.evaluate(() => JSON.parse(localStorage.getItem('sl-paint')!)),
        ).toMatchObject({ color: '#12ab34', cap: 'block', drips: 'lots', flow: 'thin' });
    });
});

test.describe('undo (R98)', () => {
    test.skip(({ isMobile }) => isMobile, 'mouse devices');

    /** Painted pixels once the paint is still (no runs moving). */
    const settled = async (page: Page) => {
        await page.waitForTimeout(1800);
        return painted(page);
    };

    test('Ctrl+Z undoes one stroke at a time; Ctrl+Shift+Z and Ctrl+Y redo; the button too', async ({
        page,
    }) => {
        await ready(page, '/contact/');
        const undo = page.locator('.paint-fab--undo');
        await expect(undo).toBeHidden();
        await page.locator('.paint-fab--menu').click();
        await page.locator('[data-paint-keep]').check({ force: true });
        await page.keyboard.press('Escape');
        await drag(page, [300, 400], [700, 420]);
        const a = await settled(page);
        expect(a).toBeGreaterThan(200);
        await expect(undo).toBeVisible();
        await drag(page, [300, 500], [700, 520]);
        const ab = await settled(page);
        expect(ab).toBeGreaterThan(a + 200);

        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => painted(page)).toBe(a);
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await expect.poll(() => painted(page)).toBe(ab);
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => painted(page)).toBe(a);
        // The kit's button: the last step, and then it goes (nothing left to undo).
        await undo.click();
        await expect.poll(() => painted(page)).toBe(0);
        await expect(undo).toBeHidden();
        await page.keyboard.press('Control+y');
        await expect.poll(() => painted(page)).toBe(a);
    });

    test("Clear can be undone; in a text field Ctrl+Z is the field's own", async ({ page }) => {
        await ready(page, '/contact/');
        await page.locator('.paint-fab--menu').click();
        await page.locator('[data-paint-keep]').check({ force: true });
        await page.keyboard.press('Escape');
        await drag(page, [300, 400], [700, 420]);
        const a = await settled(page);
        await page.locator('.paint-fab--menu').click();
        await page.locator('[data-paint-clear]').click();
        await expect(page.locator('[data-paint-toast]')).toContainText('Ctrl+Z brings it back');
        expect(await painted(page)).toBe(0);
        await page.keyboard.press('Escape');
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => painted(page)).toBe(a);

        // Typing: the field undoes its text; the paint stays.
        const field = page.locator('#name');
        await field.focus();
        await page.keyboard.type('hello');
        await page.keyboard.press('ControlOrMeta+z');
        await page.waitForTimeout(300);
        expect(await painted(page)).toBe(a);
        expect(await field.inputValue()).not.toBe('hello');
    });
});

test.describe('chisel nib (R101)', () => {
    const stored = (page: Page) =>
        page.evaluate(() => JSON.parse(localStorage.getItem('sl-paint') ?? '{}').angle as number);

    test('the dial, Shift + [ ] and Alt + scroll turn the nib; the cursor turns with it', async ({
        page,
        isMobile,
    }) => {
        test.skip(isMobile, 'mouse devices');
        await ready(page, '/contact/');
        await page.locator('.paint-fab--menu').click();
        const nib = page.locator('[data-paint-nib]');
        await expect(nib).toBeHidden();
        await page.locator('input[name="paint-cap"][value="chisel"]').check({ force: true });
        await expect(nib).toBeVisible();
        const dial = page.locator('[data-paint-angle]');
        await expect(dial).toHaveAttribute('aria-valuenow', '45');
        await dial.focus();
        await page.keyboard.press('ArrowUp');
        await expect(dial).toHaveAttribute('aria-valuenow', '50');
        await page.keyboard.press('PageDown');
        await expect(dial).toHaveAttribute('aria-valuenow', '35');
        // Dragging: the nib points at the pointer.
        const b = (await dial.boundingBox())!;
        await page.mouse.click(b.x + b.width - 4, b.y + b.height / 2);
        await expect(dial).toHaveAttribute('aria-valuenow', '0');
        await page.mouse.click(b.x + b.width / 2, b.y + 4);
        await expect(dial).toHaveAttribute('aria-valuenow', '90');
        await expect(page.locator('[data-paint-angle-value]')).toHaveText('90°');
        const axe = await new AxeBuilder({ page })
            .include('#paint-menu')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
        await page.keyboard.press('Escape');

        await page.mouse.move(500, 400);
        const ring = () => page.locator('.spray-ring__art path').nth(1).getAttribute('d');
        const upright = await ring();
        await page.keyboard.press('Shift+BracketRight');
        await expect.poll(() => stored(page)).toBe(75);
        expect(await ring()).not.toBe(upright);
        await page.keyboard.press('Shift+BracketLeft');
        await page.keyboard.press('Shift+BracketLeft');
        await expect.poll(() => stored(page)).toBe(105);
        // Alt + scroll: a notch up turns it 15° anticlockwise, and the page doesn't scroll.
        await page.keyboard.down('Alt');
        await page.mouse.wheel(0, -100);
        await page.keyboard.up('Alt');
        await expect.poll(() => stored(page)).toBe(120);
        expect(await page.evaluate(() => scrollY)).toBe(0);
        // Width keys are untouched.
        const size = await page.evaluate(() => JSON.parse(localStorage.getItem('sl-paint')!).size);
        await page.keyboard.press(']');
        await expect
            .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sl-paint')!).size))
            .toBe(size + 1);
        expect(await stored(page)).toBe(120);
    });

    test('the dial turns by touch', async ({ page, isMobile }) => {
        test.skip(!isMobile, 'touch devices');
        await page.goto('/contact/');
        await page.waitForTimeout(1500);
        await page.locator('.paint-fab--menu').tap();
        await page.locator('.paint-cap:has(input[value="chisel"])').tap();
        const dial = page.locator('[data-paint-angle]');
        await expect(dial).toBeVisible();
        await dial.scrollIntoViewIfNeeded();
        const b = (await dial.boundingBox())!;
        await page.touchscreen.tap(b.x + b.width / 2, b.y + 4);
        await expect(dial).toHaveAttribute('aria-valuenow', '90');
        await page.touchscreen.tap(b.x + b.width - 6, b.y + 6);
        await expect(dial).toHaveAttribute('aria-valuenow', '45');
        expect(await stored(page)).toBe(45);
    });
});

test('the menu passes axe and fits the screen', async ({ page }) => {
    await page.goto('/');
    await page.locator('.paint-fab--menu').click();
    const menu = page.locator('#paint-menu');
    await expect(menu).toBeVisible();
    await page.waitForFunction(() => !!window.slPaint, null, { timeout: 8000 });
    const box = (await menu.boundingBox())!;
    const vw = page.viewportSize()!.width;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    const results = await new AxeBuilder({ page })
        .include('#paint-menu')
        .include('.paint-kit')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test('reduced motion: no kit, no cursor, no engine', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.mouse.move(300, 300);
    await page.waitForTimeout(2500);
    await expect(page.locator('.paint-kit')).toBeHidden();
    expect(await page.evaluate(() => !!window.slPaint)).toBe(false);
    await expect(page.locator('html')).not.toHaveClass(/spray-cursor/);
});

test.describe('touch', () => {
    test.skip(({ isMobile }) => !isMobile, 'touch devices');

    test('scrolling never paints; the can switches paint on; two fingers scroll', async ({
        page,
    }) => {
        await page.goto('/');
        await page.waitForTimeout(1500);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: string, pts: [number, number][]) =>
            cdp.send('Input.dispatchTouchEvent', {
                type: type as 'touchStart',
                touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
            });
        const swipe = async (from: [number, number], dy: number, fingers = 1, dx = 0) => {
            const at = (k: number) =>
                Array.from({ length: fingers }, (_, f) => [
                    from[0] + f * 60 + (dx * k) / 12,
                    from[1] + (dy * k) / 12,
                ]) as [number, number][];
            await touch('touchStart', at(0));
            for (let k = 1; k <= 12; k++) await touch('touchMove', at(k));
            await touch('touchEnd', []);
        };
        const scrollY = () => page.evaluate(() => scrollY);

        // Paint off: a swipe is a scroll, and the engine isn't even loaded.
        await swipe([200, 600], -300);
        await expect.poll(scrollY).toBeGreaterThan(100);
        expect(await page.evaluate(() => !!window.slPaint)).toBe(false);
        expect(await painted(page)).toBe(0);

        // Let the fling settle: a tap during one only stops it (no click), as on a real phone.
        await page.waitForTimeout(1000);
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await page.locator('.paint-fab--can').tap();
        await expect(page.locator('.paint-fab--can')).toHaveAttribute('aria-pressed', 'true');
        await swipe([60, 400], 40, 1, 260);
        expect(await scrollY()).toBe(0);
        await expect.poll(() => painted(page)).toBeGreaterThan(100);
        // Undo (R98) by touch: the kit's button takes the stroke back, then goes (before the paint
        // fades: faded paint leaves nothing to undo).
        const undo = page.locator('.paint-fab--undo');
        await expect(undo).toBeVisible();
        await undo.tap();
        await expect.poll(() => painted(page)).toBe(0);
        await expect(undo).toBeHidden();

        await swipe([120, 600], -300, 2);
        await expect.poll(scrollY).toBeGreaterThan(100);

        await page.waitForTimeout(1000);
        await page.locator('.paint-fab--can').tap();
        await expect(page.locator('.paint-capture')).toBeHidden();
    });
});
