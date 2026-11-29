// decouper.mjs : carte OpenStreetMap d'une bande (GeoJSON, une ligne par objet, sortie de « osmium export »)
// → tuiles compactes d'APPLIFAUNE, compressées (gzip), une par case de 0,05°.
// Lancer : osmium export … | node fabriquer/decouper.mjs <sud> <ouest> <nord> <est> <dossier de sortie>
// Le cadre donné est le « cœur » de la bande : seules les tuiles dont la case y est entièrement sont écrites
// (la bande extraite est plus large, pour que les tuiles du bord aient les bâtiments, forêts et villages voisins).
// Le calcul de chaque tuile est celui de l'appli (roadTiles.js, copie de applifaune/src/roads/roadTiles.js).
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildTile, tileBox, TILE_FORMAT } from './roadTiles.js';

const SIZE = 0.05; // taille des tuiles en degrés (ROAD_TILE_SIZE de l'appli)
const DISTANCES = { touch: 50, near: 200 }; // FOREST_TOUCH_DISTANCE et MOSAIC_FOREST_DISTANCE de l'appli
// Marges autour d'une tuile, en mètres : ce qu'il faut voir au-delà du bord pour bien calculer le bord
const MARGIN = {
  road: 30, // routes : les morceaux qui touchent la tuile (et un peu au-delà, pour ne pas laisser de trou)
  building: 300, // bâtiments : une suite bâtie de 200 m qui passe le bord se calcule encore
  area: 250, // forêts, prés, zones bâties : « forêt proche » à 200 m
  water: 100, // cours d'eau : « touche » à 50 m
};
// Rayon des lieux habités (le même que PLACE_RADIUS de roadTiles.js)
const PLACE_RADIUS = { city: 1500, town: 800, suburb: 300, village: 300 };
// Étiquettes gardées (le reste ne sert pas au calcul)
const KEEP = ['highway', 'ref', 'maxspeed', 'maxspeed:type', 'source:maxspeed', 'zone:maxspeed', 'landuse', 'natural', 'waterway', 'place'];

const [south, west, north, east] = process.argv.slice(2, 6).map(Number);
const outDir = process.argv[6];
const time = Date.now();
const firstRow = Math.round(south / SIZE), lastRow = Math.round(north / SIZE) - 1;
const firstCol = Math.round(west / SIZE), lastCol = Math.round(east / SIZE) - 1;

const M_LAT = 111200;
const mLon = (lat) => M_LAT * Math.cos((lat * Math.PI) / 180);

// Objets de la bande, et pour chaque tuile la liste des objets qui la concernent
const elements = [];
const byTile = new Map();
const BUILDING_TAGS = { building: 'yes' };

function addToTiles(index, s, w, n, e, margin) {
  const mid = (s + n) / 2;
  const dLat = margin / M_LAT, dLon = margin / mLon(mid);
  const r0 = Math.max(firstRow, Math.floor((s - dLat) / SIZE)), r1 = Math.min(lastRow, Math.floor((n + dLat) / SIZE));
  const c0 = Math.max(firstCol, Math.floor((w - dLon) / SIZE)), c1 = Math.min(lastCol, Math.floor((e + dLon) / SIZE));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const key = `${r}:${c}`;
      let list = byTile.get(key);
      if (!list) byTile.set(key, (list = []));
      if (list[list.length - 1] !== index) list.push(index);
    }
  }
}

const tagsOf = (props) => {
  const tags = {};
  for (const k of KEEP) if (props[k] != null) tags[k] = String(props[k]);
  return tags;
};
const toPoints = (coords) => coords.map(([lon, lat]) => ({ lat, lon }));

function boundsOf(points) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const p of points) {
    if (p.lat < s) s = p.lat;
    if (p.lat > n) n = p.lat;
    if (p.lon < w) w = p.lon;
    if (p.lon > e) e = p.lon;
  }
  return [s, w, n, e];
}

