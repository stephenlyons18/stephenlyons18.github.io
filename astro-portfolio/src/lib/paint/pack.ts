/**
 * Kept paint as text for storage (R93). Page paint is small and stays raw base64; a canvas can hold
 * a whole board of paint (~9 bytes a cell), so it's gzipped first where the browser can: a solid
 * fill comes out ~5× smaller (each cell record carries its own coordinates), which keeps several
 * spots inside localStorage's quota.
 */

/** Bytes → base64, in slices (a spread of a whole board overflows the call stack). */
export function toB64(data: Uint8Array): string {
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000)
        bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return btoa(bin);
}

export function fromB64(s: string): Uint8Array {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export const canZip = () => typeof CompressionStream === 'function';

async function pipe(data: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
    const body = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(body).arrayBuffer());
}

export const gzip = (data: Uint8Array) => pipe(data, new CompressionStream('gzip'));
export const gunzip = (data: Uint8Array) => pipe(data, new DecompressionStream('gzip'));
