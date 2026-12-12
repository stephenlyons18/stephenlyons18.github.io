import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    CAPS,
    DRIPS,
    FLOWS,
    PAINT_DEFAULTS,
    PAINT_TOKENS,
    SIZE,
    capRadius,
    farOf,
    readSettings,
    widthLabel,
} from '../data/paint';
import {
    BL,
    BR,
    CAP_PROFILES,
    TL,
    TR,
    LEVEL_MASK,
    FLOW_REF_R,
    capDist,
    capExtent,
    capFlow,
    capIconCells,
    cellsToSvg,
    dotCount,
    cssToHex,
    hexToPixel,
    levelOf,
    normalizeHex,
    stamp,
    dialRing,
    nibPath,
    normalAngle,
} from '../lib/paint/spray';
import { CELL_BYTES, CHUNK_ROWS, FADE, HOLD, Surface, fadeAt } from '../lib/paint/surface';
import {
    Drips,
    FAT_VOL,
    PIN,
    THIN_VOL,
    beadShape,
    roughness,
    stemShape,
    terminal,
} from '../lib/paint/drips';
import { rng } from '../lib/ansi/grid';
import { History, MAX_CELLS, MAX_STEPS, Step } from '../lib/paint/undo';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');

describe('paint data', () => {
    test('ids are unique and the defaults are valid options', () => {
        for (const list of [CAPS.map((c) => c.id), DRIPS.map((d) => d.id)])
            expect(new Set(list).size).toBe(list.length);
        expect(CAPS.map((c) => c.id)).toContain(PAINT_DEFAULTS.cap);
        expect(DRIPS.map((d) => d.id)).toContain(PAINT_DEFAULTS.drips);
        expect(PAINT_TOKENS[0]!.token).toBe(PAINT_DEFAULTS.color);
        expect(PAINT_DEFAULTS.size).toBeGreaterThanOrEqual(SIZE.min);
        expect(PAINT_DEFAULTS.size).toBeLessThanOrEqual(SIZE.max);
        // Small by default, fading by default (user direction).
        expect(PAINT_DEFAULTS.size).toBeLessThanOrEqual(4);
        expect(PAINT_DEFAULTS.keep).toBe(false);
    });

    test('every cap has a profile, every colour token exists in global.css', () => {
        for (const c of CAPS) expect(CAP_PROFILES[c.id]).toBeDefined();
        for (const t of PAINT_TOKENS) expect(css).toContain(`${t.token}:`);
    });

    test('drip thresholds get runnier down the list', () => {
        const t = DRIPS.map((d) => d.threshold);
        expect(t[0]).toBe(Infinity);
        for (let i = 1; i < t.length; i++) expect(t[i]!).toBeLessThan(t[i - 1]!);
    });

    test('readSettings falls back per field and clamps', () => {
        expect(readSettings(null)).toEqual(PAINT_DEFAULTS);
        expect(readSettings('not json')).toEqual(PAINT_DEFAULTS);
        const s = readSettings(
            JSON.stringify({ color: '#FF00aa', cap: 'nope', size: 99, drips: 'lots', keep: 1 }),
        );
        expect(s).toEqual({ ...PAINT_DEFAULTS, color: '#FF00aa', size: SIZE.max, drips: 'lots' });
        expect(readSettings(JSON.stringify({ color: 'red', size: -3 })).size).toBe(SIZE.min);
        expect(readSettings(JSON.stringify({ color: 'red' })).color).toBe(PAINT_DEFAULTS.color);
        expect(readSettings(JSON.stringify({ color: '--accent' })).color).toBe('--accent');
    });
});

