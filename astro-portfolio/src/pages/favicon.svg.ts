/** The tab icon (R117): a pixel "SL" in the burner's ramp on the wall's navy, crisp at 15 × 15. */
import type { APIRoute } from 'astro';
import { bitmapPath } from '../lib/pixelIcons';

const SL = [
    '..###...#....',
    '.#......#....',
    '.#......#....',
    '..##....#....',
    '....#...#....',
    '....#...#....',
    '.###....####.',
];

export const GET: APIRoute = () => {
    const d = bitmapPath(SL, 1, 4);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 15 15" shape-rendering="crispEdges"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#22c7ff"/><stop offset="1" stop-color="#ff3d9a"/></linearGradient></defs><path fill="#0e1724" d="M0 0h15v15H0z"/><path fill="#7b3fe4" transform="translate(1 1)" d="${d}"/><path fill="url(#g)" d="${d}"/></svg>`;
    return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
};
