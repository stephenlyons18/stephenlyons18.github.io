import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { buildShades } from '../src/lib/paint/build';

// The canvas (R93; its own page, /canvas/, since R99): opened from the paint menu with a dither
// dissolve, paint a graffiti spot, kept per spot, follows the theme, exports a PNG, and Back returns
// to the page it came from. The header's Colours and Accessibility menus work here too. Zoom and pan
// (R100) by keys, the wheel (R104), Space or the middle button, the zoom bar and the map, and two fingers.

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

/** The spot is drawn and paint is attached to the board. */
async function ready(page: Page) {
    await expect(page.locator('.canvas')).toBeVisible();
    await expect.poll(async () => (await bgInfo(page)).varied).toBeGreaterThan(500);
    await expect(page.locator('.canvas__board .paint-capture')).toHaveCount(1);
    // The dissolve in takes the pointer until it's done, as it would a visitor's.
    await expect
        .poll(() =>
            page.evaluate(() => document.documentElement.matches(':active-view-transition')),
        )
        .toBe(false);
}

/** From a page, through the paint menu's link, as a visitor gets there. */
async function openCanvas(page: Page, from = '/contact/') {
    await page.goto(from);
    await page.locator('.paint-fab--menu').click();
    await page.locator('[data-paint-canvas]').click();
    await expect(page).toHaveURL(/\/canvas\/$/);
    await ready(page);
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

/** The view's transform (R100): where the canvas's top left sits on the board, and its zoom. */
const viewOf = (page: Page) =>
    page.locator('.canvas__view').evaluate((el) => {
        const m = /translate\(([-\d.]+)px, ?([-\d.]+)px\) scale\(([\d.]+)\)/.exec(
            el.style.transform,
        );
        return m ? { x: +m[1]!, y: +m[2]!, z: +m[3]! } : { x: 0, y: 0, z: 1 };
    });

/** Where the paint is on the canvas (canvas px at zoom 1): the middle of its painted pixels. */
const paintCentre = (page: Page) =>
    page.evaluate(() => {
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (const cv of document.querySelectorAll<HTMLCanvasElement>(
            '.canvas .paint-layer canvas',
        )) {
            const kx = parseFloat(cv.style.width) / cv.width;
            const ky = parseFloat(cv.style.height) / cv.height;
            const top = parseFloat(cv.style.top);
            const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
            for (let i = 0; i < cv.width * cv.height; i++)
                if (d[i * 4 + 3]) {
                    sx += (i % cv.width) * kx;
                    sy += top + Math.floor(i / cv.width) * ky;
                    n++;
                }
        }
        return n ? { x: sx / n, y: sy / n } : null;
    });

const zoomLabel = (page: Page) => page.locator('[data-canvas-zoom-label]');

/** The paint layer's pixels, as one checksum (exact before/after comparisons). */
const paintHash = (page: Page) =>
    page.evaluate(() => {
        let h = 0;
        for (const cv of document.querySelectorAll<HTMLCanvasElement>(
            '.canvas .paint-layer canvas',
        )) {
            const d = new Uint32Array(
                cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data.buffer,
            );
            for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]! + i) >>> 0;
        }
        return h;
    });

/** Wait until the paint stops changing (its runs have settled). */
async function settled(page: Page) {
    let last = -1;
    await expect
        .poll(
            async () => {
                const h = await paintHash(page);
                const same = h === last;
                last = h;
                return same;
            },
            { intervals: [400] },
        )
        .toBe(true);
    return last;
}

