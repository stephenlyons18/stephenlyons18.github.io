import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Canvas mode (R93): opened from the paint menu, paint a graffiti spot, kept per spot, follows the
// theme, exports a PNG, closes back to the menu button.

test.beforeEach(({ page }) => page.addInitScript(() => sessionStorage.setItem('sl-booted', '1')));

/** Painted pixels on the board (the canvas's paint layer, not the page's). */
const boardPainted = (page: Page) =>
    page.evaluate(() => {
        let n = 0;
        for (const cv of document.querySelectorAll<HTMLCanvasElement>(
            '.canvas .paint-layer canvas',
        )) {
            const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
        }
        return n;
    });

/** A checksum of the spot's pixels, and how many differ from the first (it has texture). */
const bgInfo = (page: Page) =>
    page.evaluate(() => {
        const cv = document.querySelector<HTMLCanvasElement>('.canvas__bg')!;
        if (!cv.width) return { sum: 0, varied: 0, w: 0, h: 0 };
        const d = new Uint32Array(
            cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data.buffer,
        );
        let sum = 0;
        let varied = 0;
        for (let i = 0; i < d.length; i++) {
            sum = (Math.imul(sum, 31) + d[i]!) >>> 0;
            if (d[i] !== d[0]) varied++;
        }
        return { sum, varied, w: cv.width, h: cv.height };
    });

async function openCanvas(page: Page) {
    await page.goto('/contact/');
    await page.locator('.paint-fab--menu').click();
    const btn = page.locator('[data-paint-canvas]');
    await expect(btn).toBeEnabled();
    await btn.click();
    await expect(page.locator('dialog.canvas')).toBeVisible();
    await expect.poll(async () => (await bgInfo(page)).varied).toBeGreaterThan(1000);
}

/** A board drag with a frame per step (spray is laid down by time). */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 24) {
    await page.mouse.move(...from);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(
            from[0] + ((to[0] - from[0]) * i) / steps,
            from[1] + ((to[1] - from[1]) * i) / steps,
        );
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
    await page.mouse.up();
}

const kept = (page: Page, spot: string) =>
    page.evaluate((k) => localStorage.getItem(k)?.length ?? 0, `sl-canvas-art:${spot}`);

