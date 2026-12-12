/**
 * Site identity and routes: the single source for canonical URLs, Open Graph, JSON-LD, the
 * sitemap, robots.txt and llms.txt. Pages pass their own title/description to BaseLayout.
 */
/**
 * The public contact address (R68): the contact page, the about page and the terminal. Its own export
 * so the terminal bundle takes just this string, not the whole SITE object.
 */
export const EMAIL = 'hello@stephenlyons.dev';

export const SITE = {
    url: 'https://stephenlyons.dev',
    name: 'Stephen Lyons',
    title: 'Stephen Lyons — Cybersecurity Engineer',
    jobTitle: 'Cybersecurity Engineer',
    worksFor: 'Yamaha Motor Corporation',
    location: 'Southern California',
    email: EMAIL,
    summary:
        'Cybersecurity Engineer at Yamaha Motor Corporation: DevSecOps, cloud security, SIEM engineering, endpoint protection and incident response.',
    sameAs: ['https://github.com/stephenlyons18', 'https://linkedin.com/in/stephen-lyons'],
    alumniOf: 'California State University, Long Beach',
    locale: 'en_US',
} as const;

/**
 * Where to report a vulnerability (RFC 9116 security.txt and SECURITY.md). Reports go to GitHub's
 * private vulnerability reporting, so no email address is published for it.
 */
export const SECURITY = {
    contact: 'https://github.com/stephenlyons18/stephenlyons18.github.io/security/advisories/new',
    policy: 'https://github.com/stephenlyons18/stephenlyons18.github.io/security/policy',
    /** RFC 9116 asks for an Expires under a year away; each deploy pushes it forward. */
    expiresInDays: 364,
} as const;

export type PageKind = 'home' | 'about' | 'projects' | 'contact' | 'canvas' | 'error';

export interface Route {
    path: string;
    name: string;
    kind: PageKind;
    priority: number;
    /** False: a real page (sitemap, llms.txt, terminal `cd`) left out of the header nav. */
    nav?: boolean;
}

/** Every indexable route (the 404 page is not one): nav, terminal `cd`, sitemap, llms.txt. */
export const ROUTES: Route[] = [
    {
        path: '/',
        name: 'Home',
        kind: 'home',
        priority: 1,
    },
    {
        path: '/about/',
        name: 'About',
        kind: 'about',
        priority: 0.9,
    },
    {
        path: '/projects/',
        name: 'Projects',
        kind: 'projects',
        priority: 0.9,
    },
    {
        path: '/contact/',
        name: 'Contact',
        kind: 'contact',
        priority: 0.6,
    },
    {
        // R99: reached from the paint menu, not the nav (the user's call).
        path: '/canvas/',
        name: 'Canvas',
        kind: 'canvas',
        priority: 0.4,
        nav: false,
    },
];

/**
 * One line per route for llms.txt. Kept out of ROUTES, which the terminal bundles, so the page JS
 * doesn't carry text only the build reads.
 */
export const BLURBS: Record<Route['path'], string> = {
    '/': 'Overview, featured projects and capabilities',
    '/about/': 'Background, work history, education and an interactive skill graph',
    '/projects/': 'Security, hardware and full-stack projects with write-ups and photos',
    '/contact/': 'How to get in touch',
    '/canvas/':
        'Spray paint a pixel-art graffiti spot (a wall, a train, a gate) and export it as a PNG',
};

export const absUrl = (path: string) => new URL(path, SITE.url).href;