describe('caps and widths (R76)', () => {
    test('the well-known caps are all there, with real width ranges', () => {
        expect(CAPS.map((c) => c.label)).toEqual([
            'Needle',
            'Skinny',
            'Soft',
            'Fat',
            'Jumbo',
            'Chisel',
            'Splatter',
            'Block',
        ]);
        for (const c of CAPS) expect(c.cm[0]).toBeLessThan(c.cm[1]);
        const cm = Object.fromEntries(CAPS.map((c) => [c.id, c.cm]));
        // Thin to fat, as the cap charts have them.
        expect(cm.needle![1]).toBeLessThanOrEqual(cm.skinny![1]);
        expect(cm.skinny![1]).toBeLessThan(cm.fat![1]);
        expect(cm.fat![1]).toBeLessThan(cm.jumbo![1]);
        expect(cm.jumbo![1]).toBe(
            Math.max(...CAPS.filter((c) => c.id !== 'block').map((c) => c.cm[1])),
        );
    });

    test('width steps run through each cap’s range, end to end, always growing', () => {
        for (const c of CAPS) {
            expect(capRadius(c.id, SIZE.min)).toBeCloseTo(c.cm[0]);
            expect(capRadius(c.id, SIZE.max)).toBeCloseTo(c.cm[1]);
            for (let s = SIZE.min + 1; s <= SIZE.max; s++)
                expect(capRadius(c.id, s)).toBeGreaterThanOrEqual(capRadius(c.id, s - 1));
        }
        expect(Number.isInteger(capRadius('block', 4))).toBe(true);
        expect(widthLabel('needle', 1)).toBe('0.4 cm line');
        expect(widthLabel('jumbo', SIZE.max)).toBe('24 cm line');
        expect(widthLabel('block', 1)).toBe('1 × 1 cells');
        expect([farOf(SIZE.min), farOf(SIZE.max)]).toEqual([0, 1]);
    });

    test('thin caps lay more paint per cell, wide (far) ones less; wet load less so', () => {
        const needle = capFlow(capRadius('needle', 1));
        const soft = capFlow(FLOW_REF_R);
        const jumbo = capFlow(capRadius('jumbo', SIZE.max));
        expect(soft).toEqual({ cover: 1, wet: 1 });
        expect(needle.cover).toBeGreaterThan(soft.cover);
        expect(needle.wet).toBeLessThan(needle.cover);
        expect(jumbo.cover).toBeLessThan(soft.cover);
        expect(jumbo.cover).toBeGreaterThan(0);
        for (const c of CAPS)
            expect(capFlow(capRadius(c.id, 1)).cover).toBeGreaterThanOrEqual(
                capFlow(capRadius(c.id, SIZE.max)).cover,
            );
    });

    test('old saved settings carry over: caps keep their ids, sizes clamp to the new steps', () => {
        expect(readSettings(JSON.stringify({ cap: 'fat', size: 24 }))).toMatchObject({
            cap: 'fat',
            size: SIZE.max,
        });
        expect(readSettings(JSON.stringify({ cap: 'skinny' })).cap).toBe('skinny');
    });

    test('the chisel cap is a flat slot: thin along /, thick along \\', () => {
        const cap = CAP_PROFILES.chisel;
        // Along the nib (/) the spray reaches its full radius; across it, under a quarter.
        expect(capDist(cap, 4, -4, 6)).toBeLessThan(1);
        expect(capDist(cap, 1.5, 1.5, 6)).toBeGreaterThan(1);
        const span = (dir: 1 | -1) => {
            let n = 0;
            stamp(cap, 6, rng(2), (dx, dy) => dx === dir * dy && n++);
            return n;
        };
        expect(span(-1)).toBeGreaterThan(3 * span(1));
    });

    test('the needle stays on its line; the jumbo mists far past its core', () => {
        const reach = (id: keyof typeof CAP_PROFILES, size: number) => {
            let max = 0;
            stamp(
                CAP_PROFILES[id],
                size,
                rng(5),
                (dx, dy) => (max = Math.max(max, Math.hypot(dx, dy))),
            );
            return max / size;
        };
        expect(reach('needle', 1)).toBeLessThanOrEqual(1);
        expect(reach('jumbo', 10)).toBeGreaterThan(1.3);
        // Held far, a round cap mists past its reach; the block pen never does.
        let far = 0;
        stamp(
            CAP_PROFILES.soft,
            4,
            rng(1),
            (dx, dy) => (far = Math.max(far, Math.hypot(dx, dy))),
            1,
        );
        expect(far / 4).toBeGreaterThan(CAP_PROFILES.soft.reach);
        let block = 0;
        stamp(CAP_PROFILES.block, 3, rng(1), () => block++, 1);
        expect(block).toBe(25);
    });
});

describe('spray', () => {
    test('shade levels are the wall dither: 0–4 dots', () => {
        expect(LEVEL_MASK.map((m) => m.toString(2).replace(/0/g, '').length)).toEqual([
            0, 1, 2, 3, 4,
        ]);
        expect([0, 0.2, 0.5, 0.7, 1, 3].map(levelOf)).toEqual([0, 1, 2, 3, 4, 4]);
    });

    test('stamps go bottom row first and stay inside their reach', () => {
        for (const c of CAPS) {
            const cap = CAP_PROFILES[c.id];
            const R = capExtent(cap, 5);
            let last = Infinity;
            stamp(cap, 5, rng(1), (dx, dy) => {
                expect(dy).toBeLessThanOrEqual(last);
                last = dy;
                expect(Math.abs(dx)).toBeLessThanOrEqual(R);
                expect(Math.abs(dy)).toBeLessThanOrEqual(R);
            });
        }
    });

    test('the soft cap is densest in the middle; the block pen is solid and square', () => {
        const cov = new Map<string, number>();
        const r = rng(7);
        for (let i = 0; i < 200; i++)
            stamp(CAP_PROFILES.soft, 6, r, (dx, dy, w) =>
                cov.set(`${dx},${dy}`, (cov.get(`${dx},${dy}`) ?? 0) + w),
            );
        expect(cov.get('0,0')!).toBeGreaterThan(cov.get('6,0') ?? 0);
        expect(cov.get('0,0')!).toBeGreaterThan(3 * (cov.get('0,6') ?? 0));
        const block: string[] = [];
        stamp(
            CAP_PROFILES.block,
            2,
            r,
            (dx, dy, w) => (expect(w).toBe(1), block.push(`${dx},${dy}`)),
        );
        expect(block).toHaveLength(9);
        let one = 0;
        stamp(CAP_PROFILES.block, 1, r, () => one++);
        expect(one).toBe(1);
    });

    test('colours: hex parsing, computed CSS, pixels', () => {
        expect(normalizeHex('#ABC')).toBe('#aabbcc');
        expect(normalizeHex('3cc4ff')).toBe('#3cc4ff');
        expect(normalizeHex('#12345')).toBeNull();
        expect(normalizeHex('red')).toBeNull();
        expect(cssToHex('rgb(60, 196, 255)')).toBe('#3cc4ff');
        expect(cssToHex(' #FF3D9A')).toBe('#ff3d9a');
        expect(cssToHex('color(srgb 1 0 0)')).toBeNull();
        // Little-endian RGBA: R in the low byte, opaque.
        expect(hexToPixel('#112233')).toBe(0xff332211);
    });

    test('cap icons are drawn at build time, deterministic, inside their grid', () => {
        for (const c of CAPS) {
            const a = capIconCells(c.id);
            expect(a.length).toBeGreaterThan(0);
            expect(capIconCells(c.id)).toEqual(a);
            for (const [x, y, l] of a) {
                expect(x).toBeGreaterThanOrEqual(0);
                expect(y).toBeLessThan(11);
                expect(l).toBeGreaterThan(0);
            }
            expect(cellsToSvg(a, 11)).toMatch(/^<svg[^>]*aria-hidden="true"/);
        }
    });
});

