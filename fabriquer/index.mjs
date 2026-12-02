// index.mjs : garde seulement les tuiles entièrement dans le contour de la carte (contour.mjs), puis écrit
// le sommaire (site/v5/index.json, avec la liste des cases couvertes) et la liste des tuiles (liste.json.gz),
// pour que l'appli sache ce qui existe : une case couverte absente = pas de route ; une case non couverte = Overpass.
// Lancer : node fabriquer/index.mjs <dossier du site> <zone> <contour .poly>
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { coveredCells, isCovered, readPoly } from './contour.mjs';
import { TILE_FORMAT } from './roadTiles.js';

const SIZE = 0.05;
const [site, zoneName, polyPath] = process.argv.slice(2);
const zone = JSON.parse(readFileSync(new URL('./zones.json', import.meta.url), 'utf8'))[zoneName];
const dir = `${site}/v${TILE_FORMAT}`;
const covered = coveredCells(readPoly(polyPath), SIZE, zone.cadre);

const rows = {};
let count = 0, bytes = 0, removed = 0;
for (const row of readdirSync(dir)) {
  if (!/^-?\d+$/.test(row)) continue;
  const cols = [];
  for (const f of readdirSync(`${dir}/${row}`)) {
    if (!f.endsWith('.json.gz')) continue;
    const col = Number(f.slice(0, -8));
    if (!isCovered(covered, Number(row), col)) {
      rmSync(`${dir}/${row}/${f}`);
      removed++;
      continue;
    }
    bytes += statSync(`${dir}/${row}/${f}`).size;
    cols.push(col);
  }
  if (!cols.length) {
    rmSync(`${dir}/${row}`, { recursive: true });
    continue;
  }
  rows[row] = cols.sort((a, b) => a - b);
  count += cols.length;
}
const cells = Object.values(covered).reduce((sum, r) => sum + r.reduce((s, v, i) => (i % 2 ? s + v - r[i - 1] + 1 : s), 0), 0);
const index = {
  v: TILE_FORMAT,
  time: Date.now(),
  size: SIZE,
  zones: [{ name: zoneName, nom: zone.nom, cadre: zone.cadre, couvert: covered }],
  count,
  bytes,
};
writeFileSync(`${dir}/index.json`, JSON.stringify(index));
writeFileSync(`${dir}/liste.json.gz`, gzipSync(JSON.stringify(rows), { level: 9 }));
writeFileSync(`${site}/.nojekyll`, '');
console.log(
  `${count} tuiles, ${(bytes / 1024 / 1024).toFixed(1)} Mo compressés ; ${cells} cases couvertes par le contour ; ` +
    `${removed} tuiles retirées (hors du contour ou à cheval dessus)`
);
