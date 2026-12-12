import { describe, expect, test } from 'vitest';
import { canZip, fromB64, gunzip, gzip, toB64 } from '../lib/paint/pack';
import { Surface } from '../lib/paint/surface';

describe('kept paint packing (R93)', () => {
    test('base64 round-trips every byte value, past the 32 KB slice size', () => {
        const data = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7 + (i >> 9)) & 255);
        expect(fromB64(toB64(data))).toEqual(data);
        expect(fromB64(toB64(new Uint8Array()))).toEqual(new Uint8Array());
    });

    test('gzip round-trips, and a board of paint shrinks a lot', async () => {
        expect(canZip()).toBe(true);
        // A desktop board with a big solid fill, as serialize() keeps it.
        const s = new Surface(320, 170);
        s.fading = false;
        const c = s.colorIndex('#22c7ff');
        for (let y = 20; y < 120; y++) for (let x = 10; x < 300; x++) s.deposit(x, y, 1, 0, c, 0);
        const { data } = s.serialize(0);
        const z = await gzip(data);
        expect(await gunzip(z)).toEqual(data);
        expect(z.length * 4).toBeLessThan(data.length);
    });
});
