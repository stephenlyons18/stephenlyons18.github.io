/**
 * localStorage and sessionStorage that never throw (R81).
 *
 * When a visitor blocks site data, or a privacy mode refuses storage, merely *reading*
 * `window.localStorage` throws a SecurityError, and so can getItem/setItem (and setItem when the
 * quota is full). Every saved preference here is a nicety: the page must work the same without it,
 * just without remembering. So reads come back null, and writes report whether they stuck.
 */
export type StorageArea = 'local' | 'session';

function area(which: StorageArea): Storage | null {
    try {
        return which === 'local' ? window.localStorage : window.sessionStorage;
    } catch {
        return null;
    }
}

/** The stored value, or null if there is none or storage is unavailable. */
export function readStore(which: StorageArea, key: string): string | null {
    try {
        return area(which)?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

/** Store `value` under `key` (null removes it). False if storage is unavailable or full. */
export function writeStore(which: StorageArea, key: string, value: string | null): boolean {
    const s = area(which);
    if (!s) return false;
    try {
        if (value === null) s.removeItem(key);
        else s.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

/** Remove every key that starts with `prefix`. */
export function clearStore(which: StorageArea, prefix: string): void {
    const s = area(which);
    if (!s) return;
    try {
        for (const k of Object.keys(s)) if (k.startsWith(prefix)) s.removeItem(k);
    } catch {
        /* unavailable: nothing to clear */
    }
}
