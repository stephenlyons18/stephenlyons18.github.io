import { describe, expect, test } from 'vitest';
import { prePaintScript } from '../lib/prePaint';
import { DEFAULT_THEME, THEMES } from '../data/themes';

/** Run the script against a fake <html>, storage and media query; return <html>'s attributes. */
function run(saved: Record<string, string>, opts: { osReduce?: boolean; blocked?: boolean } = {}) {
    const attrs: Record<string, string> = {};
    const store = new Map(Object.entries(saved));
    const localStorage = {
        getItem: (k: string) => {
            if (opts.blocked) throw new DOMException('insecure', 'SecurityError');
            return store.get(k) ?? null;
        },
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
    };
    const document = {
        documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
    };
    const matchMedia = () => ({ matches: !!opts.osReduce });
    new Function('document', 'localStorage', 'matchMedia', prePaintScript())(
        document,
        localStorage,
        matchMedia,
    );
    return { attrs, store };
}

describe('pre-paint script (src/lib/prePaint.ts)', () => {
    test('restores every non-default theme, and leaves the default as no attribute', () => {
        for (const t of THEMES) {
            const { attrs } = run({ 'sl-theme': t.id });
            expect(attrs['data-theme'], t.id).toBe(t.id === DEFAULT_THEME ? undefined : t.id);
        }
    });

    test('ignores unknown or hostile saved values', () => {
        expect(run({ 'sl-theme': 'x" onload="alert(1)' }).attrs).toEqual({});
        expect(run({ 'sl-title-style': 'bubble' }).attrs).toEqual({});
        const { attrs } = run({
            'sl-accessibility': '{"contrast":true,"x onclick":true,"__proto__":true}',
        });
        expect(attrs).toEqual({ 'data-accessibility-contrast': '' });
    });

    test('heading style, accessibility switches and reduced motion', () => {
        for (const style of ['wild', 'plain'])
            expect(run({ 'sl-title-style': style }).attrs).toEqual({ 'data-title-style': style });
        expect(run({ 'sl-accessibility': '{"motion":true,"large":true}' }).attrs).toEqual({
            'data-accessibility-motion': '',
            'data-accessibility-large': '',
            'data-reduce-motion': '',
        });
        expect(run({}, { osReduce: true }).attrs).toEqual({ 'data-reduce-motion': '' });
    });

    test('moves settings from the old key once', () => {
        const { attrs, store } = run({ 'sl-a11y': '{"wall":true}' });
        expect(attrs).toEqual({ 'data-accessibility-wall': '' });
        expect(store.get('sl-accessibility')).toBe('{"wall":true}');
        expect(store.has('sl-a11y')).toBe(false);
    });

    test('turns the old "plain" switch into the Plain heading style, once (R114)', () => {
        for (const key of ['sl-a11y', 'sl-accessibility']) {
            const { attrs, store } = run({
                [key]: '{"plain":true,"large":true}',
                'sl-title-style': 'wild',
            });
            expect(attrs, key).toEqual({
                'data-title-style': 'plain',
                'data-accessibility-large': '',
            });
            expect(store.get('sl-accessibility'), key).toBe('{"large":true}');
            expect(store.get('sl-title-style'), key).toBe('plain');
        }
    });

    test('blocked storage or bad JSON leaves the defaults without throwing', () => {
        expect(run({ 'sl-theme': 'sunset' }, { blocked: true }).attrs).toEqual({});
        expect(run({ 'sl-accessibility': '{not json' }).attrs).toEqual({});
    });
});
