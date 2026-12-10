import { expect, test, type Page } from '@playwright/test';

// R81: a visitor who blocks site data (cookies and storage off, some privacy modes) gets a browser
// where merely touching localStorage or sessionStorage throws a SecurityError. The site must work
// the same, only without remembering choices.
async function blockStorage(page: Page) {
    await page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage'])
            Object.defineProperty(window, name, {
                get() {
                    throw new DOMException('The operation is insecure.', 'SecurityError');
                },
            });
    });
}

test('with storage blocked: no errors, and nav, menus, terminal and paint all work', async ({
    page,
    isMobile,
}) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    await blockStorage(page);
    await page.goto('/');

    // Navigation: the current page is marked, and the phone menu opens.
    await expect(page.locator('.nav-links a.active')).toHaveCount(1);
    if (isMobile) {
        await page.locator('.nav-toggle').click();
        await expect(page.locator('.nav-links')).toHaveClass(/open/);
        await page.locator('.nav-toggle').click();
    }
    // The accessibility menu still switches a mode (for this page).
    await page.locator('.accessibility-btn').click();
    await page.locator('input[data-accessibility="contrast"]').check();
    await expect(page.locator('html')).toHaveAttribute('data-accessibility-contrast', '');
    await page.keyboard.press('Escape');

    // The terminal runs a command, theme included (it can't be saved, but it applies).
    await page.locator('.nav-terminal-btn').click();
    await expect(page.locator('.terminal-overlay')).toHaveClass(/active/);
    const input = page.locator('.terminal-overlay input');
    await input.fill('theme sunset');
    await input.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'sunset');
    await input.fill('exit');
    await input.press('Enter');
    await expect(page.locator('.terminal-overlay')).not.toHaveClass(/active/);

    // Paint loads and switches on.
    await page.locator('.paint-fab--can').click();
    await expect(page.locator('.paint-fab--can')).toHaveAttribute('aria-pressed', 'true');

    expect(problems).toEqual([]);
});
