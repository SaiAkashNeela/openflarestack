// Builds the static site into dist/ from data/catalog.json. No framework: every page is written
// as finished HTML so search engines see the full content, and site/app.js adds search, filters,
// the detail sheet and the repo checker on top.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BINDINGS, GROUPS, ORDER } from '../lib/bindings.js';
import { SITE_URL, CATALOG_REPO, TOP_N, AUTHOR, CATEGORY_INFO, slugify } from '../lib/config.js';
import { esc, row, mqCard, tile, tiles, appDetail, appPath, avatar, ICONS, SPRITE_SYMBOLS, k, ago, daysSince } from '../lib/render.js';
import { minifyCss } from './lib/minify-css.js';
import { clipText, pageTitle } from './lib/seo.js';
import { indexDecision, similarApps, licenceLine, MIN_HUB_APPS } from './lib/quality.js';
import { FREE_PLAN, WORKER, CHECKED, PRICING_URL, planFit, FIT_LABEL } from './lib/cloudflare-free.js';
import { redirectRules, redirectsFile } from './lib/redirects.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// CATALOG_FILE, OUT_DIR and SKIP_AVATARS=1 let tests build from a fixture into a temp folder, offline.
const OUT = process.env.OUT_DIR ? resolve(process.env.OUT_DIR) : join(ROOT, 'dist');
// OUT is wiped below, so never let it be the repo itself or a folder that contains it.
{
  const rel = relative(OUT, ROOT);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error(`OUT_DIR must not contain the repository: ${OUT}`);
}
const SITE = join(ROOT, 'site');
const catalog = JSON.parse(readFileSync(process.env.CATALOG_FILE ? resolve(process.env.CATALOG_FILE) : join(ROOT, 'data', 'catalog.json'), 'utf8'));
const apps = catalog.apps;
const total = apps.length;
const now = Date.parse(catalog.generated_at);
const built = new Date(now).toISOString().slice(0, 10);
// Content hash of the CSS and JS. Every reference carries ?v=<hash>, so those files can be cached for a
// year and still update the moment they change.
const ASSET_FILES = [join(SITE, 'styles.css'), join(SITE, 'app.js'), ...readdirSync(join(ROOT, 'lib')).map((f) => join(ROOT, 'lib', f))];
const ASSET_V = createHash('sha256').update(ASSET_FILES.map((f) => readFileSync(f)).join('\n')).digest('hex').slice(0, 10);
const OG_IMAGE = `${SITE_URL}/og.png`;
// The stylesheet is inlined into every page: one less request before first paint, which matters most
// on a first visit from search (the usual way in). Minified, it's about 8 KB with compression.
const CSS = minifyCss(readFileSync(join(SITE, 'styles.css'), 'utf8'));
if (/<\/style/i.test(CSS)) throw new Error('styles.css must not contain "</style"');


rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// Owner avatars are downloaded at build time and served from our own domain, so pages make no
// requests to other sites. 64px for lists and cards, 128px for app pages. If GitHub can't be
// reached, the app just shows its letter tile.
async function fetchAvatars() {
  mkdirSync(join(OUT, 'avatars'), { recursive: true });
  const owners = [...new Map(apps.filter((a) => a.owner?.avatar_url).map((a) => [a.owner.login.toLowerCase(), a.owner.avatar_url])).entries()];
  const saved = new Map();
  if (process.env.SKIP_AVATARS === '1') owners.length = 0;
  const jobs = owners.flatMap(([login, url]) => [64, 128].map((px) => ({ login, px, url: url.replace(/([?&])s=\d+/, '$1s=' + px) + (/[?&]s=\d+/.test(url) ? '' : (url.includes('?') ? '&' : '?') + 's=' + px) })));
  let ok = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let j; (j = jobs.shift());) {
      try {
        const res = await fetch(j.url, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) continue;
        const ext = /png/.test(res.headers.get('content-type') || '') ? 'png' : 'jpg';
        const file = `/avatars/${j.login}-${j.px}.${ext}`;
        writeFileSync(join(OUT, file), Buffer.from(await res.arrayBuffer()));
        saved.set(`${j.login}-${j.px}`, file);
        ok++;
      } catch { /* letter tile instead */ }
    }
  }));
  for (const a of apps) {
    const login = a.owner?.login?.toLowerCase();
    a.avatar_sm = saved.get(`${login}-64`) || null;
    a.avatar_lg = saved.get(`${login}-128`) || a.avatar_sm;
  }
  return ok;
}
const avatarCount = await fetchAvatars();

// Which app pages search engines are asked to index (scripts/lib/quality.js). data/overrides.json can
// force one either way with "index": true or false. OVERRIDES_FILE and SLUGS_FILE let tests use fixtures.
const readData = (env, name, fallback) => {
  try { return JSON.parse(readFileSync(process.env[env] ? resolve(process.env[env]) : join(ROOT, 'data', name), 'utf8')); } catch { return fallback; }
};
const overrides = Object.fromEntries(Object.entries(readData('OVERRIDES_FILE', 'overrides.json', {})).map(([r, v]) => [r.toLowerCase(), v]));
for (const a of apps) [a.indexable, a.index_reason] = indexDecision(a, now, overrides[a.repo.toLowerCase()]?.index);
const indexed = apps.filter((a) => a.indexable);

function write(path, html) {
  const p = join(OUT, path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, html);
}

// "Auth & security" -> "auth & security", but "AI tools" and "CMS & docs" keep their acronyms.
const lower = (c) => c.replace(/\b([A-Z])(?=[a-z])/g, (m) => m.toLowerCase());
const catPath = (name) => `/category/${slugify(name)}/`;
const MARK = `<svg class="mark" aria-hidden="true"><use href="#ofs-mark"/></svg>`;
const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${SPRITE_SYMBOLS}<defs><linearGradient id="ofs-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EE2463"/><stop offset="1" stop-color="#FF7A3D"/></linearGradient></defs><symbol id="ofs-mark" viewBox="0 0 40 40"><rect width="40" height="40" rx="11" fill="url(#ofs-g)"/><rect x=".5" y=".5" width="39" height="39" rx="10.5" fill="none" stroke="#fff" stroke-opacity=".18"/><g fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17.5 20 10.5l9 7"/><path d="M11 25 20 18l9 7" stroke-opacity=".7"/><path d="M11 32.5 20 25.5l9 7" stroke-opacity=".42"/></g></symbol></svg>`;

