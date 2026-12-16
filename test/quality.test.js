import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexDecision, similarApps, licenceLine, QUALITY } from '../scripts/lib/quality.js';
import { planFit, FREE_PLAN } from '../scripts/lib/cloudflare-free.js';
import { BINDINGS } from '../lib/bindings.js';
import { redirectRules, redirectsFile, updateSlugHistory } from '../scripts/lib/redirects.js';
import { mergeRenamed } from '../scripts/stages/refresh.js';

const NOW = Date.parse('2026-12-15T00:00:00Z');
const day = (n) => new Date(NOW - n * 864e5).toISOString();
const good = { stars: 120, pushed_at: day(10), description: 'A real description of the app.', replaces: 'Notion', bindings: [] };

test('indexDecision: an app that clears every bar is indexable', () => {
  assert.equal(indexDecision(good, NOW)[0], true);
  assert.equal(indexDecision({ ...good, replaces: null, bindings: ['D1'] }, NOW)[0], true);
});

test('indexDecision: each threshold on its own keeps a page out', () => {
  assert.equal(indexDecision({ ...good, stars: QUALITY.minStars - 1 }, NOW)[0], false);
  assert.equal(indexDecision({ ...good, stars: QUALITY.minStars }, NOW)[0], true);
  assert.equal(indexDecision({ ...good, pushed_at: day(QUALITY.maxIdleDays + 1) }, NOW)[0], false);
  assert.equal(indexDecision({ ...good, pushed_at: 'not a date' }, NOW)[0], false);
  assert.equal(indexDecision({ ...good, description: 'Short' }, NOW)[0], false);
  assert.equal(indexDecision({ ...good, replaces: null, bindings: [] }, NOW)[0], false);
});

test('indexDecision: overrides.json index true/false wins either way, anything else is ignored', () => {
  assert.equal(indexDecision({ ...good, stars: 0 }, NOW, true)[0], true);
  assert.equal(indexDecision(good, NOW, false)[0], false);
  assert.equal(indexDecision({ ...good, stars: 0 }, NOW, 'yes')[0], false);
});

test('similarApps: only indexable apps, same product first, then same category, never itself', () => {
  const a = { name: 'A', category: 'Notes', replaces: 'Notion', indexable: true };
  const apps = [
    a,
    { name: 'cat', category: 'Notes', replaces: null, indexable: true },
    { name: 'hidden', category: 'Notes', replaces: 'Notion', indexable: false },
    { name: 'swap', category: 'Personal', replaces: 'notion', indexable: true },
    { name: 'other', category: 'Email', replaces: null, indexable: true },
  ];
  assert.deepEqual(similarApps(a, apps).map((x) => x.name), ['swap', 'cat']);
});

test('planFit: free, limited or check, from the bindings', () => {
  assert.equal(planFit([]), 'yes');
  assert.equal(planFit(['D1', 'KV', 'R2']), 'yes');
  assert.equal(planFit(['D1', 'DO']), 'limited');
  assert.equal(planFit(['D1', 'XX']), 'check');
});

test('every binding has free-plan facts with an official source', () => {
  for (const code of Object.keys(BINDINGS)) {
    const f = FREE_PLAN[code];
    assert.ok(f, `no FREE_PLAN entry for ${code}`);
    assert.match(f.url, /^https:\/\/developers\.cloudflare\.com\//);
    assert.ok(['yes', 'limited', 'check'].includes(f.fit));
    if (f.fit === 'limited') assert.ok(f.note && f.short, `${code} needs a note and a short reason`);
  }
});

test('licenceLine: known licences get a line, unknown ones none', () => {
  assert.match(licenceLine('AGPL-3.0'), /network/);
  assert.equal(licenceLine('Made-Up-1.0'), null);
});

const LIVE = [{ slug: 'ember', repo: 'nyllon-software/ember', category: 'Chat & realtime' }];
const CATS = [{ name: 'Chat & realtime' }];

test('redirectRules: a renamed repo sends its old slug to the new page, .md and API too', () => {
  const rules = redirectRules({ 'ember-cloudflare': { repo: 'NYLLON-SOFTWARE/ember', category: 'Chat & realtime' } }, LIVE, CATS);
  assert.deepEqual(rules, [
    ['/apps/ember-cloudflare/', '/apps/ember/'], ['/apps/ember-cloudflare', '/apps/ember/'],
    ['/apps/ember-cloudflare.md', '/apps/ember.md'], ['/api/v1/apps/ember-cloudflare.json', '/api/v1/apps/ember.json'],
  ]);
});

test('redirectRules: a delisted app goes to its category, or home if that is gone; live and odd slugs never redirect', () => {
  const rules = redirectRules({
    ember: { repo: 'nyllon-software/ember', category: 'Chat & realtime' },
    gone: { repo: 'x/gone', category: 'Chat & realtime' },
    orphan: { repo: 'x/orphan', category: 'Removed category' },
    '../../evil': { repo: 'x/evil', category: 'Chat & realtime' },
    'with space': { repo: 'x/s', category: 'Chat & realtime' },
  }, LIVE, CATS);
  assert.deepEqual(rules, [
    ['/apps/gone/', '/category/chat-and-realtime/'], ['/apps/gone', '/category/chat-and-realtime/'],
    ['/apps/orphan/', '/'], ['/apps/orphan', '/'],
  ]);
});

test('redirectsFile: Workers _redirects syntax, within the static limit', () => {
  const text = redirectsFile([['/apps/a/', '/apps/b/']]);
  assert.match(text, /^# .*\n\/apps\/a\/ \/apps\/b\/ 301\n$/);
  assert.throws(() => redirectsFile(Array.from({ length: 2001 }, (_, i) => [`/a${i}`, '/'])));
});

test('updateSlugHistory: records slugs and old slugs, never removes, reports changes', () => {
  const h = { retired: { repo: 'x/retired', category: 'Email' } };
  const apps = [{ slug: 'new', repo: 'o/new', category: 'Email' }];
  assert.equal(updateSlugHistory(h, apps, new Map([['new', ['old']]])), true);
  assert.deepEqual(h, {
    retired: { repo: 'x/retired', category: 'Email' },
    new: { repo: 'o/new', category: 'Email' },
    old: { repo: 'o/new', category: 'Email' },
  });
  assert.equal(updateSlugHistory(h, apps, new Map([['new', ['old']]])), false);
});

test('mergeRenamed: the old slug carries over, or is kept for a redirect when both were published', () => {
  const fresh = mergeRenamed({ sources: ['search'], first_seen: '2026-10-30' }, { sources: ['deploy-link'], first_seen: '2026-10-11', slug: 'saavn-extension' });
  assert.equal(fresh.slug, 'saavn-extension');
  assert.equal(fresh.first_seen, '2026-10-11');
  assert.deepEqual(fresh.sources, ['search', 'deploy-link']);
  assert.equal(fresh.old_slugs, undefined);
  const both = mergeRenamed({ sources: [], slug: 'new', first_seen: '2026-10-01' }, { sources: [], slug: 'old', old_slugs: ['older'] });
  assert.equal(both.slug, 'new');
  assert.deepEqual(both.old_slugs.sort(), ['old', 'older']);
});