/** Paint pixels of a colour (#rrggbb), in any of its shades of build (R103), in a client rect. */
const pixelsOf = (page: Page, hex: string, r: { x: number; y: number; w: number; h: number }) =>
    page.evaluate(
        ([shades, r]) => {
            const want = new Set(shades.map((h) => parseInt(h.slice(1), 16)));
            let count = 0;
            for (const cv of document.querySelectorAll<HTMLCanvasElement>(
                '.canvas .paint-layer canvas',
            )) {
                const b = cv.getBoundingClientRect();
                const kx = cv.width / b.width;
                const ky = cv.height / b.height;
                const x0 = Math.max(0, Math.floor((r.x - b.left) * kx));
                const y0 = Math.max(0, Math.floor((r.y - b.top) * ky));
                const x1 = Math.min(cv.width, Math.ceil((r.x + r.w - b.left) * kx));
                const y1 = Math.min(cv.height, Math.ceil((r.y + r.h - b.top) * ky));
                if (x1 <= x0 || y1 <= y0) continue;
                const d = cv.getContext('2d')!.getImageData(x0, y0, x1 - x0, y1 - y0).data;
                for (let i = 0; i < d.length; i += 4)
                    if (d[i + 3] && want.has((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!)) count++;
            }
            return count;
        },
        [buildShades(hex), r] as const,
    );

/** The paint colour (#rrggbb) most of a box (±r dots) around a client point shows, or null. */
const paintAt = (page: Page, x: number, y: number, r = 4) =>
    page.evaluate(
        ([x, y, r]) => {
            const n = new Map<number, number>();
            for (const cv of document.querySelectorAll<HTMLCanvasElement>(
                '.canvas .paint-layer canvas',
            )) {
                const b = cv.getBoundingClientRect();
                const kx = cv.width / b.width;
                const ky = cv.height / b.height;
                const cx = Math.floor((x - b.left) * kx);
                const cy = Math.floor((y - b.top) * ky);
                if (cx < r || cy < r || cx >= cv.width - r || cy >= cv.height - r) continue;
                const d = cv
                    .getContext('2d')!
                    .getImageData(cx - r, cy - r, 2 * r + 1, 2 * r + 1).data;
                for (let i = 0; i < d.length; i += 4)
                    if (d[i + 3]) {
                        const k = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
                        n.set(k, (n.get(k) ?? 0) + 1);
                    }
            }
            const top = [...n].sort((a, b) => b[1] - a[1])[0];
            return top ? '#' + top[0].toString(16).padStart(6, '0') : null;
        },
        [x, y, r] as const,
    );

/** Pick swatch `i` in the paint menu (opened from the bar) and close it; returns its colour. */
async function pickSwatch(page: Page, i: number) {
    await page.locator('.canvas__bar [popovertarget="paint-menu"]').click();
    const sw = page.locator('#paint-menu input[name="paint-color"]').nth(i);
    await sw.check();
    await page.keyboard.press('Escape');
    return page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--paint-color').trim(),
    );
}

/** Scrub back and forth over a box, a frame per move: a thick, solid coat that runs. */
async function scrub(page: Page, x: number, y: number, w: number, h: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let row = 0; row <= h; row += 12)
        for (const [a, b] of [
            [x, x + w],
            [x + w, x],
        ] as const)
            for (let k = 0; k <= 12; k++) {
                await page.mouse.move(a + ((b - a) * k) / 12, y + row);
                await page.evaluate(() => new Promise((r) => setTimeout(r, 40)));
            }
    await page.mouse.up();
}