function layout({ title, description, path, body, jsonld = [], page = 'page', noindex = false, markdown = null, type = 'website' }) {
  const url = SITE_URL + path;
  const full = pageTitle(title);
  // Pages keep their full text; meta tags get a version that search results and previews show whole.
  const desc = clipText(description);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<script defer src="https://pilotfox.app/api/s.js" data-site="ihkr5e5eyn4ex1jt"></script>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="OpenFlareStack">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="OpenFlareStack: open-source apps you run on your own Cloudflare account">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${OG_IMAGE}">
<meta name="theme-color" content="#F6F7F5">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="sitemap" type="application/xml" href="/sitemap.xml">
<link rel="alternate" type="text/plain" title="llms.txt" href="/llms.txt">
${markdown ? `<link rel="alternate" type="text/markdown" href="${esc(markdown)}">\n` : ''}<link rel="preload" href="/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
<link rel="modulepreload" href="/app.js?v=${ASSET_V}">
${['render', 'bindings', 'check', 'config'].map((m) => `<link rel="modulepreload" href="/lib/${m}.js?v=${ASSET_V}">`).join('\n')}
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body data-page="${page}">
${SPRITE}
<header class="top">
  <div class="wrap">
    <a class="brand" href="/" aria-label="OpenFlareStack home">${MARK}<span class="wm">openflarestack</span></a>
    <nav class="nav" aria-label="Sections">
      <a href="/#catalog">Catalog</a>
      <a href="/alternatives/">Alternatives</a>
      <a href="/#how">How it works</a>
      <a class="nav-cta" href="/#submit">Submit a repo</a>
    </nav>
    <a class="gh-star" href="https://github.com/${CATALOG_REPO}" rel="noopener" aria-label="Star OpenFlareStack on GitHub">${ICONS.github}<span>Star this repo</span></a>
  </div>
</header>
${body}
<footer class="foot">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <a class="brand" href="/" aria-label="OpenFlareStack home">${MARK}<span class="wm">openflarestack</span></a>
        <p>Open-source apps you run on your own Cloudflare account. Found on GitHub and ranked every night.</p>
        <a class="btn primary foot-cta" href="/#submit">Submit your app ${ICONS.arrow}</a>
      </div>
      <nav aria-label="Categories"><h2>Categories</h2><ul>${catalog.categories.map((c) => `<li><a href="${catPath(c.name)}">${esc(c.name)}</a></li>`).join('')}</ul></nav>
      <nav aria-label="Alternatives"><h2>Instead of</h2><ul>${ALTS.filter(hasPage).slice(0, 10).map((x) => `<li><a href="${altPath(x)}">${esc(x.name)}</a></li>`).join('')}<li><a href="/alternatives/">All alternatives</a></li></ul></nav>
      <nav aria-label="Project"><h2>Project</h2><ul>
        <li><a href="/#how">How it works</a></li>
        <li><a href="/#submit">Submit a repo</a></li>
        <li><a href="/credits/">Credits</a></li>
        <li><a href="https://github.com/${CATALOG_REPO}" rel="noopener">Source on GitHub</a></li>
        <li><a href="/api/">API</a></li>
        <li><a href="/llms.txt">llms.txt</a></li>
        <li><a href="/sitemap.xml">Sitemap</a></li>
      </ul></nav>
    </div>
    <div class="foot-bottom">
      <p>Built by <a href="${AUTHOR.url}" rel="noopener author">${esc(AUTHOR.name)}</a>. Last update ${built}.</p>
      <p>Apps are listed as-is. We don’t review, audit or guarantee any of them, and you install and run them at your own risk. Every app belongs to its authors and installs from their own repository.</p>
      <p>Not affiliated with Cloudflare, Inc. Cloudflare and Workers are trademarks of Cloudflare, Inc.</p>
    </div>
  </div>
</footer>
<dialog class="sheet" id="sheet" aria-labelledby="sheetTitle"></dialog>
<script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
<script type="module" src="/app.js?v=${ASSET_V}"></script>
</body>
</html>
`;
}

const crumbs = (items) => `<ol class="crumbs">${items.map(([name, href]) => `<li>${href ? `<a href="${href}">${esc(name)}</a>` : esc(name)}</li>`).join('')}</ol>`;
const crumbsLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(href ? { item: SITE_URL + href } : {}) })),
});

// Questions and answers, shown on the page and repeated as FAQPage data for search and answer engines.
const faqHtml = (heading, items) => `<section class="faq" aria-labelledby="faq-h"><h2 id="faq-h">${esc(heading)}</h2><div class="qa">${items.map(([q, a]) => `<div><h3>${esc(q)}</h3><p>${a}</p></div>`).join('')}</div></section>`;
const faqLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })),
});
const ORG = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'OpenFlareStack',
  url: SITE_URL + '/',
  logo: `${SITE_URL}/apple-touch-icon.png`,
  sameAs: [`https://github.com/${CATALOG_REPO}`],
};
const list = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
const swapsFor = (xs, n = 4) => [...new Set(xs.map((a) => a.replaces).filter(Boolean))].slice(0, n);

// "Instead of X" groups: one landing page per product the apps replace.
const ALTS = (() => {
  const m = new Map();
  for (const a of apps) {
    if (!a.replaces) continue;
    const key = slugify(a.replaces);
    if (!key) continue;
    if (!m.has(key)) m.set(key, { name: a.replaces, slug: key, apps: [] });
    m.get(key).apps.push(a);
  }
  return [...m.values()].sort((x, y) => y.apps.length - x.apps.length || x.name.localeCompare(y.name));
})();
// One app on its own makes a thin page, so only products with two or more alternatives get one;
// the index links single ones straight to the app.
const hasPage = (alt) => alt.apps.length >= 2;
const altPath = (alt) => (hasPage(alt) ? `/alternatives/${alt.slug}/` : appPath(alt.apps[0]));
const altOf = (a) => ALTS.find((x) => x.apps.includes(a));
// Pages for two alternatives stay up (URLs are forever) but only hubs with MIN_HUB_APPS or more are indexed.
const hubIndexable = (alt) => alt.apps.length >= MIN_HUB_APPS;

// ---------- Facts derived from the catalog, for app, hub and category pages ----------
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const isoDay = (s) => String(s || '').slice(0, 10);
const docLink = (url, text = 'Cloudflare docs') => `<a href="${esc(url)}" rel="noopener">${esc(text)}</a>`;
// One line under each binding on an indexable app page: what the Workers Free plan includes.
const freeNote = (x) => {
  const f = FREE_PLAN[x];
  if (!f) return `<br><span class="fp">Free plan: not sure, so check <a href="${PRICING_URL}" rel="noopener">Cloudflare’s pricing</a>.</span>`;
  return `<br><span class="fp fit-${f.fit}">Free plan: ${esc(f.free)}${f.note ? ` ${esc(f.note)}` : ''} ${docLink(f.url, 'Source')}</span>`;
};
function planSummary(a) {
  const b = a.bindings || [];
  if (!b.length) return `It sets up nothing beyond the Worker itself, so only the Workers limits apply.`;
  const fit = planFit(b);
  if (fit === 'yes') return `Everything it sets up is included in Cloudflare’s Workers Free plan, within the daily and monthly limits listed for each one.`;
  if (fit === 'limited') return `It can run on the Workers Free plan, with a catch: ${b.filter((x) => FREE_PLAN[x]?.note).map((x) => esc(FREE_PLAN[x].note)).join(' ')}`;
  return `We couldn’t confirm a free allowance for everything it sets up, so check <a href="${PRICING_URL}" rel="noopener">Cloudflare’s pricing</a>.`;
}
// Commands to create a resource before `wrangler deploy`. Bindings missing here need no separate step.
const CREATE_CMD = { D1: 'npx wrangler d1 create', KV: 'npx wrangler kv namespace create', R2: 'npx wrangler r2 bucket create', Q: 'npx wrangler queues create', Hd: 'npx wrangler hyperdrive create' };
function deploySteps(a) {
  const b = a.bindings || [];
  const names = list(b.map((x) => BINDINGS[x].n));
  const cfg = a.config_file ? `<code>${esc(a.config_file)}</code>` : 'its wrangler config';
  const steps = a.deploy_url
    ? [
      `Press <b>Deploy to Cloudflare</b> at the top of this page. ${a.has_deploy_button ? 'It’s the same button the project’s README uses.' : `The project’s README has no button, so this one points Cloudflare at its ${cfg}.`}`,
      `Sign in to Cloudflare and connect GitHub when asked. Cloudflare copies <code>${esc(a.repo)}</code> into your GitHub account.`,
      b.length ? `Cloudflare creates what it needs in your account: ${esc(names)}.` : 'There are no databases or buckets to create.',
      'Cloudflare builds and deploys it with Workers Builds.',
      'Read the README for anything it needs after the first deploy, then use the update snippet above to pull new versions.',
    ]
    : [
      `Clone it: <code>git clone https://github.com/${esc(a.repo)}.git</code>`,
      b.some((x) => CREATE_CMD[x])
        ? `Create what it uses and put the names or IDs into ${cfg}: ${b.filter((x) => CREATE_CMD[x]).map((x) => `${esc(BINDINGS[x].n)} (<code>${CREATE_CMD[x]}</code>)`).join(', ')}.`
        : `Nothing needs creating by hand${b.length ? `: ${esc(names)} ${b.length === 1 ? 'is' : 'are'} set up from ${cfg} on deploy` : ''}.`,
      'Deploy with <code>npx wrangler deploy</code>, or the deploy script its README gives.',
      'Read the README for settings and secrets it needs.',
    ];
  return `<ol class="dsteps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>`;
}
// "12 use D1 database, 7 KV namespace, ..." for a group of apps.
function usageLine(group) {
  const n = {};
  for (const a of group) for (const x of a.bindings || []) n[x] = (n[x] || 0) + 1;
  return Object.entries(n).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([x, c]) => `${BINDINGS[x].n} (${c})`);
}
// A short, derived intro for a category or hub: how they deploy and what they need on Cloudflare.
function groupFacts(group) {
  const button = group.filter((a) => a.deploy_url).length;
  const fits = { yes: 0, limited: 0, check: 0 };
  for (const a of group) fits[planFit(a.bindings || [])]++;
  const bare = group.filter((a) => !(a.bindings || []).length).length;
  const used = usageLine(group);
  return [
    `${button === group.length ? (group.length === 1 ? 'It deploys' : `All ${group.length} deploy`) : `${button} of ${group.length} deploy`} with a Deploy to Cloudflare button${button < group.length ? `; ${group.length - button} install with Wrangler from the command line` : ''}.`,
    used.length ? `What they set up most often: ${list(used)}.` : '',
    `${fits.yes} only use Cloudflare products included in the Workers Free plan${bare ? ` (${bare} of them set up nothing beyond the Worker)` : ''}${fits.limited ? `, and ${fits.limited} can run on Free with limits (${list(ORDER.filter((x) => FREE_PLAN[x]?.short && group.some((a) => (a.bindings || []).includes(x))).map((x) => FREE_PLAN[x].short))})` : ''}${fits.check ? `, and ${fits.check} need a look at Cloudflare’s pricing` : ''}.`,
  ].filter(Boolean).join(' ');
}