function add(feature) {
  const props = feature.properties || {};
  const geometry = feature.geometry;
  if (!geometry) return;
  if (geometry.type === 'Point') {
    // Seuls les lieux habités servent (les autres points sont des nœuds de routes gardés par le filtre)
    const radius = PLACE_RADIUS[props.place];
    if (!radius) return;
    const [lon, lat] = geometry.coordinates;
    const index = elements.push({ type: 'node', lat, lon, tags: { place: props.place } }) - 1;
    addToTiles(index, lat, lon, lat, lon, radius);
    return;
  }
  if (geometry.type === 'LineString') {
    if (!props.highway && !props.waterway) return;
    const geom = toPoints(geometry.coordinates);
    if (geom.length < 2) return;
    const index = elements.push({ type: 'way', tags: tagsOf(props), geometry: geom, line: true }) - 1;
    // Une route longue ne va que dans les tuiles que ses segments touchent
    const margin = props.highway ? MARGIN.road : MARGIN.water;
    for (let i = 1; i < geom.length; i++) {
      const a = geom[i - 1], b = geom[i];
      addToTiles(index, Math.min(a.lat, b.lat), Math.min(a.lon, b.lon), Math.max(a.lat, b.lat), Math.max(a.lon, b.lon), margin);
    }
    return;
  }
  if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const outers = polygons.map((rings) => toPoints(rings[0])).filter((ring) => ring.length >= 4);
    if (!outers.length) return;
    if (props.building) {
      // Un bâtiment ne compte que par son centre (moyenne des points du contour extérieur)
      const ring = outers[0];
      const n = ring.length - 1;
      let lat = 0, lon = 0;
      for (let i = 0; i < n; i++) {
        lat += ring[i].lat;
        lon += ring[i].lon;
      }
      const center = { lat: lat / n, lon: lon / n };
      const index = elements.push({ type: 'way', tags: BUILDING_TAGS, center }) - 1;
      addToTiles(index, center.lat, center.lon, center.lat, center.lon, MARGIN.building);
      return;
    }
    if (!props.landuse && !props.natural) return;
    const tags = tagsOf(props);
    const element =
      outers.length === 1
        ? { type: 'way', tags, geometry: outers[0] }
        : { type: 'relation', tags, members: outers.map((ring) => ({ role: 'outer', geometry: ring })) };
    const index = elements.push(element) - 1;
    const [s, w, n, e] = boundsOf(outers.flat());
    addToTiles(index, s, w, n, e, MARGIN.area);
  }
}

// Route ou cours d'eau coupé aux segments qui touchent la tuile (avec sa marge) : une ou plusieurs lignes
function trim(element, box, margin) {
  const mid = (box.south + box.north) / 2;
  const dLat = margin / M_LAT, dLon = margin / mLon(mid);
  const s = box.south - dLat, n = box.north + dLat, w = box.west - dLon, e = box.east + dLon;
  const g = element.geometry;
  const pieces = [];
  let piece = null;
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1], b = g[i];
    const hit = Math.max(a.lat, b.lat) >= s && Math.min(a.lat, b.lat) <= n && Math.max(a.lon, b.lon) >= w && Math.min(a.lon, b.lon) <= e;
    if (hit) {
      if (!piece) pieces.push((piece = [a]));
      piece.push(b);
    } else piece = null;
  }
  return pieces.map((geometry) => ({ type: 'way', tags: element.tags, geometry }));
}

let lines = 0;
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const text = line.charCodeAt(0) === 0x1e ? line.slice(1) : line;
  if (!text.trim()) continue;
  lines++;
  try {
    add(JSON.parse(text));
  } catch {
    // Ligne illisible : ignorée
  }
}

let written = 0, bytes = 0, empty = 0;
const started = Date.now();
for (const [key, list] of byTile) {
  const [row, col] = key.split(':').map(Number);
  const box = tileBox(key, SIZE);
  const osm = { elements: [] };
  for (const index of list) {
    const element = elements[index];
    if (element.line) osm.elements.push(...trim(element, box, element.tags.highway ? MARGIN.road : MARGIN.water));
    else osm.elements.push(element);
  }
  const tile = buildTile(osm, box, DISTANCES, time);
  if (!tile.ways.length) {
    empty++;
    continue;
  }
  const data = gzipSync(JSON.stringify(tile), { level: 9 });
  mkdirSync(`${outDir}/${row}`, { recursive: true });
  writeFileSync(`${outDir}/${row}/${col}.json.gz`, data);
  written++;
  bytes += data.length;
}
console.error(
  `Bande ${south} ${west} ${north} ${east} : ${lines} objets lus, ${elements.length} gardés ; ` +
    `${written} tuiles (format ${TILE_FORMAT}), ${(bytes / 1024 / 1024).toFixed(1)} Mo compressés, ${empty} sans route ; ` +
    `calcul ${Math.round((Date.now() - started) / 1000)} s`
);
