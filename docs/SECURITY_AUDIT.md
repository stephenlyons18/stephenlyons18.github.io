# Security and performance audit, December 2026

An audit of this repository and of the live site, [stephenlyons.dev](https://stephenlyons.dev), against the
[OWASP Top 10:2025](https://owasp.org/Top10/2025/) and the guidance of the tools the site is built with
(Astro, React, pnpm, GitHub Actions). Every fix landed as its own pull request into the `epic/audit` branch
(R81–R90, below) without changing what the site does. The one visible difference is noted in R86.

To report a vulnerability, see [`SECURITY.md`](../SECURITY.md).

## What there is to attack

A static site served by GitHub Pages: no server code, no accounts, no database, no cookies. The attack surface
is what runs in the visitor's browser and what builds and deploys the site:

- **Input the site takes:** the terminal (typed commands, echoed back), the contact form (it only builds a
  `mailto:` link; nothing is sent anywhere), and preferences saved in `localStorage`/`sessionStorage` (theme,
  heading style, accessibility switches, paint settings).
- **Code from elsewhere:** npm dependencies at build time, the React island at run time, and one third-party
  script: Cloudflare Web Analytics, added only to the deployed build.
- **The pipeline:** GitHub Actions workflows that build, test, deploy to the `build` branch and scan for secrets.

## How it was checked

| Tool | What it covers | Result |
| --- | --- | --- |
| CodeQL (`javascript-typescript`, `actions`) | Data flow in site code and workflows | No open alerts. One alert from the CSP work (`js/bad-tag-filter`) was fixed in R80. |
| Semgrep (`p/javascript`, `p/typescript`, `p/github-actions`, `p/secrets`) | Known-bad patterns | 0 findings over the 72 source files at the start of the audit. |
| `pnpm audit` | Known-vulnerable dependencies | No known vulnerabilities at any severity. CI now fails on high (R82). |
| GitHub secret scanning + push protection, TruffleHog | Secrets in history (`main` and `build`) | No open alerts; TruffleHog runs after every deploy. |
| Dependabot (security updates, grouped) | New advisories in dependencies | No open alerts. |
| Oxlint, `tsc --noEmit` | Code quality and type safety | Both added as CI gates (R85); 0 findings. |
| Playwright (3 devices) + axe-core | Behaviour, accessibility (WCAG 2.2 AA), CSP, budgets, frame timing | 307 tests pass. |
| `openssl`, `curl`, Playwright against the live site | TLS, redirects, headers, CSP in the deployed build | See *The live site*. |
| Manual review | Every `innerHTML` sink, all storage access, every workflow | Findings below. |

## OWASP Top 10:2025, applied to this site

| Category | In place | Fixed in this audit |
| --- | --- | --- |
| **A01 Broken Access Control** | Nothing to access: no accounts or private data. Deploys run only from `main`, behind a ruleset (PR + green CI, no bypass, no force-push). | — |
| **A02 Security Misconfiguration** | HTTPS only, HSTS, TLS 1.2+ (platform). Content-Security-Policy on every page; `Referrer-Policy`. Least-privilege workflow tokens. | **R84:** no persisted checkout tokens, `permissions: {}` by default, job timeouts, and the removal of a write-token workflow that could never succeed. |
| **A03 Software Supply Chain Failures** | Lockfile installs, an allow-list for install scripts, SHA-pinned actions, Dependabot security updates. | **R82:** a version must be a day old before it can be installed, provenance may not be downgraded, no git/tarball sub-dependencies, unreviewed install scripts fail the install; each override names its reason; `pnpm audit` high fails CI. **R83:** the React integration moved to the Astro 7 line, which retired two security overrides. |
| **A04 Cryptographic Failures** | Nothing secret is stored or sent. TLS is GitHub's (TLS 1.0/1.1 refused). | — |
| **A05 Injection** | CSP with a SHA-256 hash for each inline script and style, so an injected script doesn't run (checked in e2e). The terminal escapes everything it echoes. | **R86:** the hero terminal's echo now uses `textContent` instead of a partial escape; the before-first-paint script is generated from data and filters saved values to known ids. |
| **A06 Insecure Design** | Storage holds preferences only; the contact form never sends data anywhere. | **R86:** colours come from theme tokens. **R87:** the skill graph is split into tested modules, and its list chips are real buttons. |
| **A07 Authentication Failures** | No authentication. | — |
| **A08 Software or Data Integrity Failures** | Untrusted values reach workflows only through `env:`. Deploys roll back on failure. `.nojekyll` is enforced. | **R84** (see A02). |
| **A09 Logging and Alerting Failures** | CodeQL, secret scanning, Dependabot and a post-deploy health check raise alerts; `security.txt` and private advisories take reports. | **R90:** the board tooling sees every card again. |
| **A10 Mishandling of Exceptional Conditions** | — | **R81:** with site data blocked, reading storage throws, and that stopped the whole site script (no phone menu, no terminal). Storage now goes through one helper that never throws, and each feature starts in its own `try`. **R89:** closing the terminal returns focus to what opened it. |

## Follow-up, 22 December 2026

Checked again: no open Dependabot, CodeQL or secret scanning alerts, and `pnpm audit` is clean.

- **R112:** the Content-Security-Policy now starts from `default-src 'none'` and names each kind of file the site
  loads. `base-uri` and `form-action` are `'none'` too. The contact form never submits (it only builds a `mailto:`
  link), so if its script ever failed, the browser can no longer put the message in the page's address.

## The live site

Checked on 2026-12-10 against the deployed `main`, which includes the CSP, the site address change and the
Dependabot configuration.

| Check | Result |
| --- | --- |
| TLS | 1.3 and 1.2 offered; 1.0 and 1.1 refused. Let's Encrypt certificate, valid until February 2027. |
| Redirects | `http://`, `www.` and the `github.io` address all 301 to `https://stephenlyons.dev/`. |
| HSTS | `max-age=31556952` (one year). |
| CSP | Present on all five pages, desktop and mobile, with **no violations**, including the analytics beacon, which loads from `static.cloudflareinsights.com` and reports to `cloudflareinsights.com`, the only origins the policy allows beyond the site. |
| Console | No errors on any page. The 404 page reports its own 404 status, as it should. |
| `security.txt` | Served, with `Contact`, `Expires` and `Canonical`. |

### What GitHub Pages doesn't let a site set

Pages sends its own response headers, and a site can't add any. That leaves gaps no code here can close:

- **No `frame-ancestors` / `X-Frame-Options`.** Browsers ignore `frame-ancestors` in a CSP `<meta>` tag, so the
  site can be framed. It has no actions worth clickjacking: no login, nothing to submit.
- **No `X-Content-Type-Options: nosniff`.** Every file is served with a correct type from a static host.
- **HSTS without `includeSubDomains`/`preload`**, and `Access-Control-Allow-Origin: *`. Both are Pages
  defaults. The content is public, and no credentials exist to leak.
- **`style-src-attr 'unsafe-inline'`.** Pages render `style="…"` attributes (React style props, per-item CSS
  variables). Attribute styles can't run script. Inline `<style>` and `<script>` elements are still hash-locked.

Moving to a host that sets headers (or putting a proxy in front) would close the first three. That's a hosting
decision, not a code change.

## Performance

Measured live on a mid-range phone profile (4× CPU slowdown, 1.6 Mbps, 150 ms round trip):

| Page | LCP | CLS | Blocking time | Transferred |
| --- | --- | --- | --- | --- |
| `/` | 3.92 s | 0.009 | 18 ms | 117 KB |
| `/about/` | 0.65 s | 0.019 | 1 ms | 100 KB |
| `/projects/` | 0.74 s | 0.008 | 35 ms | 119 KB |
| `/contact/` | 0.66 s | 0.019 | 0 ms | 95 KB |

Layout shift and blocking time are well inside "good" everywhere, and so is LCP on three pages. On the home
page, the largest element was the hero terminal's output, which typed itself out, so LCP was recorded when its
last line landed. **Fixed afterwards in R91:** the finished text is in the page from the first paint and is
uncovered as if typed, on the same schedule. LCP is now about 0.65 s and layout shift 0 (measured locally with the
same throttling), and the text reads without JavaScript.

Budgets for bytes per page, LCP, CLS and blocking time run in CI (`e2e/budget.json`). No budget was raised in
this audit. R86, R87 and R89 each won back the bytes their fixes cost.

## The changes

| Item | Pull request | What |
| --- | --- | --- |
| R81 | [#114](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/114) | Site keeps working when the browser blocks storage (A10). |
| R90 | [#115](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/115) | Board tooling pages past the first 100 cards. |
| R84 | [#116](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/116) | Workflow hardening (A02, A08). |
| R82 | [#117](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/117) | Supply-chain policy (A03). |
| R89 | [#118](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/118) | Closing the terminal returns focus (WCAG 2.4.3). |
| R86 | [#119](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/119) | Hero echo as text, pre-paint script from data, colours from tokens (A05). The boot screen's background moved from a hard-coded black to the theme's own. |
| R85 | [#120](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/120) | Lint and typecheck gates; their findings fixed. |
| R83 | [#121](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/121) | Dependencies: the Astro 7 React integration and patch/minor updates. |
| R87 | [#122](https://github.com/stephenlyons18/stephenlyons18.github.io/pull/122) | Skill graph split into tested modules; list chips are buttons. |
| R88 | this document | The audit record and live checks. |