// ---------- Home ----------
function home() {
  const newN = catalog.counts.new || 0;
  const announce = newN
    ? `<button class="announce" id="newPill" type="button"><span class="dot" aria-hidden="true"></span><span><b>${newN} new app${newN === 1 ? '' : 's'}</b> this week</span><span class="go">See them</span></button>`
    : `<a class="announce" href="#catalog" style="text-decoration:none"><span class="dot" aria-hidden="true"></span><span><b>${total} apps</b>, ranked every night</span><span class="go">Browse</span></a>`;
  const seen = new Set();
  const swaps = apps.filter((a) => a.replaces && !seen.has(a.replaces.toLowerCase()) && seen.add(a.replaces.toLowerCase())).slice(0, 5);
  const wall = apps.slice(0, 26);
  const half = Math.ceil(wall.length / 2);
  const track = (list) => list.map((a) => mqCard(a, false)).join('') + list.map((a) => mqCard(a, true)).join('');
  const top = apps.slice(0, TOP_N);
  const cats = [['All', total], ...catalog.categories.map((c) => [c.name, c.count])];
  const exButton = apps.find((a) => a.has_deploy_button && a.config_file && !a.config_file.includes('/'));
  const exConfig = apps.find((a) => !a.has_deploy_button && a.config_file && !a.config_file.includes('/'));
  const famous = swapsFor(apps, 6);
  const HOME_FAQ = [
    // FAQ answers are HTML; `replaces` comes from LLM output, so escape it like every other catalog string.
    ['What is OpenFlareStack?', `A free catalog of ${total} open-source apps you can run on your own Cloudflare account, such as self-hosted alternatives to ${list(famous.slice(0, 4).map(esc))}. A GitHub Action finds new apps every night and ranks them by stars and recent commits.`],
    ['How do I self-host an app on Cloudflare?', 'Open an app and press Deploy to Cloudflare. Cloudflare copies the repository into your GitHub account, creates the databases and storage it needs (like D1, KV or R2) and deploys it to Workers. Apps without a Deploy button have install steps in their README.'],
    ['Do I need a server?', 'No. The apps run on Cloudflare Workers, so there is no server, container or VPS to look after. Your data stays in your own Cloudflare account.'],
    ['Is it free?', 'The apps are open source and free to use. Many small apps fit inside Cloudflare’s free plan. Busy apps can need a paid Workers plan, so check the app’s README and Cloudflare’s current pricing.'],
    ['How do I keep a deployed app up to date?', 'The Deploy button makes a copy, not a fork, so updates are not automatic. Every app page has a three-line snippet that pulls the latest version from the original repository and redeploys it.'],
    ['How are apps ranked?', 'By GitHub stars, how recently the code changed, and whether there is a published release. Forks, archived projects, repos without an open-source licence and starter templates are left out.'],
    ['How do I get my app listed?', 'Use the checker below. It runs the same checks as the nightly scan, and if your repo passes it opens a pre-filled GitHub issue. Apps with a Deploy to Cloudflare button in their README are found automatically.'],
    ['Is OpenFlareStack part of Cloudflare?', 'No. It is an independent project. Every app belongs to its authors and installs from their own repository.'],
  ];

  const body = `<main id="top">
  <section class="hero" aria-labelledby="h1">
    <div class="hero-bg" aria-hidden="true"></div>
    <div class="wrap hero-inner">
      ${announce}
      <h1 id="h1">Stop renting software. <span class="l2">Run it on your own Cloudflare.</span></h1>
      <p class="lede">${total} open-source, self-hosted apps for Cloudflare Workers: booking pages, analytics, email, password vaults and more, ranked every night. Deploy in one click and keep your data in your own account.</p>
      <div class="search" role="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <label for="q" class="vh">Search apps</label>
        <input id="q" type="search" autocomplete="off" placeholder="Search apps, or the tool you want to replace" role="combobox" aria-expanded="false" aria-controls="suggest" aria-autocomplete="list">
        <span class="kbd" aria-hidden="true">/</span>
        <div class="suggest" id="suggest" role="listbox" aria-label="Matching apps" hidden></div>
      </div>
      ${swaps.length ? `<div class="swaps" id="swaps"><span>Popular swaps</span>${swaps.map((a) => `<button class="swap-chip" type="button" data-q="${esc(a.replaces)}"><s>${esc(a.replaces)}</s>${ICONS.arrow}<b>${esc(a.name)}</b></button>`).join('')}</div>` : ''}
    </div>
    <div class="wall" aria-label="Some of the apps in the catalog">
      <div class="marquee"><div class="mq-track">${track(wall.slice(0, half))}</div></div>
      <div class="marquee"><div class="mq-track rev">${track(wall.slice(half))}</div></div>
      <p class="wall-cap wrap">Every card is a real open-source project. Tap one to see what it sets up.</p>
    </div>
  </section>

  <div class="wrap">
    <section class="catalog" id="catalog" aria-labelledby="cath">
      <aside class="side" aria-label="Filter by category">
        <h2>Categories</h2>
        <ul class="cats" id="cats">${cats.map(([c, n], i) => `<li><button class="cat" type="button" data-cat="${esc(c)}" aria-pressed="${i === 0}"><span>${c === 'All' ? 'All apps' : esc(c)}</span><span class="n">${n}</span></button></li>`).join('')}</ul>
        <div class="legend-mini">
          <p>Coloured tiles show what an app sets up in your Cloudflare account.</p>
          <ul>${GROUPS.map((g) => `<li>${tile(g.k[0])}<span>${g.n}</span></li>`).join('')}</ul>
        </div>
      </aside>
      <div style="min-width:0">
        <div class="bar">
          <div class="bar-title">
            <h2 id="cath">Top ${Math.min(TOP_N, total)}</h2>
            <p>Ranked by stars and recent commits. Rebuilt every night.</p>
          </div>
          <div class="controls">
            <button class="toggle" id="fNew" type="button" aria-pressed="false">New this week</button>
            <div class="select">
              <label for="sort" class="vh">Sort apps</label>
              <select id="sort">
                <option value="rank">Sort by rank</option>
                <option value="stars">Most stars</option>
                <option value="upd">Recently updated</option>
              </select>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </div>
            <div class="seg" role="group" aria-label="Layout">
              <button type="button" id="vRows" aria-pressed="true" aria-label="Show as list"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
              <button type="button" id="vTiles" aria-pressed="false" aria-label="Show as grid"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg></button>
            </div>
          </div>
        </div>
        <div class="status" id="status" aria-live="polite"><span>Showing <b>${top.length}</b> of ${total} apps</span><span>Updated ${built}</span></div>
        <div id="listWrap" class="view-rows"><ol class="list" id="list">${top.map((a) => row(a, now)).join('')}</ol></div>
        <div class="more" id="more"${total > TOP_N ? '' : ' hidden'}><button class="btn" type="button" id="showAll">Show all ${total} apps</button></div>
      </div>
    </section>
  </div>

  <section class="band band-tight" id="how" aria-labelledby="howh">
    <div class="wrap">
      <div class="band-head">
        <h2 id="howh">How apps get on the list</h2>
        <p>No hand-picking and no paid spots. A GitHub Action rebuilds the list every night.</p>
      </div>
      <ol class="steps">
        <li><span class="idx">1</span><h3>Found</h3><p>We search every public README on GitHub for a Deploy to Cloudflare button, and add hand-picked apps and submissions.</p></li>
        <li><span class="idx">2</span><h3>Checked</h3><p>Forks, archived repos, Deploy-button copies, stale projects and anything without an open licence drop out.</p></li>
        <li><span class="idx">3</span><h3>Read</h3><p>We read the README and wrangler config, keep finished apps (not starters or demos) and turn each binding into a tile.</p></li>
        <li><span class="idx">4</span><h3>Ranked</h3><p>Stars, recent commits and releases set the order. Stars and dates refresh every night.</p></li>
      </ol>
      <div class="legend">
        <p>The tiles show what an app creates in your Cloudflare account:</p>
        <ul>${GROUPS.map((g) => `<li title="${esc(g.d)}"><span class="tiles">${tiles(g.k)}</span>${g.n}</li>`).join('')}</ul>
      </div>
    </div>
  </section>

  <div class="band"><div class="wrap">${faqHtml('Questions people ask', HOME_FAQ)}</div></div>

  <section class="band band-tight" id="submit" aria-labelledby="subh">
    <div class="wrap">
      <div class="submit-head">
        <div class="band-head">
          <h2 id="subh">Submit your repo</h2>
          <p>Paste a GitHub link and we check it right here, in the same order the nightly scan does. If it passes you'll see your listing before you send it.</p>
        </div>
      </div>
      <ol class="reqs">
        <li><span class="idx">1</span><b>A public repository</b><p>Not a fork and not archived.</p></li>
        <li><span class="idx">2</span><b>A README at the root <span class="pill pend">Required</span></b><p>It's the first thing we read. No README means no listing.</p></li>
        <li><span class="idx">3</span><b>A Deploy to Cloudflare button, or a wrangler config</b><p>We look for the button in your README first. If it isn't there we read <code>wrangler.jsonc</code>, <code>wrangler.json</code> or <code>wrangler.toml</code> from the root and build the Deploy link for you.</p></li>
        <li><span class="idx">4</span><b>An open-source licence</b><p>MIT, Apache, GPL and the like, so people know they're allowed to run it.</p></li>
      </ol>
      <div class="checker">
        <div class="checker-head">
          <h3>Check a repository</h3>
          <p>Nothing is submitted until you press Submit at the end.</p>
        </div>
        <form id="checkForm" novalidate>
          <div class="field">
            <label for="repoUrl">GitHub repository link</label>
            <input id="repoUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://github.com/owner/repo" aria-describedby="repoErr">
            <p class="err" id="repoErr" aria-live="polite" hidden></p>
          </div>
          <div class="form-side">
            <label class="confirm" for="hasReadme"><input id="hasReadme" type="checkbox"><span>My repository has a README at the root. We read it first, so the check stops without one.</span></label>
            <p class="err" id="readmeErr" aria-live="polite" hidden></p>
          </div>
          <button class="btn primary" id="checkBtn" type="submit">Check repository</button>
        </form>
        ${exButton || exConfig ? `<div class="examples"><span>Or try a listed app:</span>${[[exButton, 'Has a Deploy button'], [exConfig, 'Wrangler config only']].filter(([a]) => a).map(([a, l]) => `<button class="ex" type="button" data-ex="${esc(a.repo)}">${l}</button>`).join('')}</div>` : ''}
        <ol class="clog" id="clog"></ol>
        <p class="source" id="source" hidden></p>
        <div class="verdict" id="verdict" hidden></div>
      </div>
    </div>
  </section>
</main>`;

  write('index.html', layout({
    title: 'OpenFlareStack: self-hosted open-source apps for Cloudflare',
    description: `${total} open-source apps you can deploy to your own Cloudflare account in one click. Self-hosted alternatives to ${list(famous.slice(0, 3))} and more.`,
    path: '/',
    page: 'home',
    body,
    markdown: '/llms.txt',
    jsonld: [ORG, {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'OpenFlareStack',
      url: SITE_URL + '/',
      description: 'A catalog of open-source apps that deploy to your own Cloudflare account.',
      publisher: { '@type': 'Organization', name: 'OpenFlareStack', url: SITE_URL + '/' },
    }, faqLd(HOME_FAQ), {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Top open-source apps for Cloudflare',
      itemListOrder: 'https://schema.org/ItemListOrderAscending',
      numberOfItems: top.length,
      itemListElement: top.map((a) => ({ '@type': 'ListItem', position: a.rank, url: SITE_URL + appPath(a), name: a.name })),
    }],
  }));
}