const draws = (s: Surface, now: number) => {
    const out: [number, number, number][] = [];
    s.update(now, (c, x, y, m) => out.push([x, c.index * CHUNK_ROWS + y, m]));
    return out;
};

describe('surface', () => {
    test('paint builds up from ░ to █, and only changed cells are redrawn', () => {
        const s = new Surface(10, 10);
        const red = s.colorIndex('#ff0000');
        s.deposit(2, 3, 0.3, 0, red, 0);
        expect(draws(s, 0)).toEqual([[2, 3, LEVEL_MASK[1]]]);
        expect(draws(s, 0.01)).toEqual([]);
        s.deposit(2, 3, 1, 0, red, 0.02);
        expect(draws(s, 0.02)).toEqual([[2, 3, 15]]);
    });

    test('unkept paint holds, then steps down the ramp and is gone (chunk dropped)', () => {
        const s = new Surface(4, 200);
        s.deposit(1, 150, 1, 0, s.colorIndex('#00ff00'), 0);
        draws(s, 0);
        expect(draws(s, HOLD * 0.9)).toEqual([]);
        const seen = new Set<number>();
        for (let t = HOLD; t <= HOLD + FADE + 0.1; t += 0.05)
            for (const d of draws(s, t)) seen.add(d[2]);
        expect([...seen]).toEqual([LEVEL_MASK[3], LEVEL_MASK[2], LEVEL_MASK[1], 0]);
        expect(s.chunks.size).toBe(0);
        expect(fadeAt(0)).toBe(1);
        expect(fadeAt(HOLD + FADE)).toBeCloseTo(0);
    });

    test('kept paint stays; switching keeps what shows', () => {
        const s = new Surface(4, 4);
        s.fading = false;
        s.deposit(0, 0, 1, 0, s.colorIndex('#000001'), 0);
        draws(s, 0);
        expect(draws(s, 100)).toEqual([]);
        s.setFading(true, 100);
        expect(draws(s, 100 + HOLD + FADE + 1).at(-1)).toEqual([0, 0, 0]);
    });

    test('wet paint dries on its own between passes', () => {
        const s = new Surface(2, 2);
        const c = s.colorIndex('#123456');
        expect(s.deposit(0, 0, 1, 1, c, 0)).toBeCloseTo(1);
        expect(s.deposit(0, 0, 1, 1, c, 0.01)).toBeGreaterThan(1.9);
        expect(s.deposit(0, 0, 0, 0, c, 10)).toBeLessThan(0.01);
    });

    test('out of bounds paint is ignored', () => {
        const s = new Surface(3, 3);
        s.deposit(-1, 0, 1, 0, 1, 0);
        s.deposit(3, 0, 1, 0, 1, 0);
        s.deposit(0, 3, 1, 0, 1, 0);
        expect(s.chunks.size).toBe(0);
    });

    test('kept paint survives a save and load', () => {
        const a = new Surface(20, 140);
        a.fading = false;
        a.deposit(5, 130, 1, 0, a.colorIndex('#abcdef'), 0);
        a.deposit(6, 2, 0.5, 0, a.colorIndex('#010203'), 0);
        a.bead(5, 131, 3, true, 1, 0);
        const { palette, data } = a.serialize(0);
        const b = new Surface(20, 140);
        b.fading = false;
        b.load(palette, data, 0);
        expect(draws(b, 0).sort()).toEqual(draws(a, 0).sort());
        // On a screen with half-size cells, a cell covers 2 × 2.
        const c = new Surface(40, 280);
        c.fading = false;
        c.load(palette, data, 0, 2);
        expect(draws(c, 0).filter((d) => d[2])).toHaveLength(8);
    });
});

/** Every reported cell with both layers: [x, y, top mask, top colour, under mask, under colour]. */
const layers = (s: Surface, now: number) => {
    const out = new Map<string, number[]>();
    s.update(now, (c, x, y, m, col, u, ucol) =>
        out.set(`${x},${c.index * CHUNK_ROWS + y}`, [m, m ? col : 0, u, u ? ucol : 0]),
    );
    return out;
};

