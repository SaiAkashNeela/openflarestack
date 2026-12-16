// What each Cloudflare product an app sets up includes on the Workers Free plan. App pages, hub pages
// and category intros quote these, so keep every number here and nowhere else.
//
// Copied from Cloudflare's official pricing and limits pages on CHECKED (re-check them and update
// this file when Cloudflare changes its plans):
//   Workers, KV, Hyperdrive, D1, Durable Objects, Queues, Workflows: https://developers.cloudflare.com/workers/platform/pricing/
//   Workers limits (requests, CPU, cron triggers):                 https://developers.cloudflare.com/workers/platform/limits/
//   Durable Objects (SQLite backend only on Free):                 https://developers.cloudflare.com/durable-objects/platform/pricing/
//   R2:                                                            https://developers.cloudflare.com/r2/pricing/
//   Workers AI:                                                    https://developers.cloudflare.com/workers-ai/platform/pricing/
//   Browser Rendering:                                             https://developers.cloudflare.com/browser-rendering/platform/pricing/
//   Images:                                                        https://developers.cloudflare.com/images/pricing/
//   Analytics Engine:                                              https://developers.cloudflare.com/analytics/analytics-engine/pricing/
//   Sending email from Workers:                                    https://developers.cloudflare.com/email-service/platform/limits/
//
// fit: 'yes'     included on Workers Free, up to the limits quoted
//      'limited' available on Free, but with a restriction an app may hit (`note`, and `short` for lists)
//      'check'   no free allowance found, or the docs are unclear: send people to the pricing page

export const CHECKED = '2026-12-16';
export const PRICING_URL = 'https://developers.cloudflare.com/workers/platform/pricing/';

// Every app is a Worker, so this applies to all of them.
export const WORKER = {
  free: '100,000 requests a day and 10 ms of CPU time per request. Requests for static files are free and unlimited.',
  url: 'https://developers.cloudflare.com/workers/platform/limits/',
};

export const FREE_PLAN = {
  D1: { fit: 'yes', free: '5 million rows read and 100,000 rows written a day, 5 GB of storage in total, up to 10 databases.', url: 'https://developers.cloudflare.com/d1/platform/pricing/' },
  KV: { fit: 'yes', free: '100,000 reads and 1,000 writes a day, 1 GB of storage.', url: 'https://developers.cloudflare.com/kv/platform/pricing/' },
  Hd: { fit: 'yes', free: '100,000 database queries a day. The database itself runs elsewhere and isn’t covered.', url: 'https://developers.cloudflare.com/hyperdrive/platform/pricing/' },
  R2: { fit: 'yes', free: '10 GB-month of storage, 1 million Class A and 10 million Class B operations a month. Egress is free.', url: 'https://developers.cloudflare.com/r2/pricing/' },
  Im: { fit: 'yes', free: '5,000 unique image transformations a month on the Images Free plan.', url: 'https://developers.cloudflare.com/images/pricing/' },
  DO: { fit: 'limited', free: '100,000 requests and 13,000 GB-s of duration a day, 5 GB of storage.', note: 'Only Durable Objects that use the SQLite storage backend are available on the Free plan.', short: 'Durable Objects must use SQLite storage', url: 'https://developers.cloudflare.com/durable-objects/platform/pricing/' },
  Q: { fit: 'yes', free: '10,000 operations a day. Messages are kept for 24 hours.', url: 'https://developers.cloudflare.com/queues/platform/pricing/' },
  Wf: { fit: 'yes', free: '3,000 steps a day and 1 GB-month of storage. Requests count toward the Workers limit.', url: 'https://developers.cloudflare.com/workflows/reference/pricing/' },
  AI: { fit: 'limited', free: '10,000 Neurons a day.', note: 'Some models need a paid plan.', short: 'some Workers AI models need a paid plan', url: 'https://developers.cloudflare.com/workers-ai/platform/pricing/' },
  Br: { fit: 'yes', free: '10 minutes of browser time a day and 3 browsers at once.', url: 'https://developers.cloudflare.com/browser-rendering/platform/pricing/' },
  Cr: { fit: 'yes', free: 'up to 5 cron triggers per account.', url: 'https://developers.cloudflare.com/workers/platform/limits/' },
  Em: { fit: 'limited', free: 'included.', note: 'On the Free plan a Worker can only send to verified destination addresses in your account.', short: 'email can only go to verified addresses', url: 'https://developers.cloudflare.com/email-service/platform/limits/' },
  AE: { fit: 'yes', free: '100,000 data points written and 10,000 read queries a day.', url: 'https://developers.cloudflare.com/analytics/analytics-engine/pricing/' },
};

const fitOf = (code) => FREE_PLAN[code]?.fit || 'check';

// The overall answer for a set of bindings: 'yes', 'limited' or 'check'.
export function planFit(bindings = []) {
  const fits = bindings.map(fitOf);
  if (fits.includes('check')) return 'check';
  if (fits.includes('limited')) return 'limited';
  return 'yes';
}

export const FIT_LABEL = { yes: 'Free plan', limited: 'Free plan, with limits', check: 'Check pricing' };
