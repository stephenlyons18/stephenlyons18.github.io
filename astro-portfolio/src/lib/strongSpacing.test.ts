import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Astro drops the line break after an inline element, so `<strong>Web:</strong>` with its value on the
 * next line renders as "Web:value" (R110). Each label needs an explicit {' '}, or its value on the same line.
 */
const LABEL_THEN_BREAK = /:\s*<\/strong>[ \t]*\n/g;

describe('label spacing in pages', () => {
    const dir = new URL('../pages/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.astro')))
        it(`${file}: no label loses the space before its value`, () => {
            const src = readFileSync(new URL(file, dir), 'utf8');
            expect(src.match(LABEL_THEN_BREAK) ?? []).toEqual([]);
        });
});