// ---------- App pages ----------
function appTitle(a) {
  return a.replaces
    ? `${a.name}: self-hosted ${a.replaces} alternative on Cloudflare`
    : `${a.name}: open-source ${lower(a.category)} app for Cloudflare`;
}

function appPage(a) {
  // Pages forced out by overrides.json (scripts/lib/quality.js) stay exactly as they were, only with noindex.
  const rich = a.indexable;
  const d = appDetail(a, total, { now, headingTag: 'h1', idPrefix: 'page', bindingNote: rich ? freeNote : null });
  const related = rich ? similarApps(a, apps) : apps.filter((x) => x.category === a.category && x.repo !== a.repo).slice(0, 6);
  const trail = [['Catalog', '/'], [a.category, catPath(a.category)], [a.name, null]];
  const description = `${a.description.replace(/\.?$/, '.')} Open source (${a.license}). ${a.deploy_url ? 'Deploy it to your own Cloudflare account in one click.' : 'Install it on your own Cloudflare account.'}`;
  const b = a.bindings || [];
  const alt = altOf(a);
  const fit = planFit(b);
  const freeAnswer = rich
    ? (fit === 'yes' ? 'Everything it sets up is included in Cloudflare’s Workers Free plan, up to the limits on this page.' : fit === 'limited' ? 'It can run on Cloudflare’s Workers Free plan, with the limits noted on this page.' : `Check <a href="${PRICING_URL}" rel="noopener">Cloudflare’s pricing</a> for what it sets up.`)
    : 'Running it uses your own Cloudflare account, and small setups usually fit in the free plan.';
  const faq = [
    [`What is ${a.name}?`, `${esc(a.description.replace(/\.?$/, '.'))}${a.replaces ? ` It’s an open-source, self-hosted alternative to ${esc(a.replaces)}.` : ''} It runs on Cloudflare Workers in your own account.`],
    [`What does ${a.name} set up in my Cloudflare account?`, b.length ? `${esc(list(b.map((x) => BINDINGS[x].n)))}. They are created in your account, so the data stays yours.` : 'We didn’t find any bindings in its wrangler config, so it may be a plain Worker. Check its README for setup steps.'],
    [`How do I deploy ${a.name}?`, a.deploy_url ? 'Press Deploy to Cloudflare. Cloudflare copies the repository into your GitHub account, creates what it needs and deploys it with Workers Builds.' : `It installs from the command line. Follow the steps in the <a href="https://github.com/${esc(a.repo)}#readme" rel="noopener">${esc(a.repo)} README</a>.`],
    [`Is ${a.name} free and open source?`, `Yes. It’s published under the ${esc(a.license)} licence. ${freeAnswer}`],
    [`How do I update ${a.name}?`, `Pull from the original repository and redeploy: add <code>https://github.com/${esc(a.repo)}.git</code> as an upstream remote, run <code>git pull upstream ${esc(a.default_branch || 'main')}</code>, then <code>npx wrangler deploy</code>.`],
  ];
  const lic = licenceLine(a.license);
  const days = daysSince(a.pushed_at, now);
  // Sections only indexable pages get: built from the catalog and cloudflare-free.js, nothing invented.
  const extra = rich ? `<section class="xsec" aria-labelledby="cf-h"><h2 id="cf-h">What it uses on Cloudflare</h2>`
      + `<p>${planSummary(a)}</p>`
      + `<p class="small">Every app here runs as a Worker. Workers Free plan: ${esc(WORKER.free)} ${docLink(WORKER.url, 'Source')}. Limits are from Cloudflare’s pricing pages, checked ${CHECKED}; whether an app stays inside them depends on how much you use it.</p></section>`
    + `<section class="xsec" aria-labelledby="dep-h"><h2 id="dep-h">How to deploy ${esc(a.name)}</h2>${deploySteps(a)}</section>`
    + `<section class="xsec" aria-labelledby="lic-h"><h2 id="lic-h">Licence and activity</h2>`
      + `<p><b>${esc(a.license)}</b>${lic ? `: ${esc(lic)}` : '. Read the licence file in the repository for what it allows.'}</p>`
      + `<p>Last commit ${ago(days)} (${esc(isoDay(a.pushed_at))})${a.latest_release ? `, latest release ${esc(a.latest_release.tag)}${a.latest_release.published_at ? ` on ${esc(isoDay(a.latest_release.published_at))}` : ''}` : ', no published releases'}. ${(a.stars || 0).toLocaleString('en-GB')} stars on GitHub. Listed on OpenFlareStack since ${esc(isoDay(a.first_seen))}, ranked ${a.rank} of ${total} overall and ${a.category_rank} in ${esc(a.category)}.</p></section>`
    : '';
  const relatedBox = rich
    ? `<h2>Similar apps</h2>${related.length ? `<ul class="related similar">${related.map((x) => `<li><a href="${appPath(x)}">${avatar(x, 'av-sm')}<b>${esc(x.name)}</b><small>${x.replaces ? `Instead of ${esc(x.replaces)}` : esc(x.category)}</small></a></li>`).join('')}</ul>` : '<p>None that meet our bar yet.</p>'}`
    : `<h2>More ${esc(lower(a.category))} apps</h2>${related.length ? `<ul class="related">${related.map((x) => `<li><a href="${appPath(x)}">${avatar(x, 'av-sm')}<b>${esc(x.name)}</b><small>${x.replaces ? `Instead of ${esc(x.replaces)}` : esc(x.repo)}</small></a></li>`).join('')}</ul>` : '<p>This is the only one so far.</p>'}`;
  const body = `<main class="wrap page">
  ${crumbs(trail)}
  <div class="app-page">
    <article class="app-card">
      <div class="sheet-head">${d.head}</div>
      <div class="sheet-body">${d.body}${extra}</div>
    </article>
    <aside>
      <div class="aside-box">
        ${relatedBox}
        <p style="margin-top:.7rem"><a href="${catPath(a.category)}">See all ${esc(a.category)} apps</a></p>
      </div>
      ${alt && alt.apps.length > 1 ? `<div class="aside-box"><h2>Other ${esc(alt.name)} alternatives</h2><p>${alt.apps.length} apps in the catalog replace ${esc(alt.name)}. <a href="${altPath(alt)}">Compare them</a>.</p></div>` : ''}
      <div class="aside-box">
        <h2>About this listing</h2>
        <p>Found by OpenFlareStack's nightly scan and ranked by stars and recent commits. The code, licence and support all come from <a href="https://github.com/${esc(a.repo)}" rel="noopener">${esc(a.repo)}</a>.</p>
      </div>
    </aside>
  </div>
  ${faqHtml(`${a.name} questions`, faq)}
</main>`;
  write(`apps/${a.slug}/index.html`, layout({
    title: appTitle(a),
    description,
    path: appPath(a),
    body,
    noindex: !a.indexable,
    markdown: `/apps/${a.slug}.md`,
    jsonld: [faqLd(faq), {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: a.name,
      description: a.description,
      url: SITE_URL + appPath(a),
      applicationCategory: a.category === 'Developer tools' ? 'DeveloperApplication' : 'BusinessApplication',
      operatingSystem: 'Cloudflare Workers',
      license: a.license ? `https://spdx.org/licenses/${a.license}.html` : undefined,
      codeRepository: `https://github.com/${a.repo}`,
      image: a.owner?.avatar_url || undefined,
      author: { '@type': 'Person', name: a.owner?.login || a.repo.split('/')[0], url: `https://github.com/${a.repo.split('/')[0]}` },
      dateModified: a.pushed_at,
      softwareVersion: a.latest_release?.tag || undefined,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    }, crumbsLd(trail)],
  }));
}