describe('layers (R75): paint over paint always shows on top', () => {
    const kept = () => {
        const s = new Surface(8, 8);
        s.fading = false;
        return { s, red: s.colorIndex('#ff0000'), blue: s.colorIndex('#0000ff') };
    };

    test('a light coat of a new colour over thick kept paint shows at once, the old through the gaps', () => {
        const { s, red, blue } = kept();
        s.deposit(2, 2, 1.5, 0, red, 0); // as thick as paint gets
        layers(s, 0);
        s.deposit(2, 2, 0.2, 0, blue, 1); // one frame of a light pass
        expect(layers(s, 1).get('2,2')).toEqual([LEVEL_MASK[1], blue, 15 & ~LEVEL_MASK[1], red]);
    });

    test('the new colour builds to solid and then hides the old for good', () => {
        const { s, red, blue } = kept();
        s.deposit(2, 2, 1.5, 0, red, 0);
        for (let t = 1; t <= 6; t++) s.deposit(2, 2, 0.2, 0, blue, t);
        expect(layers(s, 6).get('2,2')).toEqual([15, blue, 0, 0]);
        // More of the old colour over it is a new top coat again: blue is now underneath.
        s.deposit(2, 2, 0.2, 0, red, 7);
        expect(layers(s, 7).get('2,2')).toEqual([LEVEL_MASK[1], red, 15 & ~LEVEL_MASK[1], blue]);
    });

    test('two half coats light all four dots, two colours side by side', () => {
        const { s, red, blue } = kept();
        s.deposit(1, 1, 0.5, 0, red, 0);
        s.deposit(1, 1, 0.5, 0, blue, 1);
        const [m, , u] = layers(s, 1).get('1,1')!;
        expect(m! | u!).toBe(15);
        expect(m! & u!).toBe(0);
    });

    test('a third colour keeps whichever of the two shows more underneath', () => {
        const { s, red, blue } = kept();
        const green = s.colorIndex('#00ff00');
        s.deposit(0, 0, 1, 0, red, 0);
        s.deposit(0, 0, 0.2, 0, blue, 1); // a speckle of blue over solid red
        s.deposit(0, 0, 0.2, 0, green, 2);
        expect(layers(s, 2).get('0,0')![3]).toBe(red);
    });

    test('drip stems and beads go over other paint in the drip colour', () => {
        const { s, red, blue } = kept();
        s.deposit(3, 3, 1.5, 0, red, 0);
        s.deposit(4, 4, 1.5, 0, red, 0);
        s.stem(3, 3, blue, 1);
        s.bead(4, 4, BL, true, blue, 1);
        const out = layers(s, 1);
        expect(out.get('3,3')).toEqual([15, blue, 0, 0]);
        const [m, col, u, ucol] = out.get('4,4')!;
        expect([m, col, ucol]).toEqual([BL, blue, red]);
        expect(u! & BL).toBe(0);
    });

    test('unkept layers fade out together', () => {
        const s = new Surface(4, 4);
        s.deposit(0, 0, 1, 0, s.colorIndex('#ff0000'), 0);
        s.deposit(0, 0, 0.2, 0, s.colorIndex('#0000ff'), 0.5);
        layers(s, 0.5);
        expect(layers(s, 0.5 + HOLD + FADE + 0.1).get('0,0')).toEqual([0, 0, 0, 0]);
        expect(s.chunks.size).toBe(0);
    });

    test('both layers survive a save and load', () => {
        const { s, red, blue } = kept();
        s.deposit(2, 2, 1.5, 0, red, 0);
        s.deposit(2, 2, 0.45, 0, blue, 1);
        s.deposit(5, 5, 0.3, 0, blue, 1);
        const { palette, data } = s.serialize(1);
        expect(data.length).toBe(2 * CELL_BYTES);
        const b = new Surface(8, 8);
        b.fading = false;
        b.load(palette, data, 0);
        const keyed = (m: Map<string, number[]>, sf: Surface) =>
            [...m].map(([k, [mm, c, u, uc]]) => [k, mm, sf.palette[c!], u, sf.palette[uc!]]);
        expect(keyed(layers(b, 0), b).sort()).toEqual(keyed(layers(s, 1), s).sort());
    });
});

/** Hold the can still over one cell for `secs`, as paint.ts does each frame. */
function hold(
    secs: number,
    threshold = 2.4,
    size = 3,
    viscosity = { speed: 1, stem: 1 },
    keep = false,
) {
    const s = new Surface(40, 400);
    s.fading = !keep;
    const drips = new Drips(s);
    drips.viscosity = viscosity;
    const col = s.colorIndex('#ff00ff');
    const r = rng(3);
    const cap = CAP_PROFILES.soft;
    let t = 0;
    const dt = 1 / 60;
    for (; t < secs; t += dt) {
        stamp(cap, size, r, (dx, dy, w) => {
            const x = 20 + dx;
            const y = 20 + dy;
            const wet = s.deposit(x, y, cap.flow * dt * w, cap.flow * dt * w, col, t);
            if (wet > threshold) {
                s.setWet(x, y, threshold);
                drips.overflow(x, y, wet - threshold, col);
            }
        });
        drips.step(dt, t);
    }
    // Let every run finish.
    let longest = 0;
    const speeds: number[][] = drips.list.map(() => []);
    for (let i = 0; i < 60 * 30 && drips.step(dt, (t += dt)); i++)
        drips.list.forEach((d, k) => {
            speeds[k]?.push(d.v);
            longest = Math.max(longest, d.row - 20);
        });
    let lowest = 20;
    for (const c of s.chunks.values()) lowest = Math.max(lowest, c.index * CHUNK_ROWS + c.py1);
    return { runs: drips, lowest, speeds };
}

