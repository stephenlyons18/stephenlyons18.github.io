/**
 * Small bitmap helpers for the piece renderers (a Mask is a w × h grid of 0/1). Moved out of piece.ts
 * in R106 so the lettering v2 looks (letters.ts) share them; the original looks are unchanged.
 */
export interface Mask {
    w: number;
    h: number;
    d: Uint8Array;
}
export const mask = (w: number, h: number): Mask => ({ w, h, d: new Uint8Array(w * h) });
export const at = (m: Mask, x: number, y: number) =>
    x >= 0 && y >= 0 && x < m.w && y < m.h ? m.d[y * m.w + x]! : 0;
export const set = (m: Mask, x: number, y: number, v = 1) => {
    if (x >= 0 && y >= 0 && x < m.w && y < m.h) m.d[y * m.w + x] = v;
};
export const N4 = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;
export const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Cells next to `m` (by the given neighbourhood) that aren't in it. */
export function ring(m: Mask, nb: readonly (readonly [number, number])[]): Mask {
    const r = mask(m.w, m.h);
    for (let y = 0; y < m.h; y++)
        for (let x = 0; x < m.w; x++)
            if (!at(m, x, y) && nb.some(([dx, dy]) => at(m, x + dx, y + dy))) set(r, x, y);
    return r;
}
export const union = (a: Mask, b: Mask): Mask => {
    const r = mask(a.w, a.h);
    for (let i = 0; i < r.d.length; i++) r.d[i] = a.d[i]! | b.d[i]!;
    return r;
};

/** Holes: empty cells not reachable from the border without crossing `m` (counters of A, O, 4…). */
export function holes(m: Mask): Mask {
    const seen = mask(m.w, m.h);
    const stack: [number, number][] = [];
    for (let x = 0; x < m.w; x++) stack.push([x, 0], [x, m.h - 1]);
    for (let y = 0; y < m.h; y++) stack.push([0, y], [m.w - 1, y]);
    while (stack.length) {
        const [x, y] = stack.pop()!;
        if (x < 0 || y < 0 || x >= m.w || y >= m.h || at(seen, x, y) || at(m, x, y)) continue;
        set(seen, x, y);
        for (const [dx, dy] of N4) stack.push([x + dx, y + dy]);
    }
    const r = mask(m.w, m.h);
    for (let i = 0; i < r.d.length; i++) r.d[i] = !m.d[i] && !seen.d[i] ? 1 : 0;
    return r;
}

/**
 * Remove convex corner units: a filled cell whose two orthogonal outward neighbours (e.g. up and
 * left) are both empty. `corners` picks which of the four corner kinds are cut.
 */
export function cutCorners(m: Mask, corners: ('tl' | 'tr' | 'bl' | 'br')[]): Mask {
    const r: Mask = { ...m, d: m.d.slice() };
    const dirs = { tl: [-1, -1], tr: [1, -1], bl: [-1, 1], br: [1, 1] } as const;
    for (let y = 0; y < m.h; y++)
        for (let x = 0; x < m.w; x++) {
            if (!at(m, x, y)) continue;
            for (const k of corners) {
                const [dx, dy] = dirs[k];
                if (!at(m, x + dx, y) && !at(m, x, y + dy) && !at(m, x + dx, y + dy))
                    set(r, x, y, 0);
            }
        }
    return r;
}