// ---------- Category pages ----------
function categoryPage(c) {
  const list = apps.filter((a) => a.category === c.name);
  const trail = [['Catalog', '/'], [c.name, null]];
  const swaps = [...new Set(list.map((a) => a.replaces).filter(Boolean))].slice(0, 4);
  // Indexable "alternatives to X" hubs with at least one app in this category.
  const hubs = ALTS.filter((x) => hubIndexable(x) && x.apps.some((a) => a.category === c.name));
  const lede = `${CATEGORY_INFO[c.name] ? CATEGORY_INFO[c.name] + ' ' : ''}${list.length} open-source app${list.length === 1 ? '' : 's'} you can run on your own Cloudflare account${swaps.length ? `, including alternatives to ${swaps.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : ''}. Ranked by stars and recent commits, rebuilt every night.`;
  const body = `<main class="wrap page">
  ${crumbs(trail)}
  <div class="page-head">
    <h1>Self-hosted ${esc(lower(c.name))} apps for Cloudflare</h1>
    <p>${esc(lede)}</p>
  </div>
  <nav class="chips" aria-label="Other categories">${catalog.categories.map((x) => `<a class="cat"${x.name === c.name ? ' aria-current="page" aria-pressed="true"' : ''} href="${catPath(x.name)}"><span>${esc(x.name)}</span><span class="n">${x.count}</span></a>`).join('')}</nav>
  <div class="view-rows"><ol class="list">${list.map((a) => row(a, now)).join('')}</ol></div>
  <section class="prose xsec" aria-labelledby="cf-h"><h2 id="cf-h">What these apps need on Cloudflare</h2><p>${esc(groupFacts(list))}</p>${hubs.length ? `<p>Compare: ${hubs.map((x) => `<a href="${altPath(x)}">${esc(x.name)} alternatives</a> (${x.apps.length})`).join(', ')}.</p>` : ''}<p class="small">Free-plan limits from Cloudflare’s pricing pages, checked ${CHECKED}. Each app page lists them.</p></section>
</main>`;
  write(`category/${c.slug}/index.html`, layout({
    title: `Self-hosted ${lower(c.name)} apps for Cloudflare`,
    // The lede leads with the category blurb; for search results put the count and the products first.
    description: `${list.length} open-source ${lower(c.name)} app${list.length === 1 ? '' : 's'} you can run on your own Cloudflare account${swaps.length ? `, including alternatives to ${swaps.slice(0, 2).join(' and ')}` : ''}. ${CATEGORY_INFO[c.name] || ''}`,
    path: catPath(c.name),
    body,
    markdown: `/category/${c.slug}.md`,
    jsonld: [crumbsLd(trail), {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Self-hosted ${c.name} apps for Cloudflare`,
      numberOfItems: list.length,
      itemListElement: list.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE_URL + appPath(a), name: a.name })),
    }],
  }));
}

