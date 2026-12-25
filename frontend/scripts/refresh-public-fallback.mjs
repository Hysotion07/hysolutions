/** Refresh the small, non-authoritative public marketing snapshot for future builds.
 * Run from any directory. Never send credentials or fetch authenticated endpoints.
 * Examples: node scripts/refresh-public-fallback.mjs
 *           node scripts/refresh-public-fallback.mjs --api-base http://localhost:8000
 *           node scripts/refresh-public-fallback.mjs --input snapshot.json --check
 */
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`${name} requires a value`);
  return args[index + 1];
}
const input = option('--input');
const base = option('--api-base') || 'https://api.hysolutions.co.in';
const target = fileURLToPath(new URL('../src/data/publicFallback.ts', import.meta.url));
const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = value => typeof value === 'string' ? value : '';
const pick = (value, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj(value),k)).map(k => [k,value[k]]));
const allowed = {
  business_settings: ['company_name','tagline','positioning','address','email','phone','support_hours','social_links'],
  seo_settings: ['site_title','title_template','meta_description','canonical_base_url','og_image_url','structured_data_org_name','robots_allow_indexing'],
  home_content: ['hero','why_choose_us','process_steps','faqs','cta_band'],
  about_content: ['headline','mission','story','vision','values','leadership'],
  footer_content: ['quick_links','copyright_text','summary'],
};
let payload;
if (input) payload = JSON.parse(await readFile(resolve(input), 'utf8'));
else {
  const url = new URL('/api/v1/public/site-bundle', base);
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) {
    throw new Error('Use an HTTPS public API or local development URL without credentials.');
  }
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Public CMS request failed (${response.status})`);
  payload = await response.json();
}
if (!payload?.site_content?.home_content?.hero || !Array.isArray(payload.services)) throw new Error('Expected a public site bundle with hero and services.');
const site_content = Object.fromEntries(Object.entries(allowed).map(([key,fields]) => [key,pick(payload.site_content[key],fields)]));
// Exclude live prices, billing details, unpublished records, private profiles and actual orders.
const services = payload.services.filter(x => x?.is_active === true && typeof x.id === 'string' && /^[a-z0-9-]+$/i.test(x.slug || '') && text(x.title))
  .slice(0,50).map(x => ({id:x.id, slug:x.slug, title:x.title, category:text(x.category), short_description:text(x.short_description), icon:text(x.icon)||'apps', currency:text(x.currency)||'INR', is_active:true, is_featured:Boolean(x.is_featured), order:Number.isFinite(x.order)?x.order:0, full_description:'', features:[], deliverables:[], tech_stack:[], timeline_estimate:'', cover_image_url:''}));
const bundle = {site_content,services,packages:[],portfolio:[],testimonials:[],blogs:[]};
const output = `import type { SiteBundle } from '../types';\n\n// Published marketing snapshot generated ${new Date().toISOString().slice(0,10)}.\n// Deliberately excludes prices, financial configuration and revocable case studies.\nexport const publicFallback = ${JSON.stringify(bundle,null,2)} satisfies SiteBundle;\n`;
if (args.includes('--check')) console.log(`PASS: ${services.length} eligible public services, no payment or customer records. Snapshot was not changed.`);
else {const temp = target + '.tmp'; await writeFile(temp,output,'utf8'); await rename(temp,target); console.log(`Refreshed publicFallback.ts (${services.length} public services). Review and rebuild before deploying.`);}
