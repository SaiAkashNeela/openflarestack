# OpenFlareStack

**Stop renting software. Run it on your own Cloudflare.**

A free catalog of open-source apps that deploy to your own Cloudflare account, discovered automatically from GitHub every night and ranked. Self-hosted alternatives to Calendly, Google Analytics, Bitly, Mailchimp and more, each with a one-click Deploy to Cloudflare button.

**[openflarestack.com](https://openflarestack.com)** · [Browse alternatives](https://openflarestack.com/alternatives/) · [Submit your app](https://openflarestack.com/#submit)

![The OpenFlareStack catalog](.github/screenshots/home.jpg)

<table>
  <tr>
    <td width="68%"><img src=".github/screenshots/app.jpg" alt="An app page: what it sets up in your Cloudflare account, facts and how to keep it updated"></td>
    <td width="32%"><img src=".github/screenshots/mobile.jpg" alt="The catalog on a phone"></td>
  </tr>
</table>

There's no backend and no database. Git is the database, GitHub Actions does the work, and the site is plain HTML served by a static-assets-only Cloudflare Worker.

## How it works

```
awesome-cloudflare-selfhosted ─┐
GitHub README search ──────────┼─► daily.yml (03:00 UTC) ─► data/catalog.json ─► npm run build ─► dist/ ─► Cloudflare
"Submit an app" issues ────────┘   import → discover → refresh → filter → enrich → classify → publish
```

1. **Import** the hand-picked entries from [awesome-cloudflare-selfhosted](https://github.com/theoephraim/awesome-cloudflare-selfhosted) (MIT, see `THIRD_PARTY_NOTICES.md`), plus accepted submissions from `data/submissions.json`.
2. **Discover** every README on GitHub that links to `deploy.workers.cloudflare.com`. Code search caps each query at 1,000 results, so the query is sliced by file size.
3. **Refresh** stars, last push, licence, avatar and latest release for every repo, about 100 per GraphQL request.
4. **Filter** out forks, archived repos, repos without an open licence, repos with no commits in 12 months and repos with fewer than 3 stars.
5. **Enrich** new or changed repos: read the README and wrangler config(s), find the Deploy button and turn bindings into tiles.
6. **Classify** with an LLM (strict JSON, fixed category list). Without an LLM configured, awesome-list entries use that list's own category and summary, and everything else waits in `data/review.md`.
7. **Publish** `data/catalog.json` (scored and ranked) and `data/review.md`.

Score: `10 × log10(stars + 1) − min(daysSinceLastPush, 120) / 12 + (hasRelease ? 1 : 0)`.

## The site

- **Pre-rendered HTML for every page:** home (top 100), one page per app, per category and per "X alternatives" group, plus credits. Search engines and answer engines get full content without running JavaScript.
- **Only pages worth indexing are indexed:** an app page is indexable when the app has at least 50 stars, a commit in the last 180 days, a real description, and either a product it replaces or bindings (`scripts/lib/quality.js`). The rest stay live and linked but carry `noindex, follow` and are left out of `sitemap.xml`. "X alternatives" hubs are indexed from 3 apps up. Indexable app pages add what each Cloudflare product includes on the Workers Free plan (numbers in `scripts/lib/cloudflare-free.js`, with sources), deploy steps, the licence in one line and similar indexable apps; hubs add a comparison table, and category pages a short summary.
- **Old URLs keep working:** `data/slugs.json` remembers every slug ever published. When an app is renamed or leaves the catalog, the build writes a 301 in `dist/_redirects`, to the app's new page or to its category.
- **Structured data:** `Organization`, `WebSite`, `ItemList`, `BreadcrumbList`, `FAQPage` and `WebApplication` JSON-LD. Every app, category and alternatives page carries a visible FAQ written for answer engines.
- **For AI assistants:** [`/llms.txt`](https://openflarestack.com/llms.txt) ([llmstxt.org](https://llmstxt.org) format), `/llms-full.txt` with the whole catalog, and a Markdown copy of every app, category and alternatives page (`/apps/<slug>.md`, `/category/<slug>.md`, `/alternatives/<slug>.md`). Every app's modal has "Copy Markdown" for pasting into an LLM. `robots.txt` welcomes search and AI crawlers by name.
- **Static JSON API:** [`/api/v1/`](https://openflarestack.com/api/) with apps, one app, categories and alternatives. Free, read-only, no key, CORS open, rebuilt nightly. Docs at `/api/`.
- **Fast, with one third-party request:** fonts are self-hosted (Latin subset, variable weight) and owner avatars are downloaded at build time, so every file comes from our own domain. The only outside request is the [PilotFox](https://pilotfox.app) analytics script, loaded with `defer` so it never blocks rendering. No framework, one icon sprite, the stylesheet minified and inlined into every page (no render-blocking request), content-hashed JS cached for a year through `_headers`, preloaded fonts and modules, and avatars that load only as they scroll into view. Static asset requests on Workers are free and unlimited.
- **Security headers on every response** (`_headers`): `nosniff`, a strict referrer policy, no framing (`X-Frame-Options` and CSP `frame-ancestors`), HSTS and a Permissions-Policy. Every catalog string is HTML-escaped; `test/site-build.test.js` builds the site from a hostile catalog to prove it.

## Layout

```
lib/          shared by the scripts, the build and the browser (plain ES modules)
  bindings.js   wrangler config → binding tiles
  check.js      the repo checker rules (site checker + submission.yml)
  config.js     site URL, categories, licence rules
  render.js     HTML fragments (rows, cards, detail sheet)
scripts/
  daily.js      the nightly pipeline (stages/ holds each step)
  submission.js handles "Submit an app" issues
  build-site.js writes dist/: home, /apps/<slug>/, /category/<slug>/, /credits/, sitemap.xml, _redirects
  lib/          Node-only helpers: GitHub client, data store, CSS minifier, title/description limits,
                the indexing rule (quality.js), free-plan limits (cloudflare-free.js), redirects
site/         styles.css, app.js (search, filters, sheet, checker), assets/
data/
  repos.json       every repo ever seen and why it is or isn't listed
  catalog.json     what the site renders
  submissions.json accepted submissions
  overrides.json   hand decisions from review (always win)
  slugs.json       every slug ever published, for redirects (written by publish)
  review.md        the weekly human queue
test/         node --test (site-build.test.js builds the whole site from a hostile fixture)
```

## Running it locally

Node 22 or newer. No dependencies. Every environment variable the scripts read is listed in [`.env.example`](.env.example); copy it to `.env` and pass it with `node --env-file=.env` if you like.

```bash
# The nightly run. Needs a GitHub token for code search.
GH_SEARCH_TOKEN=$(gh auth token) npm run catalog:daily

# Optional: classify with an LLM through any OpenAI-compatible endpoint, e.g. Workers AI
LLM_BASE_URL=https://api.cloudflare.com/client/v4/accounts/<account_id>/ai/v1 \
LLM_API_KEY=<api token> \
GH_SEARCH_TOKEN=$(gh auth token) npm run catalog:daily -- --skip-discover

# Build the site into dist/ and preview it
npm run build
npx wrangler dev

# Build without downloading avatars (offline; letter tiles instead)
SKIP_AVATARS=1 npm run build

npm test
```

## Before merging

A change merges into `main` only when, on a branch that is up to date with `main`, `npm test` and `npm run build` pass, no tests were skipped or removed, no secrets are in the diff, and README.md, AGENTS.md and `.env.example` still match the code. Contributor and agent rules are in [AGENTS.md](AGENTS.md).

## Reviewing

Open `data/review.md`, then record decisions in `data/overrides.json`:

```json
{
  "owner/repo": { "status": "listed", "category": "Email", "replaces": "Mailchimp" },
  "other/repo": { "status": "rejected", "reason": "Starter template" }
}
```

Overrides can also set `name`, `description`, `bindings` and `deploy_url`. `"index": true` or `"index": false` forces an app page into or out of search indexing (and the sitemap), whatever the quality rule says; the build reads it directly.

## Setup

| What | Where |
|---|---|
| `GH_SEARCH_TOKEN` | Actions secret. Fine-grained PAT with public read only. Falls back to the workflow token. |
| `LLM_BASE_URL`, `LLM_API_KEY` | Actions secrets. Any OpenAI-compatible chat completions endpoint, e.g. OpenRouter: `https://openrouter.ai/api/v1`. |
| `LLM_MODEL` | Optional Actions variable. With OpenRouter it defaults to `openrouter/free`, which routes to whatever free models OpenRouter has that day, so nothing needs updating. Otherwise it defaults to `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (Workers AI). |
| `LLM_MAX_PER_RUN` | Actions variable. Default 40, which keeps OpenRouter free models under their 50 requests a day. The rest waits for the next night, most-starred first. |
| `MIN_STARS` | Actions variable. Default 3. |
| Labels `submission`, `accepted`, `needs-changes` | Must exist so the issue form can apply them. |
| Cloudflare | Connect this repo to a Worker named `openflarestack` with Workers Builds. Build command `npm run build`, deploy command `npx wrangler deploy`. |

An independent project, not affiliated with Cloudflare, Inc.