describe('redraw (R102): what a cell shows changes, it is drawn again', () => {
    const kept = () => {
        const s = new Surface(8, 8);
        s.fading = false;
        return { s, red: s.colorIndex('#ff0000'), blue: s.colorIndex('#0000ff') };
    };

    test('solid over solid in another colour, in one frame, is redrawn', () => {
        const { s, red, blue } = kept();
        s.deposit(2, 2, 1.5, 0, red, 0);
        expect(layers(s, 0).get('2,2')).toEqual([15, red, 0, 0]);
        s.deposit(2, 2, 1.5, 0, blue, 0);
        expect(layers(s, 0).get('2,2')).toEqual([15, blue, 0, 0]);
    });

    test('a drip stem over solid paint of another colour is redrawn', () => {
        const { s, red, blue } = kept();
        s.deposit(2, 2, 1.5, 0, red, 0);
        layers(s, 0);
        s.stem(2, 2, blue, 0);
        expect(layers(s, 0).get('2,2')).toEqual([15, blue, 0, 0]);
        s.deposit(2, 2, 1.5, 0, red, 0);
        expect(layers(s, 0).get('2,2')).toEqual([15, red, 0, 0]);
    });

    test('undo back to solid paint of another colour is redrawn', () => {
        const { s, red, blue } = kept();
        const h = new History();
        s.deposit(2, 2, 1.5, 0, red, 0);
        layers(s, 0);
        s.step = h.begin();
        s.deposit(2, 2, 1.5, 0, blue, 0);
        h.end(s.step);
        s.step = null;
        expect(layers(s, 0).get('2,2')).toEqual([15, blue, 0, 0]);
        s.swap(h.undo()!);
        expect(layers(s, 0).get('2,2')).toEqual([15, red, 0, 0]);
        s.swap(h.redo()!);
        expect(layers(s, 0).get('2,2')).toEqual([15, blue, 0, 0]);
    });

    test('overflow never feeds a run of another colour', () => {
        const { s, red, blue } = kept();
        const d = new Drips(s);
        d.overflow(3, 1, 3, red);
        d.overflow(3, 1, 3, blue);
        expect(d.list.map((r) => r.color)).toEqual([red, blue]);
        d.overflow(4, 1, 1, blue);
        expect(d.list).toHaveLength(2);
        expect(d.list[1]!.vol).toBe(4);
    });

    test('no bead on water: spray could never cover it', () => {
        const { s, red } = kept();
        s.texture = { cols: 8, rows: 8, tooth: new Uint8Array(64).fill(255), absorb: 0, speed: 1 };
        s.texture.tooth[5 * 8 + 3] = 0;
        s.bead(3, 5, 15, true, red, 0);
        s.bead(3, 4, 15, true, red, 0);
        const l = layers(s, 0);
        expect(l.has('3,5')).toBe(false);
        expect(l.get('3,4')).toEqual([15, red, 0, 0]);
    });
});

describe('drips', () => {
    test('a quick pass never drips; holding still does', () => {
        // A quick pass paints no lower than the spray itself reaches.
        const reach = 20 + capExtent(CAP_PROFILES.soft, 3);
        expect(hold(0.15).lowest).toBeLessThanOrEqual(reach);
        expect(hold(1.5).lowest).toBeGreaterThan(reach + 2);
    });

    test('a longer hold runs further, and lots runs further than some', () => {
        const short = hold(1).lowest;
        const long = hold(2.5).lowest;
        expect(long).toBeGreaterThan(short);
        expect(hold(1, 1.3).lowest).toBeGreaterThan(short);
    });

    test('speed eases: it never jumps, and it only stops after slowing to a creep', () => {
        const { speeds } = hold(2);
        for (const run of speeds)
            for (let i = 1; i < run.length; i++) {
                const [a, b] = [run[i - 1]!, run[i]!];
                if (b === 0) expect(a).toBeLessThan(0.3);
                expect(Math.abs(b - a)).toBeLessThan(6);
            }
    });

    test('terminal speed grows with paint and is zero for a pinned bead', () => {
        expect(terminal(PIN)).toBe(0);
        expect(terminal(1)).toBeGreaterThan(0);
        expect(terminal(4)).toBeGreaterThan(terminal(2));
    });

    test('wall roughness slows, never stops, and is continuous', () => {
        for (let y = 0; y < 50; y += 0.1) {
            const r = roughness(42, y);
            expect(r).toBeGreaterThanOrEqual(0.55);
            expect(r).toBeLessThanOrEqual(1.1);
            expect(Math.abs(roughness(42, y + 0.01) - r)).toBeLessThan(0.02);
        }
    });

    test('beads grow with the paint left: none, rounded end, small, teardrop', () => {
        expect(beadShape(0.2, false)).toEqual([]);
        expect(beadShape(0.2, true)).toHaveLength(1);
        expect(beadShape(PIN, true)).toHaveLength(5);
        expect(beadShape(3, true)).toHaveLength(7);
    });
});