// ---------- "X alternatives" pages ----------
function alternativePage(alt) {
  const trail = [['Catalog', '/'], ['Alternatives', '/alternatives/'], [`${alt.name} alternatives`, null]];
  const best = alt.apps[0];
  const n = alt.apps.length;
  const lede = `${n} open-source, self-hosted ${alt.name} alternative${n === 1 ? '' : 's'} you can deploy to your own Cloudflare account. No subscription, no seat limits, and your data stays in your account.`;
  const freeN = alt.apps.filter((a) => planFit(a.bindings || []) === 'yes').length;
  const faq = [
    [`What is the best open-source ${alt.name} alternative on Cloudflare?`, `${esc(best.name)} ranks highest right now, with ${k(best.stars)} GitHub stars and its last commit ${ago(daysSince(best.pushed_at, now))}. ${esc(best.description)}`],
    [`Can I self-host a ${alt.name} alternative for free?`, `Yes. ${n === 1 ? 'This app is' : 'These apps are'} open source, and ${n === 1 ? 'it runs' : 'they run'} on Cloudflare Workers in your own account. ${freeN === n ? (n === 1 ? 'It only uses' : `All ${n} only use`) : `${freeN} of ${n} only use`} Cloudflare products included in the Workers Free plan, up to its daily limits.`],
    ['How do I install one?', 'Open the app and press Deploy to Cloudflare, or follow the install steps in its README. Cloudflare creates the databases and storage it needs in your account.'],
  ];
  const body = `<main class="wrap page">
  ${crumbs(trail)}
  <div class="page-head">
    <h1>Self-hosted ${esc(alt.name)} alternatives on Cloudflare</h1>
    <p>${esc(lede)}</p>
  </div>
  <div class="view-rows"><ol class="list">${alt.apps.map((a) => row(a, now)).join('')}</ol></div>
  <section class="xsec" aria-labelledby="cmp-h">
    <h2 id="cmp-h">${esc(alt.name)} alternatives compared</h2>
    <p class="cmp-lede">${esc(groupFacts(alt.apps))}</p>
    <div class="cmp-wrap"><table class="cmp">
      <thead><tr><th scope="col">App</th><th scope="col">Sets up on Cloudflare</th><th scope="col">Workers Free plan</th><th scope="col">Install</th><th scope="col">Licence</th><th scope="col">Last commit</th></tr></thead>
      <tbody>${alt.apps.map((a) => `<tr><th scope="row"><a href="${appPath(a)}">${esc(a.name)}</a></th><td>${(a.bindings || []).length ? esc(list((a.bindings || []).map((x) => BINDINGS[x].n))) : 'Nothing beyond the Worker'}</td><td>${FIT_LABEL[planFit(a.bindings || [])]}</td><td>${a.deploy_url ? 'Deploy button' : 'Wrangler CLI'}</td><td>${esc(a.license)}</td><td>${esc(isoDay(a.pushed_at))}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="small">Free-plan limits from Cloudflare’s pricing pages, checked ${CHECKED}; each app page lists them. Whether an app stays inside them depends on how much you use it.</p>
  </section>
  ${faqHtml(`${alt.name} alternative questions`, faq)}
</main>`;
  write(`alternatives/${alt.slug}/index.html`, layout({
    title: `Open-source ${alt.name} alternatives you can self-host on Cloudflare`,
    description: lede,
    path: altPath(alt),
    body,
    noindex: !hubIndexable(alt),
    markdown: `/alternatives/${alt.slug}.md`,
    jsonld: [crumbsLd(trail), faqLd(faq), {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Self-hosted ${alt.name} alternatives on Cloudflare`,
      numberOfItems: n,
      itemListElement: alt.apps.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE_URL + appPath(a), name: a.name })),
    }],
  }));
}

function alternativesIndex() {
  const trail = [['Catalog', '/'], ['Alternatives', null]];
  const body = `<main class="wrap page">
  ${crumbs(trail)}
  <div class="page-head">
    <h1>Self-hosted alternatives to the tools you pay for</h1>
    <p>Open-source apps that replace ${ALTS.length} paid products, and run on your own Cloudflare account. Pick the tool you want to stop renting.</p>
  </div>
  <ul class="alt-grid">${ALTS.map((x) => `<li><a href="${altPath(x)}"><s>${esc(x.name)}</s><span>${x.apps.length} alternative${x.apps.length === 1 ? '' : 's'}: ${esc(list(x.apps.slice(0, 3).map((a) => a.name)))}</span></a></li>`).join('')}</ul>
</main>`;
  write('alternatives/index.html', layout({
    title: 'Self-hosted alternatives to paid software, on Cloudflare',
    description: `Open-source alternatives to ${list(ALTS.slice(0, 5).map((x) => x.name))} and ${Math.max(0, ALTS.length - 5)} more paid tools, deployable to your own Cloudflare account.`,
    path: '/alternatives/',
    body,
    jsonld: [crumbsLd(trail)],
  }));
}

// ---------- Machine-readable copies for LLMs and answer engines (llmstxt.org) ----------
function appMarkdown(a) {
  const b = a.bindings || [];
  return [
    `# ${a.name}`,
    '',
    `> ${a.description}`,
    '',
    `- Category: ${a.category}`,
    a.replaces ? `- Self-hosted alternative to: ${a.replaces}` : null,
    `- Repository: https://github.com/${a.repo}`,
    `- Licence: ${a.license}`,
    `- GitHub stars: ${a.stars}`,
    `- Last commit: ${String(a.pushed_at).slice(0, 10)}`,
    a.latest_release ? `- Latest release: ${a.latest_release.tag}` : null,
    `- Rank: ${a.rank} of ${total} on OpenFlareStack`,
    `- Cloudflare resources it creates: ${b.length ? b.map((x) => BINDINGS[x].n).join(', ') : 'none found in its wrangler config'}`,
    a.deploy_url ? `- Deploy: ${a.deploy_url}` : `- Install: see https://github.com/${a.repo}#readme`,
    `- Page: ${SITE_URL}${appPath(a)}`,
    '',
    '## Keeping it up to date',
    '',
    '```bash',
    `git remote add upstream https://github.com/${a.repo}.git`,
    `git pull upstream ${a.default_branch || 'main'}`,
    'npx wrangler deploy',
    '```',
    '',
  ].filter((x) => x != null).join('\n');
}

function llmsFiles() {
  const line = (a) => `- [${a.name}](${SITE_URL}/apps/${a.slug}.md): ${a.description}${a.replaces ? ` Replaces ${a.replaces}.` : ''}`;
  const head = [
    '# OpenFlareStack',
    '',
    `> A free, independent catalog of ${total} open-source apps that deploy to your own Cloudflare account (Cloudflare Workers), discovered from GitHub and ranked every night by stars and recent commits. Updated ${built}.`,
    '',
    'Every app listed is open source, not a fork, not archived, and has a commit in the last 12 months. Most have a "Deploy to Cloudflare" button that copies the repository into the user’s GitHub account, creates the D1 databases, KV namespaces, R2 buckets and other resources it needs, and deploys it with Workers Builds. OpenFlareStack never hosts the apps’ code; it links to each author’s repository. It is not affiliated with Cloudflare, Inc.',
    '',
  ];
  const llms = [...head,
    '## Categories', '',
    ...catalog.categories.map((c) => `- [${c.name}](${SITE_URL}/category/${c.slug}.md): ${c.count} apps. ${CATEGORY_INFO[c.name] || ''}`), '',
    '## Self-hosted alternatives', '',
    ...ALTS.map((x) => `- [${x.name} alternative${hasPage(x) ? 's' : ''}](${SITE_URL}${hasPage(x) ? `/alternatives/${x.slug}.md` : `/apps/${x.apps[0].slug}.md`}): ${list(x.apps.slice(0, 3).map((a) => a.name))}`), '',
    '## Top apps', '',
    ...apps.slice(0, 50).map(line), '',
    '## API', '',
    'A free, read-only static JSON API, rebuilt nightly, no key needed, CORS open.', '',
    `- [API docs](${SITE_URL}/api/): endpoints and fields`,
    `- [All apps](${SITE_URL}/api/v1/apps.json): every listed app, ranked`,
    `- [One app](${SITE_URL}/api/v1/apps/sink.json): /api/v1/apps/<slug>.json`,
    `- [Categories](${SITE_URL}/api/v1/categories.json): and /api/v1/categories/<slug>.json`,
    `- [Alternatives](${SITE_URL}/api/v1/alternatives.json): and /api/v1/alternatives/<slug>.json`, '',
    '## Optional', '',
    `- [Full catalog](${SITE_URL}/llms-full.txt): every app with its category, licence, stars and Cloudflare resources`,
    `- [Catalog data (JSON)](${SITE_URL}/catalog.json): the raw catalog file, rebuilt nightly`,
    `- [Source code](https://github.com/${CATALOG_REPO}): how apps are discovered, filtered and ranked`,
    '',
  ];
  write('llms.txt', llms.join('\n'));
  const full = [...head, ...catalog.categories.flatMap((c) => [`## ${c.name}`, '', ...apps.filter((a) => a.category === c.name).map((a) =>
    `### ${a.name}\n\n${a.description}${a.replaces ? ` Self-hosted alternative to ${a.replaces}.` : ''}\n\n- Repository: https://github.com/${a.repo} (${a.license}, ${a.stars} stars, last commit ${String(a.pushed_at).slice(0, 10)})\n- Creates: ${(a.bindings || []).map((x) => BINDINGS[x].n).join(', ') || 'no bindings found'}\n- ${a.deploy_url ? `Deploy: ${a.deploy_url}` : 'Install with the CLI, see the README'}\n- Page: ${SITE_URL}${appPath(a)}\n`), ''])];
  write('llms-full.txt', full.join('\n'));
  for (const a of apps) write(`apps/${a.slug}.md`, appMarkdown(a));
  for (const c of catalog.categories) {
    write(`category/${c.slug}.md`, listMarkdown(`Self-hosted ${lower(c.name)} apps for Cloudflare`, `${CATEGORY_INFO[c.name] || ''} ${c.count} open-source apps you can deploy to your own Cloudflare account, ranked by stars and recent commits.`, apps.filter((a) => a.category === c.name), `${SITE_URL}${catPath(c.name)}`));
  }
  for (const x of ALTS.filter(hasPage)) {
    write(`alternatives/${x.slug}.md`, listMarkdown(`Self-hosted ${x.name} alternatives on Cloudflare`, `${x.apps.length} open-source apps that replace ${x.name} and run on your own Cloudflare account.`, x.apps, `${SITE_URL}${altPath(x)}`));
  }
}

