// Which app pages we ask search engines to index: every listed app, unless data/overrides.json sets
// `index: false` for it. A trimmed rule (stars, recent commits) was tried on 2026-12-16 and dropped the
// same day: it hid 23 of the 45 app pages that had Google clicks and pages people read for 10+ minutes.
// Long-tail app pages are what people search for, so they all stay in.

// An "alternatives to X" hub is indexable when at least this many apps replace X (every hub page has 2+).
export const MIN_HUB_APPS = 2;

// Returns [indexable, reason]. `override` is data/overrides.json's `index` for the repo: false keeps the
// page out of search (still live and linked); anything else indexes it.
export function indexDecision(a, now, override) {
  if (override === false) return [false, 'forced out by overrides.json'];
  return [true, override === true ? 'forced in by overrides.json' : 'listed'];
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