describe('drips v2 (R77)', () => {
    test('stems taper with the paint a run carries: fat, one cell, a one-dot thread', () => {
        const fat = stemShape(FAT_VOL, 1);
        const full = stemShape(THIN_VOL, 1);
        const thread = stemShape(THIN_VOL - 0.1, -1);
        expect(fat.cells).toEqual([
            [0, 15],
            [1, TL | BL],
        ]);
        expect(full.cells).toEqual([[0, 15]]);
        expect(thread.cells).toHaveLength(1);
        expect(dotCount(thread.cells[0]![1])).toBe(2);
        // A thinner stem costs less per row, so tails run on.
        expect(thread.cost).toBeLessThan(full.cost);
        expect(full.cost).toBeLessThan(fat.cost);
    });

    test('a long hold leaves a run that is solid near the top and a thread at its tail', () => {
        const { runs, lowest } = hold(2.5, 2.4, 3, undefined, true);
        const s = runs.surface;
        const masks = new Map<string, number>();
        s.update(9, (c, x, y, m) => masks.set(`${x},${c.index * CHUNK_ROWS + y}`, m));
        let thread = 0;
        let solid = 0;
        for (const [k, m] of masks) {
            const y = Number(k.split(',')[1]);
            if (y < 30) continue; // below the blob: stem only
            if (m === 15) solid++;
            else if (dotCount(m) === 2 && (m === (TL | BL) || m === (TR | BR))) thread++;
        }
        expect(lowest).toBeGreaterThan(30);
        expect(solid).toBeGreaterThan(0);
        expect(thread).toBeGreaterThan(0);
    });

    test('a run through wet paint takes some along and runs further than on dry wall', () => {
        const run = (wetBelow: boolean) => {
            const s = new Surface(5, 200);
            const d = new Drips(s);
            const col = s.colorIndex('#ff00ff');
            if (wetBelow) for (let y = 10; y < 40; y++) s.deposit(2, y, 0.2, 1.2, col, 0);
            d.overflow(2, 5, 3, col);
            // Paint time barely moves, so the wet paint below can't dry before the run gets there.
            let t = 0;
            for (let i = 0; i < 60 * 20 && d.step(1 / 60, (t += 1 / 60) * 0.001); i++);
            let low = 0;
            s.update(
                t * 0.001,
                (c, x, y, m) => m && (low = Math.max(low, c.index * CHUNK_ROWS + y)),
            );
            return { low, wetLeft: s.wetAt(2, 20, t * 0.001) };
        };
        const dry = run(false);
        const wet = run(true);
        expect(wet.low).toBeGreaterThan(dry.low + 5);
        // It took paint with it: the cells it ran through are drier than the 1.2 put there.
        expect(wet.wetLeft).toBeLessThan(1.2);
    });

    test('wet paint can be read and taken, and dries on its own clock', () => {
        const s = new Surface(3, 3);
        s.deposit(1, 1, 0, 2, 1, 0);
        expect(s.wetAt(1, 1, 0)).toBeCloseTo(2);
        expect(s.takeWet(1, 1, 0, 0.25)).toBeCloseTo(0.5);
        expect(s.wetAt(1, 1, 0)).toBeCloseTo(1.5);
        expect(s.wetAt(1, 1, 5)).toBeLessThan(0.1);
        expect(s.wetAt(0, 0, 0)).toBe(0);
        expect(s.takeWet(-1, 0, 0, 1)).toBe(0);
    });

    test('flow: thin paint runs further than normal, normal further than thick', () => {
        const by = Object.fromEntries(FLOWS.map((f) => [f.id, f]));
        const thick = hold(1.5, 2.4, 3, by.thick).lowest;
        const normal = hold(1.5, 2.4, 3, by.normal).lowest;
        const thin = hold(1.5, 2.4, 3, by.thin).lowest;
        expect(thin).toBeGreaterThan(normal);
        expect(normal).toBeGreaterThan(thick);
        expect(readSettings(JSON.stringify({ flow: 'thin' })).flow).toBe('thin');
        expect(readSettings(JSON.stringify({ flow: 'goo' })).flow).toBe(PAINT_DEFAULTS.flow);
    });
});

describe('cap icon svg', () => {
    test('runs with relative moves draw exactly the lit dots', () => {
        // ▒ at (0,0) lights dots (0,0) and (1,1); █ at (1,0) lights a 2×2 block.
        const svg = cellsToSvg(
            [
                [0, 0, 2],
                [1, 0, 4],
            ],
            2,
        );
        const d = /d="([^"]+)"/.exec(svg)![1]!;
        // Replay the path: "M0 .5", then every run is "m dx dy h w", a 1-unit stroke.
        const lit = new Set<string>();
        let x = 0;
        let y = 0;
        expect(d.startsWith('M0 .5')).toBe(true);
        for (const [, dx, dy, w] of d.matchAll(/m(-?\d+) (-?\d+)h(\d+)/g)) {
            x += Number(dx);
            y += Number(dy);
            for (let i = 0; i < Number(w); i++) lit.add(`${x + i},${y}`);
            x += Number(w);
        }
        expect([...lit].sort()).toEqual(['0,0', '1,1', '2,0', '2,1', '3,0', '3,1'].sort());
    });
});