// Markdown for a category or alternatives page: a ranked list an LLM can read in one go.
function listMarkdown(title, intro, list, pageUrl) {
  return [
    `# ${title}`, '', `> ${intro.trim()}`, '', `Page: ${pageUrl}. Updated ${built}.`, '',
    ...list.flatMap((a, i) => [
      `## ${i + 1}. ${a.name}`, '',
      `${a.description}${a.replaces ? ` Self-hosted alternative to ${a.replaces}.` : ''}`, '',
      `- Repository: https://github.com/${a.repo} (${a.license}, ${a.stars} stars, last commit ${String(a.pushed_at).slice(0, 10)})`,
      `- Creates: ${(a.bindings || []).map((x) => BINDINGS[x].n).join(', ') || 'no bindings found'}`,
      `- ${a.deploy_url ? `Deploy: ${a.deploy_url}` : `Install: see https://github.com/${a.repo}#readme`}`,
      `- Details: ${SITE_URL}/apps/${a.slug}.md`, '',
    ]),
  ].join('\n');
}

// ---------- Static JSON API (/api/v1) ----------
// Plain files, rebuilt with the site: free, cached, no server code. Field names are stable.
const apiLean = (a) => ({
  slug: a.slug, name: a.name, repo: a.repo, description: a.description, category: a.category,
  replaces: a.replaces, rank: a.rank, category_rank: a.category_rank, stars: a.stars, license: a.license,
  bindings: a.bindings || [], deploy_url: a.deploy_url, pushed_at: a.pushed_at, is_new: a.is_new, indexable: a.indexable,
  url: SITE_URL + appPath(a), markdown: `${SITE_URL}/apps/${a.slug}.md`, api: `${SITE_URL}/api/v1/apps/${a.slug}.json`,
});
const apiFull = (a) => ({
  ...apiLean(a),
  owner: a.owner ? { login: a.owner.login } : null,
  bindings_detail: (a.bindings || []).map((x) => ({ code: x, name: BINDINGS[x].n, description: BINDINGS[x].d })),
  has_deploy_button: a.has_deploy_button, config_file: a.config_file, default_branch: a.default_branch,
  homepage: a.homepage, latest_release: a.latest_release, first_seen: a.first_seen, score: a.score, source: a.source,
  github: `https://github.com/${a.repo}`,
  update_commands: [`git remote add upstream https://github.com/${a.repo}.git`, `git pull upstream ${a.default_branch || 'main'}`, 'npx wrangler deploy'],
});
function apiFiles() {
  const meta = { generated_at: catalog.generated_at, docs: `${SITE_URL}/api/` };
  const cats = catalog.categories.map((c) => ({ name: c.name, slug: c.slug, description: CATEGORY_INFO[c.name] || null, count: c.count, url: SITE_URL + catPath(c.name), api: `${SITE_URL}/api/v1/categories/${c.slug}.json` }));
  const alts = ALTS.map((x) => ({ name: x.name, slug: x.slug, count: x.apps.length, apps: x.apps.map((a) => a.slug), url: SITE_URL + altPath(x), api: `${SITE_URL}/api/v1/alternatives/${x.slug}.json` }));
  const json = (path, v) => write(path, JSON.stringify(v));
  json('api/v1/index.json', { ...meta, name: 'OpenFlareStack API', version: 1, counts: { apps: total, categories: cats.length, alternatives: alts.length },
    endpoints: { apps: `${SITE_URL}/api/v1/apps.json`, app: `${SITE_URL}/api/v1/apps/{slug}.json`, categories: `${SITE_URL}/api/v1/categories.json`, category: `${SITE_URL}/api/v1/categories/{slug}.json`, alternatives: `${SITE_URL}/api/v1/alternatives.json`, alternative: `${SITE_URL}/api/v1/alternatives/{slug}.json` } });
  json('api/v1/apps.json', { ...meta, count: total, apps: apps.map(apiLean) });
  for (const a of apps) json(`api/v1/apps/${a.slug}.json`, { ...meta, app: apiFull(a) });
  json('api/v1/categories.json', { ...meta, count: cats.length, categories: cats });
  for (const c of cats) json(`api/v1/categories/${c.slug}.json`, { ...meta, category: c, apps: apps.filter((a) => a.category === c.name).map(apiLean) });
  json('api/v1/alternatives.json', { ...meta, count: alts.length, alternatives: alts });
  for (const x of ALTS) json(`api/v1/alternatives/${x.slug}.json`, { ...meta, alternative: { name: x.name, slug: x.slug, count: x.apps.length }, apps: x.apps.map(apiLean) });
}

function apiDocs() {
  const trail = [['Catalog', '/'], ['API', null]];
  const ex = apps.find((a) => a.slug === 'sink') || apps[0];
  const rows = [
    ['/api/v1/index.json', 'What’s available, counts and endpoint templates.'],
    ['/api/v1/apps.json', `All ${total} listed apps, ranked.`],
    [`/api/v1/apps/{slug}.json`, `One app with bindings explained, release, update commands. Example: <a href="/api/v1/apps/${ex.slug}.json">/api/v1/apps/${ex.slug}.json</a>`],
    ['/api/v1/categories.json', 'Categories with descriptions and counts.'],
    ['/api/v1/categories/{slug}.json', 'One category and its apps. Example: <a href="/api/v1/categories/email.json">/api/v1/categories/email.json</a>'],
    ['/api/v1/alternatives.json', 'Paid products and the apps that replace them.'],
    ['/api/v1/alternatives/{slug}.json', 'Alternatives to one product. Example: <a href="/api/v1/alternatives/bitly.json">/api/v1/alternatives/bitly.json</a>'],
  ];
  const md = [
    ['/llms.txt', 'Overview for language models, in the llmstxt.org format.'],
    ['/llms-full.txt', 'The whole catalog as one Markdown file.'],
    ['/apps/{slug}.md', `Any app page as Markdown. Example: <a href="/apps/${ex.slug}.md">/apps/${ex.slug}.md</a>`],
    ['/category/{slug}.md', 'Any category as Markdown.'],
    ['/alternatives/{slug}.md', 'Any alternatives page as Markdown.'],
  ];
  const table = (rs) => `<div class="api-table">${rs.map(([p, d]) => `<div><code>${esc(p)}</code><p>${d}</p></div>`).join('')}</div>`;
  const body = `<main class="wrap page">
  ${crumbs(trail)}
  <div class="page-head"><h1>API and AI access</h1><p>Everything on OpenFlareStack is also available as JSON and Markdown. It’s free and read-only, needs no key, works from any website (CORS is open) and is rebuilt every night.</p></div>
  <div class="prose api-docs">
    <h2>JSON API</h2>
    ${table(rows)}
    <pre>curl ${SITE_URL}/api/v1/apps/${ex.slug}.json</pre>
    <h2>For language models</h2>
    ${table(md)}
    <h2>Good to know</h2>
    <p>Files are static and cached for an hour, so there are no rate limits to worry about. Fields may be added; existing ones won’t change within v1. Slugs never change once an app is listed. Each app’s code, licence and support belong to its own repository.</p>
  </div>
</main>`;
  write('api/index.html', layout({ title: 'OpenFlareStack API: open-source Cloudflare apps as JSON and Markdown', description: `A free, read-only JSON API and Markdown files for ${total} open-source apps that run on Cloudflare. No key, open CORS, rebuilt nightly.`, path: '/api/', body, markdown: '/llms.txt', jsonld: [crumbsLd(trail)] }));
}

