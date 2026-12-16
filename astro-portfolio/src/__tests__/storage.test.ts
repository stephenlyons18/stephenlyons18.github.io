import { afterEach, describe, expect, test } from 'vitest';
import { clearStore, readStore, writeStore } from '../scripts/storage';

/** A minimal Storage backed by a Map; `full` makes setItem throw like a full quota. */
function memory(full = false): Storage {
    const m = new Map<string, string>();
    const s = {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => {
            if (full) throw new DOMException('quota', 'QuotaExceededError');
            m.set(k, v);
        },
        removeItem: (k: string) => void m.delete(k),
        clear: () => m.clear(),
        key: (i: number) => [...m.keys()][i] ?? null,
        get length() {
            return m.size;
        },
    };
    // Object.keys(storage) lists the stored keys, as in a browser.
    return new Proxy(s, {
        ownKeys: () => [...m.keys()],
        getOwnPropertyDescriptor: (_t, k) =>
            m.has(String(k))
                ? { enumerable: true, configurable: true, value: m.get(String(k)) }
                : undefined,
    }) as unknown as Storage;
}

const g = globalThis as { window?: unknown };
afterEach(() => delete g.window);

describe('storage that never throws (R81)', () => {
    test('reads and writes when storage works', () => {
        g.window = { localStorage: memory(), sessionStorage: memory() };
        expect(readStore('local', 'k')).toBeNull();
        expect(writeStore('local', 'k', 'v')).toBe(true);
        expect(readStore('local', 'k')).toBe('v');
        expect(readStore('session', 'k')).toBeNull();
        expect(writeStore('local', 'k', null)).toBe(true);
        expect(readStore('local', 'k')).toBeNull();
    });

    test('blocked storage (the getter throws SecurityError): null and false, never a throw', () => {
        const blocked = () => {
            throw new DOMException('The operation is insecure.', 'SecurityError');
        };
        g.window = Object.defineProperties(
            {},
            {
                localStorage: { get: blocked },
                sessionStorage: { get: blocked },
            },
        );
        expect(readStore('local', 'k')).toBeNull();
        expect(writeStore('session', 'k', '1')).toBe(false);
        expect(() => clearStore('session', 'k')).not.toThrow();
    });

    test('a full quota reports false', () => {
        g.window = { localStorage: memory(true) };
        expect(writeStore('local', 'k', 'v')).toBe(false);
    });

    test('clearStore removes only keys with the prefix', () => {
        const s = memory();
        g.window = { sessionStorage: s };
        s.setItem('sl-paint-art:/a', '1');
        s.setItem('sl-paint-art:/b', '1');
        s.setItem('sl-booted', '1');
        clearStore('session', 'sl-paint-art:');
        expect(Object.keys(s)).toEqual(['sl-booted']);
    });
});