describe('undo (R98)', () => {
    /** Every painted cell's visible state, for exact before/after comparisons. */
    const snap = (s: Surface, now = 0) => {
        const out: [string, number[]][] = [];
        for (const c of [...s.chunks.values()].sort((a, b) => a.index - b.index))
            for (let i = 0; i < c.cover.length; i++) {
                const m = s.maskOf(c, i, now);
                const u = s.underOf(c, i, now, m);
                if (!m && !u) continue;
                const y = c.index * CHUNK_ROWS + Math.floor(i / s.cols);
                out.push([`${i % s.cols},${y}`, [m, m ? c.color[i]! : 0, u, u ? c.under[i]! : 0]]);
            }
        return out;
    };
    const fresh = () => {
        const s = new Surface(30, 150);
        s.fading = false;
        return s;
    };
    const stroke = (s: Surface, h: History, color: string, x0: number, y: number, now = 0) => {
        s.step = h.begin();
        const c = s.colorIndex(color);
        for (let x = x0; x < x0 + 8; x++) s.deposit(x, y, 1, 0, c, now);
        h.end(s.step);
        s.step = null;
    };

    test('undo takes one stroke back exactly, and redo puts it back', () => {
        const s = fresh();
        const h = new History();
        stroke(s, h, '#ff0000', 2, 3);
        const one = snap(s);
        // Over the first, and across a chunk boundary.
        stroke(s, h, '#00ff00', 5, 3);
        stroke(s, h, '#0000ff', 1, CHUNK_ROWS);
        const three = snap(s);
        s.swap(h.undo()!);
        s.swap(h.undo()!);
        expect(snap(s)).toEqual(one);
        s.swap(h.redo()!);
        s.swap(h.redo()!);
        expect(snap(s)).toEqual(three);
        expect(h.canRedo).toBe(false);
    });

    test('a new stroke drops what was undone; a stroke that changed nothing is no step', () => {
        const s = fresh();
        const h = new History();
        stroke(s, h, '#ff0000', 2, 3);
        stroke(s, h, '#00ff00', 2, 5);
        s.swap(h.undo()!);
        expect(h.canRedo).toBe(true);
        stroke(s, h, '#0000ff', 2, 7);
        expect(h.canRedo).toBe(false);
        expect(h.done).toHaveLength(2);
        s.step = h.begin();
        s.deposit(-5, -5, 1, 0, 1, 0);
        h.end(s.step);
        s.step = null;
        expect(h.done).toHaveLength(2);
    });

    test('a run still going when a new stroke is kept becomes part of it (R102)', () => {
        const s = fresh();
        const h = new History();
        const d = new Drips(s);
        const red = s.colorIndex('#ff0000');
        s.step = h.begin();
        s.deposit(10, 5, 1, 0, red, 0);
        d.overflow(10, 5, 6, red);
        for (let t = 0; t < 10; t++) d.step(1 / 60, t / 60);
        h.end(s.step);
        s.step = null;
        const first = snap(s);
        // A second stroke elsewhere while the run goes on: from here the run paints into it.
        s.step = h.begin();
        s.deposit(25, 2, 1, 0, s.colorIndex('#00ff00'), 0.2);
        for (let t = 10; t < 130; t++) d.step(1 / 60, t / 60);
        h.end(s.step);
        d.adopt(s.step);
        s.step = null;
        const ran = snap(s).filter(([k]) => k.startsWith('10,') && Number(k.split(',')[1]) > 12);
        expect(ran.length).toBeGreaterThan(0);
        // Undo the second: the green goes, and so does the run's paint since it began.
        const second = h.undo()!;
        d.drop(second);
        expect(d.list).toHaveLength(0);
        s.swap(second);
        expect(snap(s)).toEqual(first);
        s.swap(h.undo()!);
        expect(snap(s)).toEqual([]);
    });

    test('undoing interleaved strokes and runs leaves nothing behind (R102)', () => {
        // Two colours over each other, each held until it runs, the runs crossing the other's paint.
        const s = fresh();
        const h = new History();
        const d = new Drips(s);
        let now = 0;
        const holdOn = (color: string, x0: number) => {
            s.step = h.begin();
            const c = s.colorIndex(color);
            for (let t = 0; t < 40; t++, now += 1 / 60) {
                for (let x = x0; x < x0 + 6; x++)
                    for (let y = 3; y < 7; y++) {
                        const w = s.deposit(x, y, 0.3, 0.3, c, now);
                        if (w > 1.3) {
                            s.setWet(x, y, 1.3);
                            d.overflow(x, y, w - 1.3, c);
                        }
                    }
                d.step(1 / 60, now);
            }
            h.end(s.step);
            if (h.done.at(-1) === s.step) d.adopt(s.step);
            s.step = null;
            // Runs go on between strokes too.
            for (let t = 0; t < 6; t++, now += 1 / 60) d.step(1 / 60, now);
        };
        holdOn('#ff0000', 4);
        const one = snap(s, now);
        holdOn('#00ff00', 6);
        holdOn('#0000ff', 3);
        for (let t = 0; t < 600 && d.step(1 / 60, now); t++) now += 1 / 60;
        for (const st of [h.undo()!, h.undo()!]) {
            d.drop(st);
            s.swap(st);
        }
        expect(snap(s, now)).toEqual(one);
        s.swap(h.undo()!);
        expect(snap(s, now)).toEqual([]);
    });

    test('Clear is a step: undo brings the paint back and redraws it', () => {
        const s = fresh();
        const h = new History();
        stroke(s, h, '#ff0000', 2, 3);
        stroke(s, h, '#00ff00', 2, 100);
        const all = snap(s);
        const step = new Step();
        step.chunks = new Map(s.chunks);
        h.push(step);
        const dropped: number[] = [];
        s.clear((c) => dropped.push(c.index));
        expect(snap(s)).toEqual([]);
        s.swap(h.undo()!, (c) => dropped.push(c.index));
        expect(snap(s)).toEqual(all);
        // Every cell is reported again (its canvas went with the Clear).
        expect([...layers(s, 0)].filter(([, v]) => v[0])).toHaveLength(all.length);
        s.swap(h.redo()!, (c) => dropped.push(c.index));
        expect(s.chunks.size).toBe(0);
        expect(dropped.sort()).toEqual([0, 0, 1, 1]);
    });

    test('history is capped by steps and by journaled cells, keeping the newest', () => {
        const h = new History();
        for (let i = 0; i < MAX_STEPS + 20; i++) h.begin();
        expect(h.done).toHaveLength(MAX_STEPS);
        const s = new Surface(2000, 1000);
        s.fading = false;
        const g = new History();
        for (let k = 0; k < 4; k++) {
            s.step = g.begin();
            for (let y = 0; y < 1000; y++)
                for (let x = 0; x < 500; x++) s.deposit(x, y, 1, 0, 1 + k, 0);
            g.end(s.step);
        }
        expect(g.done.reduce((n, st) => n + st.size, 0)).toBeLessThanOrEqual(MAX_CELLS);
        expect(g.done.at(-1)!.n).toBe(500_000);
    });
});

