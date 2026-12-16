# Security policy

This repository builds [stephenlyons.dev](https://stephenlyons.dev), a static site on GitHub Pages.
There is no server, no login and no stored user data, but bugs in the site's scripts (the terminal,
paint mode, the skill graph) or in how it is built and deployed still count.

## Reporting a vulnerability

Please report it privately through GitHub:
**[Report a vulnerability](https://github.com/stephenlyons18/stephenlyons18.github.io/security/advisories/new)**
(the repository's **Security** tab → **Report a vulnerability**). Don't open a public issue or pull request
for it.

Include what you found, where (URL or file), and how to reproduce it. I'll reply as soon as I can, keep
you posted until it's fixed, and credit you in the advisory unless you'd rather not be named.

The same contact is published at
[`/.well-known/security.txt`](https://stephenlyons.dev/.well-known/security.txt) (RFC 9116).

## Audit

The latest security and performance audit (OWASP Top 10:2025, live checks, what GitHub Pages can't set) is
[`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md).

## Supported versions

Only the live site, built from `main`, is supported. Archived branches (`archive/old-html`, `pr-media`)
and older repositories are not.

## Scope

In scope: stephenlyons.dev and its pages, the scripts it ships, and this repository's GitHub Actions
workflows.

Out of scope: GitHub Pages' own platform behaviour (response headers, TLS), third-party services, social
engineering, and volumetric denial of service.
