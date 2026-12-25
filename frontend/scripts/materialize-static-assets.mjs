/** Recreate the three optimized, checksum-verified public binary assets before dev/build. */
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(resolve(root,'optimized-assets.json'),'utf8'));
const allowed = ['public/fonts/material-symbols-rounded-subset.woff2','public/hy-solutions-logo.webp','public/hy-solutions-mark.webp'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
for (const key of allowed) {
  const item = manifest[key];
  if (!item || typeof item.base64 !== 'string' || typeof item.sha256 !== 'string') throw new Error(`Missing optimized asset: ${key}`);
  const bytes = Buffer.from(item.base64,'base64');
  if (sha(bytes) !== item.sha256) throw new Error(`Checksum mismatch for ${key}`);
  const target = resolve(root,key);
  try { if (sha(await readFile(target)) === item.sha256) continue; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(dirname(target),{recursive:true});
  await writeFile(target+'.tmp',bytes); await rename(target+'.tmp',target);
}
console.log('Optimized assets verified.');