describe('chisel nib angle (R101)', () => {
    const chisel = CAP_PROFILES.chisel;
    /** The cells a chisel stamp at radius 6 reaches, as "dx,dy". */
    const reach = (angle?: number) => {
        const out = new Set<string>();
        stamp(
            chisel,
            6,
            () => 0.5,
            (dx, dy) => void out.add(`${dx},${dy}`),
            0,
            angle,
        );
        return out;
    };

    test('45° is the / diagonal it always was; the nib lies along its angle', () => {
        expect(reach(45)).toEqual(reach());
        // Along the nib a cell 5 out is inside; across it, 5 out is far outside.
        for (const a of [0, 30, 45, 90, 135, 170]) {
            const r = (a * Math.PI) / 180;
            const [ux, uy] = [Math.cos(r), -Math.sin(r)];
            expect(capDist(chisel, 5 * ux, 5 * uy, 6, a), `${a}° along`).toBeLessThan(1);
            expect(capDist(chisel, 5 * -uy, 5 * ux, 6, a), `${a}° across`).toBeGreaterThan(3);
        }
        expect([...reach(0)].every((k) => Math.abs(Number(k.split(',')[1])) <= 2)).toBe(true);
        expect([...reach(90)].every((k) => Math.abs(Number(k.split(',')[0])) <= 2)).toBe(true);
    });

    test('a nib turned 180° is the same nib; other caps ignore the angle', () => {
        expect(normalAngle(225)).toBe(45);
        expect(normalAngle(-15)).toBe(165);
        expect(reach(10)).toEqual(reach(190));
        const soft = (a: number) => {
            const out: string[] = [];
            stamp(
                CAP_PROFILES.soft,
                4,
                () => 0.5,
                (dx, dy) => void out.push(`${dx},${dy}`),
                0,
                a,
            );
            return out;
        };
        expect(soft(10)).toEqual(soft(80));
    });

    test('the angle is a saved setting, 0–179, 45 by default', () => {
        expect(readSettings(null).angle).toBe(45);
        expect(readSettings('{"angle":100}').angle).toBe(100);
        expect(readSettings('{"angle":-30}').angle).toBe(150);
        expect(readSettings('{"angle":"x"}').angle).toBe(45);
    });

    test('the dial: a dotted ring, and a nib that turns with the angle', () => {
        expect(dialRing()).toMatch(/^(M-?\d+(\.5)? -?\d+(\.5)?h1v1h-1z)+$/);
        expect(nibPath(0)).not.toBe(nibPath(90));
        expect(nibPath(45)).toBe(nibPath(225 - 180));
        const cells = nibPath(0).match(/M/g)!.length;
        expect(cells).toBeGreaterThan(10);
    });
});
