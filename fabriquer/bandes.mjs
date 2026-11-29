// bandes.mjs : découpe la zone en bandes de 0,5° de latitude, pour que chaque bande tienne en mémoire.
// Écrit bandes.json (configuration de « osmium extract ») et coeurs.txt (une ligne par bande :
// fichier, sud, ouest, nord, est du cœur ; les tuiles du cœur seront écrites).
// Lancer : node fabriquer/bandes.mjs <zone>
import { readFileSync, writeFileSync } from 'node:fs';

const BAND = 0.5; // hauteur d'une bande, en degrés (10 rangées de tuiles)
const MARGIN = 0.04; // bande extraite plus large de 0,04° (environ 3 à 4 km) : villes, forêts et bâtiments voisins

const zone = JSON.parse(readFileSync(new URL('./zones.json', import.meta.url), 'utf8'))[process.argv[2]];
if (!zone) throw new Error(`Zone inconnue : ${process.argv[2]}`);
const [south, west, north, east] = zone.cadre;
const round = (x) => Math.round(x * 1000) / 1000;

const extracts = [];
const cores = [];
for (let s = south, i = 0; s < north - 1e-9; s = round(s + BAND), i++) {
  const n = Math.min(north, round(s + BAND));
  const file = `bande-${i}.osm.pbf`;
  // bbox d'osmium : [ouest, sud, est, nord]
  extracts.push({ output: file, bbox: [round(west - MARGIN), round(s - MARGIN), round(east + MARGIN), round(n + MARGIN)] });
  cores.push(`${file} ${s} ${west} ${n} ${east}`);
}
writeFileSync('bandes.json', JSON.stringify({ directory: 'bandes', extracts }, null, 2));
writeFileSync('coeurs.txt', cores.join('\n') + '\n');
console.log(`${zone.nom} : ${extracts.length} bandes`);
