/** Every route the site serves: ROUTES (src/data/site.ts) plus the 404 page. */
export const PAGES = ['/', '/about/', '/projects/', '/contact/', '/canvas/', '/404.html'];

/**
 * Pages with art: a graffiti title piece and wall pieces. The canvas (R99) is a tool that covers the
 * wall, and its heading is the bar's plain label, so the art checks (smoke, headings, plain headings,
 * wall) skip it.
 */
export const ART_PAGES = PAGES.filter((p) => p !== '/canvas/');