test.describe('mouse', () => {
    test.skip(({ isMobile }) => isMobile, 'mouse devices');

    test('opens from the paint menu, paints the spot, keeps it, Back returns to the page', async ({
        page,
    }) => {
        await openCanvas(page);
        // The page's own paint kit stays out of the way: the bar has Undo and Paint.
        await expect(page.locator('.paint-kit')).toBeHidden();
        // Keep paint is on by default in the canvas.
        await page.locator('.canvas__bar [popovertarget="paint-menu"]').click();
        await expect(page.locator('#paint-menu [data-paint-keep]')).toBeChecked();
        await page.keyboard.press('Escape');
        await expect(page.locator('#paint-menu')).toBeHidden();
        // On the canvas, the menu doesn't offer page paint or the canvas itself.
        await page.locator('.canvas__bar [popovertarget="paint-menu"]').click();
        await expect(page.locator('#paint-menu [data-paint-canvas]')).toBeHidden();
        await page.keyboard.press('Escape');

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

        // Back goes to the page it came from.
        await page.locator('[data-canvas-back]').click();
        await expect(page).toHaveURL(/\/contact\/$/);
        await expect(page.locator('.paint-fab--menu')).toBeVisible();

        // Next visit, straight to the address: the spot comes back with its paint.
        await page.goto('/canvas/');
        await ready(page);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(200);
        // With nowhere on the site to go back to, Back goes home.
        await page.locator('[data-canvas-back]').click();
        await expect(page).toHaveURL(/\/$/);
    });

    test('the header menus work here: a theme from Colours recolours the spot', async ({
        page,
    }) => {
        await page.goto('/canvas/');
        await ready(page);
        const before = await bgInfo(page);
        await page.locator('.site-header [popovertarget="accessibility-menu"]').click();
        await page
            .locator('#accessibility-menu')
            .getByRole('radio', { name: /Sunset/ })
            .check();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'sunset');
        await expect.poll(async () => (await bgInfo(page)).sum).not.toBe(before.sum);
        // Reduced motion from the same menu: paint leaves, the spot stays, the page says why.
        await page.locator('#accessibility-menu [data-accessibility="motion"]').check();
        await expect(page.locator('.canvas__off')).toBeVisible();
        await expect(page.locator('.canvas__board .paint-capture')).toHaveCount(0);
        await page.locator('#accessibility-menu [data-accessibility="motion"]').uncheck();
        await expect(page.locator('.canvas__off')).toBeHidden();
        await expect(page.locator('.canvas__board .paint-capture')).toHaveCount(1);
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

    test('R102: a new colour covers the old one and its runs; undo puts back exactly what was there', async ({
        page,
    }) => {
        test.setTimeout(90_000);
        await openCanvas(page);
        const box = (await page.locator('.canvas__board').boundingBox())!;
        const first = await pickSwatch(page, 0);
        // The first colour, held until it runs.
        await scrub(page, box.x + 80, box.y + 60, 160, 60);
        const before = await settled(page);
        expect(await pixelsOf(page, first, { x: box.x, y: box.y, w: 400, h: 400 })).toBeGreaterThan(
            500,
        );
        // A second colour over it, wider and taller, held as long: over its runs too.
        const second = await pickSwatch(page, 2);
        expect(second).not.toBe(first);
        await scrub(page, box.x + 50, box.y + 40, 220, 170);
        await settled(page);
        // Where the second coat went on thick, the first is gone, runs included. (The mortar
        // takes less paint, so there a thin new coat still shows the old through its gaps: R75.)
        const core = { x: box.x + 70, y: box.y + 60, w: 180, h: 130 };
        const b = await pixelsOf(page, second, core);
        expect(b).toBeGreaterThan(1000);
        expect(await pixelsOf(page, first, core)).toBeLessThan(b * 0.02);
        // Undo: exactly the first coat and its runs again, not a pixel of the second left.
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => paintHash(page)).toBe(before);
        expect(
            await pixelsOf(page, second, { x: box.x, y: box.y, w: box.width, h: box.height }),
        ).toBe(0);
    });

    test('R103: a quick pass is a light coat; holding on builds it up to the colour picked', async ({
        page,
    }) => {
        await openCanvas(page);
        const box = (await page.locator('.canvas__board').boundingBox())!;
        const picked = await pickSwatch(page, 0);
        await drag(page, [box.x + 40, box.y + 80], [box.x + 340, box.y + 80], 10);
        await page.mouse.move(box.x + 200, box.y + 240);
        await page.mouse.down();
        await page.waitForTimeout(1500);
        await page.mouse.up();
        await settled(page);
        const pass = await paintAt(page, box.x + 190, box.y + 80);
        const held = await paintAt(page, box.x + 200, box.y + 240, 1);
        expect(held).toBe(picked);
        expect(pass).not.toBeNull();
        expect(pass).not.toBe(picked);
        // A light coat of the same colour: darker and duller, not another hue.
        const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        const [p, k] = [rgb(pass!), rgb(picked)];
        expect(Math.max(...p)).toBeLessThan(Math.max(...k));
        expect(p.indexOf(Math.max(...p))).toBe(k.indexOf(Math.max(...k)));
        // Kept: a reload brings both shades back as they were.
        await expect.poll(() => kept(page, 'brick')).toBeGreaterThan(20);
        await page.reload();
        await ready(page);
        await expect.poll(() => paintAt(page, box.x + 200, box.y + 240, 1)).toBe(picked);
        expect(await paintAt(page, box.x + 190, box.y + 80)).toBe(pass);
    });

    test('Clear wipes the board and its kept copy; the page passes axe', async ({ page }) => {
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
            .include('.canvas')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    });

    test('zoom and pan (R100): keys and the wheel (R104) zoom at the pointer, paint lands under it, Space, the middle button and a sideways scroll pan, the map moves the view', async ({
        page,
    }) => {
        await page.goto('/canvas/');
        await ready(page);
        const map = page.locator('[data-canvas-map]');
        await expect(zoomLabel(page)).toHaveText('100%');
        await expect(map).toBeHidden();
        const b = (await page.locator('.canvas__board').boundingBox())!;

        // + twice at a point: 200%, and the canvas point under the pointer stays under it.
        const p = { x: b.width * 0.3, y: b.height * 0.4 };
        await page.mouse.move(b.x + p.x, b.y + p.y);
        await page.keyboard.press('+');
        await page.keyboard.press('=');
        await expect(zoomLabel(page)).toHaveText('200%');
        await expect(map).toBeVisible();
        let v = await viewOf(page);
        expect(v.z).toBe(2);
        expect((p.x - v.x) / v.z).toBeCloseTo(p.x, 0);
        expect((p.y - v.y) / v.z).toBeCloseTo(p.y, 0);

        // Paint lands under the pointer at any zoom.
        const q = { x: b.width * 0.6, y: b.height * 0.6 };
        await drag(page, [b.x + q.x - 40, b.y + q.y], [b.x + q.x + 40, b.y + q.y]);
        await page.waitForTimeout(400);
        const at = (await paintCentre(page))!;
        expect(Math.abs(at.x - (q.x - v.x) / v.z)).toBeLessThan(14);
        expect(Math.abs(at.y - (q.y - v.y) / v.z)).toBeLessThan(14);
        // (Not where it would be without the zoom.)
        expect(Math.hypot(at.x - q.x, at.y - q.y)).toBeGreaterThan(60);
        const painted = await boardPainted(page);

        // The wheel zooms toward the pointer (R104): a notch up and the canvas point under it
        // stays under it; a notch down undoes it. A sideways scroll moves the view.
        const r = { x: b.width * 0.7, y: b.height * 0.35 };
        await page.mouse.move(b.x + r.x, b.y + r.y);
        const under = { x: (r.x - v.x) / v.z, y: (r.y - v.y) / v.z };
        await page.mouse.wheel(0, -100);
        await expect(zoomLabel(page)).toHaveText('240%');
        let w = await viewOf(page);
        expect((r.x - w.x) / w.z).toBeCloseTo(under.x, 0);
        expect((r.y - w.y) / w.z).toBeCloseTo(under.y, 0);
        await page.mouse.wheel(0, 100);
        await expect(zoomLabel(page)).toHaveText('200%');
        w = await viewOf(page);
        expect(w.x).toBeCloseTo(v.x, 0);
        expect(w.y).toBeCloseTo(v.y, 0);
        v = w;
        await page.mouse.wheel(120, 0);
        await expect.poll(async () => (await viewOf(page)).x).toBeCloseTo(v.x - 120, 0);
        expect((await viewOf(page)).z).toBe(2);
        v = await viewOf(page);
        // Shift + scroll doesn't move or zoom it (it's the width).
        await page.keyboard.down('Shift');
        await page.mouse.wheel(0, 120);
        await page.keyboard.up('Shift');
        await page.waitForTimeout(200);
        expect(await viewOf(page)).toEqual(v);

        // Space + drag moves the view and paints nothing; so does the middle button.
        await page.keyboard.down('Space');
        await page.mouse.move(b.x + 400, b.y + 200);
        await page.mouse.down();
        await page.mouse.move(b.x + 300, b.y + 150, { steps: 5 });
        await page.mouse.up();
        await page.keyboard.up('Space');
        await expect.poll(async () => (await viewOf(page)).x).toBe(v.x - 100);
        expect((await viewOf(page)).y).toBe(v.y - 50);
        v = await viewOf(page);
        await page.mouse.move(b.x + 300, b.y + 150);
        await page.mouse.down({ button: 'middle' });
        await page.mouse.move(b.x + 350, b.y + 190, { steps: 5 });
        await page.mouse.up({ button: 'middle' });
        await expect.poll(async () => (await viewOf(page)).x).toBe(v.x + 50);
        await page.waitForTimeout(300);
        expect(await boardPainted(page)).toBe(painted);

        // The map: a press centres the view there (its middle: the canvas's middle).
        const mb = (await map.locator('canvas').boundingBox())!;
        await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
        // (The view shows on the next frame.)
        const centre = async () => {
            const w = await viewOf(page);
            return Math.hypot(
                (b.width / 2 - w.x) / w.z - b.width / 2,
                (b.height / 2 - w.y) / w.z - b.height / 2,
            );
        };
        await expect.poll(centre).toBeLessThan(6);

        // The bar: + and − step, the slider goes all the way, Fit fits; 0 fits too.
        await page.locator('[data-canvas-zoom="1"]').click();
        await expect(zoomLabel(page)).toHaveText('300%');
        await page.locator('[data-canvas-zoom="-1"]').click();
        await expect(zoomLabel(page)).toHaveText('200%');
        await page.locator('[data-canvas-zoom-range]').fill('100');
        await expect(zoomLabel(page)).toHaveText('800%');
        const results = await new AxeBuilder({ page })
            .include('.canvas')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes[0]?.target}`)).toEqual([]);
        await page.locator('[data-canvas-fit]').click();
        await expect(zoomLabel(page)).toHaveText('100%');
        await expect(map).toBeHidden();
        expect(await viewOf(page)).toEqual({ x: 0, y: 0, z: 1 });
        await page.keyboard.press('+');
        await page.keyboard.press('0');
        await expect(zoomLabel(page)).toHaveText('100%');
    });
});

test.describe('touch', () => {
    test.skip(({ isMobile }) => !isMobile, 'touch devices');

    test('one finger paints the spot; the page underneath never scrolls', async ({ page }) => {
        await page.goto('/contact/');
        await page.waitForTimeout(1200);
        await page.locator('.paint-fab--menu').tap();
        await page.locator('[data-paint-canvas]').tap();
        await expect(page).toHaveURL(/\/canvas\/$/);
        await ready(page);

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
        await page.locator('[data-canvas-back]').tap();
        await expect(page).toHaveURL(/\/contact\/$/);
    });

    test('zoom (R100): two fingers pinch and pan, one still sprays, the pinch leaves no dab; the bar and map by tap', async ({
        page,
    }) => {
        await page.goto('/canvas/');
        await ready(page);
        await page.waitForTimeout(800);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: string, pts: [number, number][]) =>
            cdp.send('Input.dispatchTouchEvent', {
                type: type as 'touchStart',
                touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
            });
        const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
        const b = (await page.locator('.canvas__board').boundingBox())!;
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;

        // One finger sprays.
        await touch('touchStart', [[cx - 100, cy + 60]]);
        for (let k = 1; k <= 16; k++) {
            await touch('touchMove', [[cx - 100 + k * 12, cy + 60]]);
            await frame();
        }
        await touch('touchEnd', []);
        await expect.poll(() => boardPainted(page)).toBeGreaterThan(100);

        // Two fingers spread: zoom, about the point between them.
        await touch('touchStart', [
            [cx - 30, cy],
            [cx + 30, cy],
        ]);
        for (let k = 1; k <= 12; k++) {
            await touch('touchMove', [
                [cx - 30 - k * 6, cy],
                [cx + 30 + k * 6, cy],
            ]);
            await frame();
        }
        await touch('touchEnd', []);
        let v = await viewOf(page);
        expect(v.z).toBeGreaterThan(2.5);
        expect((cx - b.x - v.x) / v.z).toBeCloseTo(cx - b.x, -1);
        await expect(page.locator('[data-canvas-map]')).toBeVisible();

        // Two fingers together: pan.
        await touch('touchStart', [
            [cx - 40, cy],
            [cx + 40, cy],
        ]);
        for (let k = 1; k <= 8; k++) {
            await touch('touchMove', [
                [cx - 40 + k * 5, cy + k * 5],
                [cx + 40 + k * 5, cy + k * 5],
            ]);
            await frame();
        }
        await touch('touchEnd', []);
        const moved = await viewOf(page);
        expect(moved.x - v.x).toBeCloseTo(40, 0);
        expect(moved.y - v.y).toBeCloseTo(40, 0);
        expect(moved.z).toBeCloseTo(v.z, 5);
        v = moved;

        // The pinches left no paint of their own: one undo takes the only stroke away.
        await page.waitForTimeout(800);
        await page.locator('.canvas__bar [data-paint-undo]').tap();
        await expect.poll(() => boardPainted(page)).toBe(0);
        await expect(page.locator('.canvas__bar [data-paint-undo]')).toBeDisabled();

        // The bar by tap.
        await page.locator('[data-canvas-fit]').tap();
        await expect(zoomLabel(page)).toHaveText('100%');
        await page.locator('[data-canvas-zoom="1"]').tap();
        await expect(zoomLabel(page)).toHaveText('150%');
        expect(await page.evaluate(() => scrollY)).toBe(0);
    });
});

test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('no paint, but the spot shows and exports, and the page says how to paint', async ({
        page,
    }) => {
        await page.goto('/canvas/');
        await expect.poll(async () => (await bgInfo(page)).varied).toBeGreaterThan(500);
        await expect(page.locator('.canvas__off')).toBeVisible();
        await expect(page.locator('.canvas__bar [data-paint-undo]')).toBeHidden();
        await page.waitForTimeout(800);
        expect(await page.evaluate(() => !!window.slPaint)).toBe(false);
        const [dl] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('[data-canvas-export]').click(),
        ]);
        expect(dl.suggestedFilename()).toMatch(/\.png$/);

        // Zoom still works (it's a view, not motion), and with no paint a drag moves the view.
        const b = (await page.locator('.canvas__board').boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.keyboard.press('+');
        await expect(zoomLabel(page)).toHaveText('150%');
        const v = await viewOf(page);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2 - 60, b.y + b.height / 2, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => (await viewOf(page)).x).toBe(v.x - 60);
    });
});

test('phones: the bar is one row, every button named and ≥ 44px, down to 320px (R119)', async ({
    page,
    isMobile,
}) => {
    test.skip(!isMobile, 'wide screens have room for the title and full labels');
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto('/canvas/');
        const bar = page.locator('.canvas__bar');
        expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(62);
        for (const name of [
            /^Spot: Brick wall/,
            'Undo',
            'Paint',
            'Export PNG',
            'Leave the canvas',
        ]) {
            const el = bar.getByRole(name === 'Leave the canvas' ? 'link' : 'button', { name });
            const box = (await el.boundingBox())!;
            expect(
                Math.round(Math.min(box.width, box.height)),
                `${name} ${width}`,
            ).toBeGreaterThanOrEqual(44);
            expect(box.x + box.width, `${name} ${width}`).toBeLessThanOrEqual(width);
        }
    }
});