// ---------- Credits ----------
function credits() {
  const notice = readFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  const mit = notice.split('```')[1]?.trim() || '';
  const authors = new Set(apps.map((a) => a.repo.split('/')[0].toLowerCase())).size;
  const card = (title, body) => `<section class="credit"><h2>${title}</h2>${body}</section>`;
  const body = `<main class="wrap page">
  ${crumbs([['Catalog', '/'], ['Credits', null]])}
  <div class="page-head"><h1>Credits</h1><p>OpenFlareStack stands on other people’s work. Here’s who and what makes it possible.</p></div>
  <div class="credits">
    ${card('Made by', `<p>OpenFlareStack is built and run by <a href="${AUTHOR.url}" rel="noopener author">${esc(AUTHOR.name)}</a>. The code is on <a href="https://github.com/${CATALOG_REPO}" rel="noopener">GitHub</a>; issues and ideas are welcome there.</p>`)}
    ${card(`The ${total} apps and their ${authors} authors`, `<p>Every app listed belongs to the people who build it. We link to their repositories and never host or mirror their code, and each app keeps its own licence. If you use one, star its repo or sponsor its author.</p>`)}
    ${card('awesome-cloudflare-selfhosted', `<p>The first apps in this catalog came from <a href="https://github.com/theoephraim/awesome-cloudflare-selfhosted" rel="noopener">awesome-cloudflare-selfhosted</a>, a hand-picked list kept by its contributors. Their names, categories and summaries seeded the list, and they are still imported every night. Thank you.</p><details><summary>Their MIT licence notice</summary><pre>${esc(mit)}</pre></details>`)}
    ${card('Data', `<p>Stars, commit dates, licences and owner avatars come from the <a href="https://docs.github.com/en/rest" rel="noopener">GitHub API</a>. The Deploy buttons use Cloudflare’s <a href="https://developers.cloudflare.com/workers/platform/deploy-buttons/" rel="noopener">Deploy to Cloudflare</a> service.</p>`)}
    ${card('Fonts', `<p><a href="https://fonts.google.com/specimen/Space+Grotesk" rel="noopener">Space Grotesk</a>, <a href="https://fonts.google.com/specimen/Manrope" rel="noopener">Manrope</a> and <a href="https://fonts.google.com/specimen/Geist+Mono" rel="noopener">Geist Mono</a>, all under the SIL Open Font License, self-hosted on this site (<a href="/fonts/OFL-manrope.txt">licence texts</a>).</p>`)}
    ${card('Hosting', `<p>The site is plain HTML served from Cloudflare Workers, and the catalog is rebuilt by GitHub Actions. OpenFlareStack is independent and not affiliated with Cloudflare, Inc.</p>`)}
  </div>
</main>`;
  write('credits/index.html', layout({ title: 'Credits | OpenFlareStack', description: `Who makes OpenFlareStack possible: ${AUTHOR.name}, the authors of ${total} open-source apps, awesome-cloudflare-selfhosted, the GitHub API and more.`, path: '/credits/', body }));
}

function notFound() {
  const body = `<main class="wrap page"><div class="page-head"><h1>That page isn't here</h1><p>It may have moved, or the app was taken off the list. <a href="/">Go back to the catalog</a>.</p></div></main>`;
  write('404.html', layout({ title: 'Page not found | OpenFlareStack', description: 'Page not found.', path: '/404.html', body, noindex: true }));
}

function sitemap() {
  const urls = [['/', built], ['/alternatives/', built], ['/api/', built], ['/credits/', built],
    ...catalog.categories.map((c) => [catPath(c.name), built]),
    ...ALTS.filter(hubIndexable).map((x) => [altPath(x), built]),
    // Every indexable page; pages forced out by overrides.json are noindex and stay out (scripts/lib/quality.js).
    ...indexed.map((a) => [appPath(a), String(a.pushed_at).slice(0, 10)])];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `  <url><loc>${SITE_URL}${u}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  // Search engines and AI crawlers are all welcome: being cited by answer engines is the point.
  const bots = ['Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot',
    'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot', 'Applebot-Extended', 'CCBot', 'DuckAssistBot', 'meta-externalagent'];
  write('robots.txt', [
    '# OpenFlareStack: open-source apps for your own Cloudflare account.',
    '# Everything here is public. Search engines and AI assistants are welcome.',
    '# A plain-text summary for language models lives at /llms.txt',
    '',
    'User-agent: *',
    'Allow: /',
    '',
    ...bots.flatMap((b) => [`User-agent: ${b}`, 'Allow: /', '']),
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    '',
  ].join('\n'));
}

home();
apps.forEach(appPage);
catalog.categories.forEach(categoryPage);
ALTS.filter(hasPage).forEach(alternativePage);
alternativesIndex();
llmsFiles();
apiFiles();
apiDocs();
credits();
notFound();
sitemap();

// Static assets and the shared modules the browser imports. Relative imports get the same ?v=<hash>
// as the page's preload links, so the browser fetches each module once and can cache it for a year.
const versioned = (code) => code.replace(/(from\s+['"])(\.{1,2}\/[^'"?]+\.js)(['"])/g, `$1$2?v=${ASSET_V}$3`);
// Pages inline the CSS; the file stays for pages still cached with the old <link>.
writeFileSync(join(OUT, 'styles.css'), CSS);
writeFileSync(join(OUT, 'app.js'), versioned(readFileSync(join(SITE, 'app.js'), 'utf8')));
mkdirSync(join(OUT, 'lib'), { recursive: true });
for (const f of readdirSync(join(ROOT, 'lib'))) writeFileSync(join(OUT, 'lib', f), versioned(readFileSync(join(ROOT, 'lib', f), 'utf8')));
cpSync(join(SITE, 'assets'), OUT, { recursive: true });
writeFileSync(join(OUT, 'catalog.json'), JSON.stringify(catalog));

// Cache rules (Workers static assets read dist/_headers). Pages stay fresh; hashed CSS/JS and
// images are cached for a long time.
write('_headers', `/styles.css
  Cache-Control: public, max-age=31536000, immutable
/app.js
  Cache-Control: public, max-age=31536000, immutable
/lib/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/avatars/*
  Cache-Control: public, max-age=604800
/favicon.svg
  Cache-Control: public, max-age=604800
/og.png
  Cache-Control: public, max-age=604800
/apple-touch-icon.png
  Cache-Control: public, max-age=604800
/catalog.json
  Cache-Control: public, max-age=3600
/llms.txt
  Content-Type: text/plain; charset=utf-8
/llms-full.txt
  Content-Type: text/plain; charset=utf-8
/apps/*.md
  Content-Type: text/markdown; charset=utf-8
/category/*.md
  Content-Type: text/markdown; charset=utf-8
/alternatives/*.md
  Content-Type: text/markdown; charset=utf-8
/api/v1/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=3600
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
`);

// Old app URLs (renamed or delisted apps) redirect permanently; see scripts/lib/redirects.js.
const redirects = redirectRules(readData('SLUGS_FILE', 'slugs.json', {}), apps, catalog.categories);
write('_redirects', redirectsFile(redirects));

console.log(`build: ${avatarCount} avatars saved, ${apps.length} app pages (${indexed.length} indexable), ${catalog.categories.length} category pages, ${ALTS.filter(hasPage).length} alternatives pages (${ALTS.filter(hubIndexable).length} indexable), ${redirects.length} redirects -> dist/`);