test.describe('mouse', () => {
    test.skip(({ isMobile }) => isMobile, 'mouse devices');

    test('opens from the paint menu, paints the spot, keeps it, closes back to the menu', async ({
        page,
    }) => {
        await openCanvas(page);
        // Keep paint is on by default in the canvas.
        await page.locator('.canvas__bar [popovertarget="paint-menu"]').click();
        await expect(page.locator('#paint-menu [data-paint-keep]')).toBeChecked();
        await page.keyboard.press('Escape');
        await expect(page.locator('#paint-menu')).toBeHidden();
        await expect(page.locator('dialog.canvas')).toBeVisible();

        const box = (await page.locator('.canvas__board').boundingBox())!;
        await drag(page, [box.x + 80, box.y + 120], [box.x + 420, box.y + 160]);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(200);
        // The page's own paint layer got nothing.
        expect(
            await page.evaluate(
                () => document.querySelectorAll('body > .paint-layer canvas').length,
            ),
        ).toBe(0);
        // Kept as soon as the paint is still.
        await expect.poll(() => kept(page, 'brick')).toBeGreaterThan(20);

        // Escape closes it and focus goes back to the paint settings button.
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog.canvas')).toBeHidden();
        await expect(page.locator('.paint-fab--menu')).toBeFocused();
        await expect(page.locator('#paint-menu')).toHaveCount(1);

        // Next visit: the spot comes back with its paint.
        await page.reload();
        await openCanvas(page);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(200);
    });

    test('each spot keeps its own paint; wear and variant redraw the spot', async ({ page }) => {
        await openCanvas(page);
        const box = (await page.locator('.canvas__board').boundingBox())!;
        await drag(page, [box.x + 60, box.y + 100], [box.x + 300, box.y + 100]);
        await expect.poll(() => kept(page, 'brick')).toBeGreaterThan(20);
        const brick = await bgInfo(page);

        const spots = page.locator('#canvas-spots');
        await page.locator('.canvas__bar [popovertarget="canvas-spots"]').click();
        await expect(spots).toBeVisible();
        await spots.getByRole('radio', { name: 'Boxcar' }).check();
        await expect(page.locator('.canvas__bar [popovertarget="canvas-spots"]')).toContainText(
            'Boxcar',
        );
        await expect.poll(async () => (await bgInfo(page)).sum).not.toBe(brick.sum);
        await expect.poll(() => boardPainted(page)).toBe(0);

        const boxcar = await bgInfo(page);
        await spots.getByRole('radio', { name: 'Wrecked' }).check();
        await expect.poll(async () => (await bgInfo(page)).sum).not.toBe(boxcar.sum);
        const wrecked = await bgInfo(page);
        await spots.getByRole('button', { name: 'New variant' }).click();
        await expect.poll(async () => (await bgInfo(page)).sum).not.toBe(wrecked.sum);

        await spots.getByRole('radio', { name: 'Brick wall' }).check();
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(100);
        // The choice is remembered.
        expect(
            await page.evaluate(() => JSON.parse(localStorage.getItem('sl-canvas')!).surface),
        ).toBe('brick');
    });

    test('the spot follows the colour theme', async ({ page }) => {
        await openCanvas(page);
        const before = await bgInfo(page);
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'sunset'));
        await expect.poll(async () => (await bgInfo(page)).sum).not.toBe(before.sum);
        const after = await bgInfo(page);
        expect([after.w, after.h]).toEqual([before.w, before.h]);
    });

    test('exports the spot and the paint as a crisp PNG', async ({ page }) => {
        await openCanvas(page);
        const exportPng = async () => {
            const [dl] = await Promise.all([
                page.waitForEvent('download'),
                page.locator('[data-canvas-export]').click(),
            ]);
            expect(dl.suggestedFilename()).toMatch(/^graffiti-brick-\d{4}-\d{2}-\d{2}\.png$/);
            return readFileSync((await dl.path())!);
        };
        const blank = await exportPng();
        expect(blank.subarray(1, 4).toString()).toBe('PNG');
        const { w, h } = await bgInfo(page);
        // One dither dot is 4 px: the width and height of the board × 4.
        expect([blank.readUInt32BE(16), blank.readUInt32BE(20)]).toEqual([w * 4, h * 4]);
        await expect(page.locator('[data-canvas-status]')).toContainText(
            'Exported graffiti-brick-',
        );

        const box = (await page.locator('.canvas__board').boundingBox())!;
        await drag(page, [box.x + 60, box.y + 60], [box.x + 260, box.y + 200]);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(200);
        const art = await exportPng();
        expect(art.equals(blank)).toBe(false);
    });

    test('Undo (R98): the bar button and Ctrl+Z take back one stroke at a time', async ({
        page,
    }) => {
        await openCanvas(page);
        const undo = page.locator('.canvas__bar [data-paint-undo]');
        await expect(undo).toBeDisabled();
        const box = (await page.locator('.canvas__board').boundingBox())!;
        await drag(page, [box.x + 60, box.y + 60], [box.x + 260, box.y + 80]);
        await page.waitForTimeout(1800);
        const a = await boardPainted(page);
        await drag(page, [box.x + 60, box.y + 160], [box.x + 260, box.y + 180]);
        await page.waitForTimeout(1800);
        expect(await boardPainted(page)).toBeGreaterThan(a);
        await expect(undo).toBeEnabled();
        await undo.click();
        await expect.poll(() => boardPainted(page)).toBe(a);
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => boardPainted(page)).toBe(0);
        await expect(undo).toBeDisabled();
        // The undo is kept too: the board's copy goes with the paint.
        await expect.poll(() => kept(page, 'brick')).toBe(0);
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await expect.poll(() => boardPainted(page)).toBe(a);
    });

    test('Clear wipes the board and its kept copy; the dialog passes axe', async ({ page }) => {
        await openCanvas(page);
        const box = (await page.locator('.canvas__board').boundingBox())!;
        await drag(page, [box.x + 60, box.y + 60], [box.x + 260, box.y + 80]);
        await expect.poll(() => kept(page, 'brick')).toBeGreaterThan(20);
        await page.locator('.canvas__bar [popovertarget="paint-menu"]').click();
        await page.locator('#paint-menu [data-paint-clear]').click();
        await expect.poll(() => boardPainted(page)).toBe(0);
        expect(await kept(page, 'brick')).toBe(0);
        await expect(page.locator('[data-canvas-status]')).toContainText('Paint cleared');
        await page.keyboard.press('Escape');

        await page.locator('.canvas__bar [popovertarget="canvas-spots"]').click();
        const results = await new AxeBuilder({ page })
            .include('dialog.canvas')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    });
});

test.describe('touch', () => {
    test.skip(({ isMobile }) => !isMobile, 'touch devices');

    test('one finger paints the spot; the page underneath never scrolls', async ({ page }) => {
        await page.goto('/contact/');
        await page.waitForTimeout(1200);
        await page.locator('.paint-fab--menu').tap();
        await expect(page.locator('[data-paint-canvas]')).toBeEnabled();
        await page.locator('[data-paint-canvas]').tap();
        await expect(page.locator('dialog.canvas')).toBeVisible();
        await expect.poll(async () => (await bgInfo(page)).varied).toBeGreaterThan(500);

        const cdp = await page.context().newCDPSession(page);
        const touch = (type: string, pts: [number, number][]) =>
            cdp.send('Input.dispatchTouchEvent', {
                type: type as 'touchStart',
                touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
            });
        const box = (await page.locator('.canvas__board').boundingBox())!;
        await touch('touchStart', [[box.x + 40, box.y + 200]]);
        for (let k = 1; k <= 16; k++) {
            await touch('touchMove', [[box.x + 40 + k * 15, box.y + 200 - k * 4]]);
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
        }
        await touch('touchEnd', []);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(100);
        expect(await page.evaluate(() => scrollY)).toBe(0);

        // A tap straight after a touch gesture can be taken as the gesture's end, not a click (as on
        // a real phone): let it settle first.
        await page.waitForTimeout(800);
        await page.locator('[data-canvas-close]').tap();
        await expect(page.locator('dialog.canvas')).toBeHidden();
    });
});
