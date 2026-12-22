import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The /projects/ lightbox (ProjectGallery.astro + Lightbox.astro): a native modal <dialog>.

test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => sessionStorage.setItem('sl-booted', '1'));
});

const thumb = (page: Page) => page.locator('[data-lightbox]').first();
const dialog = (page: Page) => page.locator('dialog.lightbox');

/** Wait out the zoom (Lightbox.astro marks the dialog while its View Transition runs). */
async function settled(page: Page) {
    await page.waitForFunction(() => !document.querySelector('dialog.lightbox[data-zooming]'));
}

async function openFirst(page: Page) {
    await page.goto('/projects/');
    await thumb(page).scrollIntoViewIfNeeded();
    await thumb(page).click();
    await expect(dialog(page)).toBeVisible();
    await settled(page);
    await expect
        .poll(() =>
            dialog(page)
                .locator('img')
                .evaluate((i: HTMLImageElement) => i.naturalWidth),
        )
        .toBeGreaterThan(0);
}

test('thumbnail opens the full-size image in a modal dialog', async ({ page }) => {
    await openFirst(page);
    const want = await thumb(page).getAttribute('data-src');
    const img = dialog(page).locator('img');
    expect(await img.getAttribute('src')).toBe(want);
    expect(await img.getAttribute('alt')).toBe(
        await thumb(page).locator('img').getAttribute('alt'),
    );
    // Modal: focus is inside, and the page underneath can't scroll.
    expect(await page.evaluate(() => !!document.activeElement?.closest('dialog.lightbox'))).toBe(
        true,
    );
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
        'hidden',
    );
    // The image fits the viewport.
    const box = (await img.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(box.width).toBeLessThanOrEqual(vp.width);
});

test('Escape closes it and focus returns to the thumbnail', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hardware keyboard on phones');
    await openFirst(page);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(thumb(page)).toBeFocused();
});

test('the close button and a tap anywhere close it', async ({ page }) => {
    await openFirst(page);
    await dialog(page).locator('.lightbox-close').click();
    await expect(dialog(page)).toBeHidden();
    await settled(page);
    await thumb(page).click();
    await expect(dialog(page)).toBeVisible();
    await settled(page);
    const vp = page.viewportSize()!;
    await page.mouse.click(8, vp.height - 8); // the backdrop corner
    await expect(dialog(page)).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe(
        'hidden',
    );
});

test('keyboard: Enter on a focused thumbnail opens it', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hardware keyboard on phones');
    await page.goto('/projects/');
    await thumb(page).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
});

const src = (page: Page) => dialog(page).locator('img').getAttribute('src');

test('previous, next and the arrow keys go round the project’s images (R118)', async ({
    page,
    isMobile,
}) => {
    await openFirst(page);
    const all = await page.locator('[data-lightbox]').count();
    expect(all).toBeGreaterThan(1);
    const first = await src(page);
    const count = dialog(page).locator('.lightbox-count');
    await expect(count).toHaveText(`1 / ${all}`);
    const next = dialog(page).getByRole('button', { name: 'Next image' });
    const box = (await next.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await next.click();
    await expect(count).toHaveText(`2 / ${all}`);
    const second = page.locator('[data-lightbox]').nth(1);
    expect(await src(page)).toBe(await second.getAttribute('data-src'));
    await expect(dialog(page).locator('.lightbox-caption')).toHaveText(
        (await second.getAttribute('data-caption'))!,
    );
    if (isMobile) await dialog(page).getByRole('button', { name: 'Previous image' }).click();
    else await page.keyboard.press('ArrowLeft');
    await expect(count).toHaveText(`1 / ${all}`);
    expect(await src(page)).toBe(first);
    // Back from the first is the last; closing returns to the thumbnail on show.
    await dialog(page).getByRole('button', { name: 'Previous image' }).click();
    await expect(count).toHaveText(`${all} / ${all}`);
    await dialog(page).locator('.lightbox-close').click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator('[data-lightbox]').nth(all - 1)).toBeFocused();
});

test('touch: a sideways swipe turns the page, a short or upright one does not', async ({
    page,
    isMobile,
}) => {
    test.skip(!isMobile, 'touch only');
    await openFirst(page);
    const count = dialog(page).locator('.lightbox-count');
    const swipe = (dx: number, dy: number) =>
        dialog(page)
            .locator('img')
            .evaluate(
                (el, [x, y]) => {
                    const at = (cx: number, cy: number) =>
                        new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
                    const from = at(200, 300);
                    const to = at(200 + x!, 300 + y!);
                    const o = { bubbles: true, cancelable: true };
                    el.dispatchEvent(
                        new TouchEvent('touchstart', {
                            ...o,
                            touches: [from],
                            changedTouches: [from],
                        }),
                    );
                    el.dispatchEvent(new TouchEvent('touchend', { ...o, changedTouches: [to] }));
                },
                [dx, dy],
            );
    await swipe(-20, 0);
    await swipe(-60, 90);
    await expect(count).toHaveText(/^1 \//);
    await swipe(-120, 10);
    await expect(count).toHaveText(/^2 \//);
    await swipe(120, -10);
    await expect(count).toHaveText(/^1 \//);
});

test('photo captions show under the thumbnails', async ({ page }) => {
    await page.goto('/projects/');
    for (const item of await page.locator('.card__image-item:has(figcaption)').all()) {
        const box = (await item.boundingBox())!;
        const cap = (await item.locator('figcaption').boundingBox())!;
        const img = (await item.locator('img').boundingBox())!;
        expect(cap.height).toBeGreaterThan(16);
        expect(cap.y).toBeGreaterThanOrEqual(img.y + img.height - 1);
        expect(cap.y + cap.height).toBeLessThanOrEqual(box.y + box.height + 1);
    }
});

test('open lightbox has no serious axe violations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFirst(page);
    const results = await new AxeBuilder({ page })
        .include('dialog.lightbox')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(
        results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);
});
