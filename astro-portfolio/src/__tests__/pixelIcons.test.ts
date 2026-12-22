import { describe, expect, test } from 'vitest';
import { PIXEL_ICONS, bitmapPath } from '../lib/pixelIcons';

describe('pixel icons (src/lib/pixelIcons.ts)', () => {
    test('every icon is a full rectangle of # and . only', () => {
        for (const [name, rows] of Object.entries(PIXEL_ICONS)) {
            expect(new Set(rows.map((r) => r.length)).size, name).toBe(1);
            expect(rows.join(''), name).toMatch(/^[#.]+$/);
            expect(rows.join(''), name).toContain('#');
        }
    });

    test('the path covers exactly the drawn pixels', () => {
        for (const [name, rows] of Object.entries(PIXEL_ICONS)) {
            const runs = [...bitmapPath(rows).matchAll(/M\d+ \d+h(\d+)/g)];
            const area = runs.reduce((sum, m) => sum + Number(m[1]), 0);
            expect(area, name).toBe([...rows.join('')].filter((c) => c === '#').length);
        }
    });
});
