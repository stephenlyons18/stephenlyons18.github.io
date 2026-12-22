import { expect, test } from '@playwright/test';

test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => sessionStorage.setItem('sl-booted', '1'));
});

const overlay = '.terminal-overlay';

test('terminal button opens the terminal and runs a command', async ({ page }) => {
    await page.goto('/about/');
    await page.locator('.nav-terminal-btn').click();
    await expect(page.locator(overlay)).toHaveClass(/active/);
    const input = page.locator('#terminal-input');
    await expect(input).toBeFocused();
    await input.fill('whoami');
    await input.press('Enter');
    await expect(page.locator('#terminal-body')).toContainText('Cybersecurity Engineer');
    await input.press('Escape');
    await expect(page.locator(overlay)).not.toHaveClass(/active/);
});

// R89 (WCAG 2.4.3): closing the dialog puts focus back where it was, so the next key isn't lost in it.
test('closing the terminal returns focus to the button that opened it', async ({ page }) => {
    await page.goto('/about/');
    const button = page.locator('.nav-terminal-btn');
    const input = page.locator('#terminal-input');
    for (const close of ['exit', 'Escape']) {
        await button.focus();
        await button.press('Enter');
        await expect(page.locator(overlay)).toHaveClass(/active/);
        await expect(input).toBeFocused();
        if (close === 'exit') {
            await input.fill('exit');
            await input.press('Enter');
        } else await input.press('Escape');
        await expect(page.locator(overlay)).not.toHaveClass(/active/);
        await expect(button, `focus after ${close}`).toBeFocused();
    }
});

test('Ctrl+K works even before the lazily-loaded bundle has arrived', async ({
    page,
    isMobile,
}) => {
    test.skip(isMobile, 'no hardware keyboard shortcut on phones');
    await page.goto('/');
    await page.keyboard.press('Control+k'); // immediately — terminal.js is still on its idle timer
    await expect(page.locator(overlay)).toHaveClass(/active/);
    await page.keyboard.press('Control+k');
    await expect(page.locator(overlay)).not.toHaveClass(/active/);
});

test('every [data-open-terminal] button works (the 404 page has two)', async ({ page }) => {
    await page.goto('/404.html');
    const buttons = page.locator('[data-open-terminal]');
    await expect(buttons).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
        const b = buttons.nth(i);
        if (!(await b.isVisible())) continue;
        await b.click();
        await expect(page.locator(overlay)).toHaveClass(/active/);
        await page.keyboard.press('Escape');
        await expect(page.locator(overlay)).not.toHaveClass(/active/);
    }
});

test('the window has a real close button, ≥ 44px, and the dots are decoration (R119)', async ({
    page,
}) => {
    await page.goto('/about/');
    await page.locator('.nav-terminal-btn').click();
    await expect(page.locator(overlay)).toHaveClass(/active/);
    await page.waitForTimeout(400);
    const close = page.getByRole('button', { name: 'Close terminal' });
    await expect(close).toHaveCount(1);
    const box = (await close.boundingBox())!;
    expect(Math.round(Math.min(box.width, box.height))).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(page.locator(overlay)).not.toHaveClass(/active/);
});

test('help: two columns that line up, and long text wraps inside its column, at 320px too', async ({
    page,
    isMobile,
}) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/about/');
    await page.locator('.nav-terminal-btn').click();
    const input = page.locator('#terminal-input');
    await input.fill('help');
    await input.press('Enter');
    await expect(page.locator('#terminal-body')).toContainText('Tip: use Tab');
    const cols = await page.locator('.term-row').evaluateAll((rows) =>
        rows.map((r) => {
            const [name, desc] = [...r.children].map((c) => c.getBoundingClientRect());
            return { x: Math.round(desc!.x), clear: desc!.x - name!.right >= 0 };
        }),
    );
    expect(cols.length).toBeGreaterThan(10);
    expect(new Set(cols.map((c) => c.x)).size).toBe(1);
    expect(cols.every((c) => c.clear)).toBe(true);
    const over = await page
        .locator('#terminal-body')
        .evaluate((b) => b.scrollWidth - b.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
});

test('matrix: no rain while motion is reduced', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about/');
    await page.locator('.nav-terminal-btn').click();
    await page.locator('#terminal-input').fill('matrix');
    await page.locator('#terminal-input').press('Enter');
    await expect(page.locator('#terminal-body')).toContainText('stays off while motion is reduced');
    await expect(page.locator('#matrix-easter-egg')).toHaveCount(0);
});

test('skills and experience commands are generated from the data files', async ({ page }) => {
    await page.goto('/contact/');
    await page.locator('.nav-terminal-btn').click();
    const input = page.locator('#terminal-input');
    await input.fill('experience');
    await input.press('Enter');
    // The whole job history streams line by line (~15s on its own); allow for a busy machine.
    test.setTimeout(60_000);
    await expect(page.locator('#terminal-body')).toContainText('Intern / Laser Technician', {
        timeout: 30_000,
    });
});

test('paint runs off the terminal window once it opens, never over its text', async ({ page }) => {
    await page.goto('/');
    await page.locator('.nav-terminal-btn').click();
    await expect(page.locator(overlay)).toHaveClass(/active/);
    const drips = page.locator('.term-drips');
    await expect(drips).toHaveAttribute('aria-hidden', 'true');
    // Every run pours out to full length…
    await expect
        .poll(
            () =>
                drips.evaluate((el) =>
                    [...el.querySelectorAll('.drip-run')].every(
                        (r) =>
                            getComputedStyle(r).visibility === 'visible' &&
                            Math.abs(new DOMMatrixReadOnly(getComputedStyle(r).transform).m42) <
                                0.5,
                    ),
                ),
            { timeout: 5000 },
        )
        .toBe(true);
    // …below the window frame, not over the terminal.
    const panel = (await page.locator('.terminal-panel').boundingBox())!;
    const strip = (await drips.boundingBox())!;
    expect(strip.y).toBeGreaterThanOrEqual(panel.y + panel.height - 1);
    await page.locator('#terminal-input').press('Escape');
    await expect
        .poll(() =>
            drips.evaluate((el) => getComputedStyle(el.querySelector('.drip-run')!).visibility),
        )
        .toBe('hidden');
});
