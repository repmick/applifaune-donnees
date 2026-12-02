// bandes.mjs : découpe la zone en bandes de 0,5° de latitude, puis chaque bande en blocs de 1,25° de longitude,
// pour que chaque morceau tienne en mémoire (16 Go pour toute la machine de GitHub, trois bandes à la fois).
// Écrit :
//   bandes.json         configuration de « osmium extract » (zone → bandes, dans bandes/)
//   bandes.txt          une ligne par bande : son nom
//   blocs/<bande>.json  configuration de « osmium extract » (bande → blocs, dans blocs/<bande>/)
//   blocs/<bande>.txt   une ligne par bloc : fichier, sud, ouest, nord, est du cœur (les tuiles du cœur seront écrites)
// Lancer : node fabriquer/bandes.mjs <zone>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const BAND = 0.5; // hauteur d'une bande, en degrés (10 rangées de tuiles)
const BLOCK = 1.25; // largeur d'un bloc, en degrés (25 colonnes de tuiles)
const MARGIN = 0.04; // morceau extrait plus large de 0,04° (environ 3 à 4 km) : villes, forêts et bâtiments voisins

const zone = JSON.parse(readFileSync(new URL('./zones.json', import.meta.url), 'utf8'))[process.argv[2]];
if (!zone) throw new Error(`Zone inconnue : ${process.argv[2]}`);
const [south, west, north, east] = zone.cadre;
const round = (x) => Math.round(x * 1000) / 1000;
// bbox d'osmium : [ouest, sud, est, nord], avec la marge
const bbox = (s, w, n, e) => [round(w - MARGIN), round(s - MARGIN), round(e + MARGIN), round(n + MARGIN)];

mkdirSync('blocs', { recursive: true });
const bands = [];
let blocks = 0;
for (let s = south, i = 0; s < north - 1e-9; s = round(s + BAND), i++) {
  const n = Math.min(north, round(s + BAND));
  const name = `bande-${i}`;
  bands.push({ output: `${name}.osm.pbf`, bbox: bbox(s, west, n, east) });
  const extracts = [];
  const cores = [];
  for (let w = west, j = 0; w < east - 1e-9; w = round(w + BLOCK), j++) {
    const e = Math.min(east, round(w + BLOCK));
    const file = `bloc-${j}.osm.pbf`;
    extracts.push({ output: file, bbox: bbox(s, w, n, e) });
    cores.push(`${file} ${s} ${w} ${n} ${e}`);
  }
  mkdirSync(`blocs/${name}`, { recursive: true }); // osmium extract ne crée pas le dossier de sortie
  writeFileSync(`blocs/${name}.json`, JSON.stringify({ directory: `blocs/${name}`, extracts }, null, 2));
  writeFileSync(`blocs/${name}.txt`, cores.join('\n') + '\n');
  blocks += extracts.length;
}
writeFileSync('bandes.json', JSON.stringify({ directory: 'bandes', extracts: bands }, null, 2));
writeFileSync('bandes.txt', bands.map((b) => b.output.replace('.osm.pbf', '')).join('\n') + '\n');
console.log(`${zone.nom} : ${bands.length} bandes, ${blocks} blocs`);
