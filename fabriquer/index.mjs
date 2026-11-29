// index.mjs : écrit le sommaire des tuiles publiées (site/v5/index.json) et la liste des tuiles (liste.json.gz),
// pour que l'appli sache ce qui existe (une case absente dans une zone couverte = pas de route).
// Lancer : node fabriquer/index.mjs <dossier du site> <zone>
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { TILE_FORMAT } from './roadTiles.js';

const [site, zoneName] = process.argv.slice(2);
const zone = JSON.parse(readFileSync(new URL('./zones.json', import.meta.url), 'utf8'))[zoneName];
const dir = `${site}/v${TILE_FORMAT}`;

const rows = {};
let count = 0, bytes = 0;
for (const row of readdirSync(dir)) {
  if (!/^-?\d+$/.test(row)) continue;
  const cols = readdirSync(`${dir}/${row}`)
    .filter((f) => f.endsWith('.json.gz'))
    .map((f) => {
      bytes += statSync(`${dir}/${row}/${f}`).size;
      return Number(f.slice(0, -8));
    })
    .sort((a, b) => a - b);
  rows[row] = cols;
  count += cols.length;
}
const index = { v: TILE_FORMAT, time: Date.now(), size: 0.05, zones: [{ name: zoneName, nom: zone.nom, cadre: zone.cadre }], count, bytes };
writeFileSync(`${dir}/index.json`, JSON.stringify(index));
writeFileSync(`${dir}/liste.json.gz`, gzipSync(JSON.stringify(rows), { level: 9 }));
writeFileSync(`${site}/.nojekyll`, '');
console.log(`${count} tuiles, ${(bytes / 1024 / 1024).toFixed(1)} Mo compressés`);
