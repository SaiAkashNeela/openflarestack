// Which app pages we ask search engines to index. Every app keeps its page, its links and its place
// in the catalog; pages below the bar only get `noindex, follow` and stay out of sitemap.xml, so
// search engines see a smaller set of pages that each have something to say.
//
// The rule is deterministic and uses only catalog data, so it re-runs every night as stars and
// commits change. With the catalog of 2026-12-15 it keeps 164 of 484 app pages indexable.

export const QUALITY = {
  minStars: 50, // people other than the author use it
  maxIdleDays: 180, // a commit in the last six months
  minDescription: 20, // a real one-line description, not a stub
};

// An "alternatives to X" hub is indexable when at least this many apps replace X.
export const MIN_HUB_APPS = 3;

// Returns [indexable, reason]. `override` is data/overrides.json's `index` for the repo: true or false
// forces the answer either way; anything else lets the rule decide.
export function indexDecision(a, now, override) {
  if (override === true) return [true, 'forced in by overrides.json'];
  if (override === false) return [false, 'forced out by overrides.json'];
  const idle = (now - Date.parse(a.pushed_at)) / 864e5;
  if (!((a.stars || 0) >= QUALITY.minStars)) return [false, `fewer than ${QUALITY.minStars} stars`];
  if (!(idle <= QUALITY.maxIdleDays)) return [false, `no commit in ${QUALITY.maxIdleDays} days`];
  if (String(a.description || '').trim().length < QUALITY.minDescription) return [false, 'no real description'];
  // Something to say beyond the GitHub blurb: the product it replaces, or what it sets up on Cloudflare.
  if (!a.replaces && !(a.bindings || []).length) return [false, 'no alternative-to and no bindings'];
  return [true, 'meets the bar'];
}

// Up to n other indexable apps worth linking from an app page: the ones that replace the same
// product first, then the same category, each in catalog rank order.
export function similarApps(a, apps, n = 6) {
  const same = (x) => x.replaces && a.replaces && x.replaces.toLowerCase() === a.replaces.toLowerCase();
  const pool = apps.filter((x) => x !== a && x.indexable);
  return [...pool.filter(same), ...pool.filter((x) => !same(x) && x.category === a.category)].slice(0, n);
}

// What a licence lets you do, in one line. Unknown licences point to the repository's own file.
const LICENCES = {
  MIT: 'Permissive: you can use, change and self-host it, commercially too, as long as you keep the copyright notice.',
  ISC: 'Permissive: you can use, change and self-host it, commercially too, as long as you keep the copyright notice.',
  'BSD-2-Clause': 'Permissive: you can use, change and self-host it, commercially too, as long as you keep the copyright notice.',
  'BSD-3-Clause': 'Permissive: you can use, change and self-host it, commercially too, as long as you keep the copyright notice.',
  '0BSD': 'Permissive with no conditions: use, change and self-host it however you like.',
  Unlicense: 'Public domain: use, change and self-host it however you like.',
  WTFPL: 'Permissive with no conditions: use, change and self-host it however you like.',
  'Apache-2.0': 'Permissive: you can use, change and self-host it, commercially too. It includes a patent grant and asks you to keep its notices.',
  'MPL-2.0': 'Weak copyleft: running it is unrestricted; if you distribute changed versions of its files, share those files’ source.',
  'LGPL-3.0': 'Weak copyleft: running it is unrestricted; if you distribute a changed version of the library, share its source under the LGPL.',
  'GPL-2.0': 'Copyleft: running it for yourself is unrestricted; if you distribute it or a changed version, share the source under the GPL.',
  'GPL-3.0': 'Copyleft: running it for yourself is unrestricted; if you distribute it or a changed version, share the source under the GPL.',
  'AGPL-3.0': 'Strong copyleft: if you change it and let other people use it over a network, you must offer them your changed source.',
};
export const licenceLine = (spdx) => LICENCES[spdx] || null;
