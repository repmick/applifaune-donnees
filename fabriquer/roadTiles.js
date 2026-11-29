// Routes autour de toi (borne 6) : découpées en « tuiles » carrées d'OpenStreetMap, gardées sur le téléphone,
// pour savoir sur quel type de route tu roules, si une forêt la touche et si tu es en agglomération, même sans réseau.
// Fonctions sans dépendance (testables sur PC) : requête, compactage, lecture.
//
// Une tuile compacte : { v, box, time, ways: [[classe, numéro, points, drapeaux]] }
//  - classe : 'M' autoroute, 'N' nationale, 'D' départementale et autres voies, 'R' rue (agglomération)
//  - points : latitudes et longitudes × 100 000, en écarts successifs (petit à garder)
//  - drapeaux : un caractère par segment (base 32), somme de : 1 forêt à moins de 50 m, 2 agglomération,
//    4 cours d'eau à moins de 50 m, 8 pré ou champ à moins de 50 m, 16 forêt à moins de 200 m
// Format 2 (04/11/2026) : cours d'eau, prés et champs. Format 3 (04/11/2026) : agglomération élargie (zones commerciales,
// routes limitées à 50 km/h ou marquées « urbaines »). Les tuiles d'un ancien format sont retéléchargées.

// Format 4 (05/11/2026, essai en voiture) : villages et hameaux reconnus par leur point « place » d'OpenStreetMap.
// Format 5 (29/11/2026, MODELE_RISQUE §8 point 14) : agglomération aussi par les bâtiments au bord de la route
// (au moins 5 bâtiments à moins de 60 m, sur au moins 200 m d'affilée) ; le rayon autour d'un hameau ou d'un
// voisinage ne suffit plus (règle A, Mickael) : c'est le bâti qui décide. Les bâtiments ne sont comptés que dans
// nos tuiles fabriquées à l'avance (outils/tuiles/) ; une tuile demandée à Overpass par le téléphone n'en a pas
// (requête trop lourde) : ses hameaux restent alors en campagne, ce qui garde l'alerte.
export const TILE_FORMAT = 5;
export const FLAG = { forest: 1, town: 2, water: 4, field: 8, forestNear: 16 };
const SCALE = 1e5;
const EARTH = 6371000;
const RAD = Math.PI / 180;

// Clé et cadre de la tuile qui contient un point (taille en degrés)
export function tileKeyAt(latitude, longitude, size) {
  return `${Math.floor(latitude / size)}:${Math.floor(longitude / size)}`;
}

export function tileBox(key, size) {
  const [row, col] = key.split(':').map(Number);
  return { south: row * size, west: col * size, north: (row + 1) * size, east: (col + 1) * size };
}

// Tuiles autour d'un point, la plus proche d'abord
export function tilesAround(latitude, longitude, size, ring) {
  const row = Math.floor(latitude / size);
  const col = Math.floor(longitude / size);
  const keys = [];
  for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) keys.push([dr, dc]);
  keys.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]));
  return keys.map(([dr, dc]) => `${row + dr}:${col + dc}`);
}

// Requête Overpass : routes avec leur géométrie, forêts, zones bâties, cours d'eau, prés et champs
// (géométrie complète, pour savoir si un point est dedans)
const ROAD_CLASSES =
  'motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|road|residential|living_street';

// buildings : true pour compter aussi les bâtiments (centre seulement), pour nos tuiles fabriquées à l'avance
export function tileQuery(box, { buildings = false } = {}) {
  const b = `${box.south},${box.west},${box.north},${box.east}`;
  return (
    `[out:json][timeout:${buildings ? 180 : 90}];` +
    `way["highway"~"^(${ROAD_CLASSES})$"](${b});out tags geom;` +
    (buildings ? `way["building"](${b});out center;` : '') +
    `(way["landuse"="forest"](${b});way["natural"="wood"](${b});relation["landuse"="forest"](${b});relation["natural"="wood"](${b}););out tags geom;` +
    `(way["landuse"~"^(residential|commercial|retail)$"](${b});relation["landuse"~"^(residential|commercial|retail)$"](${b}););out tags geom;` +
    `way["waterway"~"^(river|stream|canal)$"](${b});out tags geom;` +
    `(way["landuse"~"^(meadow|farmland|grass)$"](${b});way["natural"="grassland"](${b});relation["landuse"~"^(meadow|farmland)$"](${b}););out tags geom;` +
    `node["place"~"^(city|town|village|hamlet|suburb|neighbourhood)$"](${b});out body;`
  );
}

// Rayon autour du point d'un lieu habité, compté comme agglomération (choix d'APPLIFAUNE, essai du 05/11/2026 :
// beaucoup de villages ne sont pas dessinés comme « zone bâtie » dans OpenStreetMap). Depuis le format 5, plus de
// rayon pour les hameaux (120 m) ni les voisinages (150 m) : 79 km de routes de la zone d'essai passaient à × 0,1
// par ce seul rayon, le bâti n'en confirmait que 10,7 km (simulation du 28/11/2026).
const PLACE_RADIUS = { city: 1500, town: 800, suburb: 300, village: 300 };

// Agglomération par le bâti (simulation du 28/11/2026, outils/tuiles/simulation-batiments.mjs ; choix de Mickael) :
// un point de route est « bâti » s'il a au moins BUILT_MIN bâtiments à moins de BUILT_NEAR mètres, et la route est
// en agglomération sur les suites d'au moins BUILT_LENGTH mètres bâtis d'affilée (une ferme isolée ne compte pas).
export const BUILT = { near: 60, min: 5, length: 200, step: 20 };

// Centres des bâtiments rangés dans une grille de cases de BUILT.near mètres, pour compter vite
function buildingGrid(elements, m) {
  const grid = new Map();
  for (const e of elements) {
    if (e.type !== 'way' || !e.tags?.building || !e.center) continue;
    const key = `${Math.floor((e.center.lat * m.y) / BUILT.near)}:${Math.floor((e.center.lon * m.x) / BUILT.near)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(e.center);
  }
  return grid;
}

function buildingsNear(lat, lon, grid, m) {
  const row = Math.floor((lat * m.y) / BUILT.near), col = Math.floor((lon * m.x) / BUILT.near);
  let n = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      for (const b of grid.get(`${row + dr}:${col + dc}`) || []) {
        if (Math.hypot((b.lon - lon) * m.x, (b.lat - lat) * m.y) <= BUILT.near) n++;
      }
    }
  }
  return n;
}

// Segments d'une route en agglomération par le bâti : tableau de booléens, un par segment
function builtSegments(g, grid, m) {
  const marks = new Array(g.length - 1).fill(false);
  if (!grid.size) return marks;
  let run = [], runLength = 0;
  const close = () => {
    if (runLength >= BUILT.length) for (const i of run) marks[i] = true;
    run = [];
    runLength = 0;
  };
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1], b = g[i];
    const length = Math.hypot((b.lon - a.lon) * m.x, (b.lat - a.lat) * m.y);
    const steps = Math.max(1, Math.ceil(length / BUILT.step));
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      if (buildingsNear(a.lat + t * (b.lat - a.lat), a.lon + t * (b.lon - a.lon), grid, m) >= BUILT.min) {
        if (run[run.length - 1] !== i - 1) run.push(i - 1);
        runLength += length / steps;
      } else close();
    }
  }
  close();
  return marks;
}
function placesOf(elements) {
  return elements
    .filter((e) => e.type === 'node' && PLACE_RADIUS[e.tags?.place])
    .map((e) => ({ lat: e.lat, lon: e.lon, radius: PLACE_RADIUS[e.tags.place] }));
}
function nearPlace(lat, lon, places, m) {
  return places.some((p) => Math.hypot((p.lon - lon) * m.x, (p.lat - lat) * m.y) <= p.radius);
}

// Classe d'une route d'après OpenStreetMap et son numéro (A…, N…)
function roadClass(tags) {
  const highway = tags.highway;
  const ref = (tags.ref || '').toUpperCase();
  if (highway.startsWith('motorway') || /^A\s?\d/.test(ref)) return 'M';
  if (/^(RN|N)\s?\d/.test(ref)) return 'N';
  if (highway === 'residential' || highway === 'living_street') return 'R';
  return 'D';
}

// Route d'agglomération d'après ses étiquettes : limitée à 50 km/h ou moins, ou marquée « urbaine »
// (en France, 50 km/h est la limite en agglomération ; hors agglomération elle est de 80 ou 90 km/h)
function urban(tags) {
  const speed = parseInt(tags.maxspeed, 10);
  if (speed > 0 && speed <= 50) return true;
  return ['maxspeed', 'maxspeed:type', 'source:maxspeed', 'zone:maxspeed'].some((key) => /urban/i.test(tags[key] || '') && !/rural/i.test(tags[key] || ''));
}

// Mètres par degré, autour d'une latitude (plan local, suffisant à l'échelle d'une tuile)
function metersPerDegree(latitude) {
  return { y: EARTH * RAD, x: EARTH * RAD * Math.cos(latitude * RAD) };
}

// Anneaux extérieurs d'une forêt ou d'une zone bâtie (les trous intérieurs sont ignorés : petite surestimation)
function outerRings(element) {
  if (element.type === 'way' && element.geometry) return [element.geometry];
  if (element.type === 'relation' && element.members) {
    return element.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry);
  }
  return [];
}

function ringBox(ring) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const p of ring) {
    if (p.lat < s) s = p.lat;
    if (p.lat > n) n = p.lat;
    if (p.lon < w) w = p.lon;
    if (p.lon > e) e = p.lon;
  }
  return { s, w, n, e };
}

// Le point est-il dans l'anneau (anneau fermé) ?
function inside(lat, lon, ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.lat > lat !== b.lat > lat && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon) yes = !yes;
  }
  return yes;
}

// Distance en mètres du point au bord de l'anneau
function distanceToRing(lat, lon, ring, m) {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1].lon - lon) * m.x, ay = (ring[i - 1].lat - lat) * m.y;
    const bx = (ring[i].lon - lon) * m.x, by = (ring[i].lat - lat) * m.y;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
}

function prepareAreas(elements) {
  const areas = [];
  for (const element of elements) {
    for (const ring of outerRings(element)) {
      // Une surface (forêt, pré…) est un anneau fermé ; un cours d'eau est une simple ligne (on mesure sa distance)
      if (ring.length < 2) continue;
      const closed = ring.length >= 4 && ring[0].lat === ring[ring.length - 1].lat && ring[0].lon === ring[ring.length - 1].lon;
      areas.push({ ring, closed, box: ringBox(ring) });
    }
  }
  return areas;
}

// Le point touche-t-il une de ces surfaces (dedans, ou à moins de « margin » mètres du bord) ?
function touches(lat, lon, areas, margin, m) {
  const dLat = margin / m.y, dLon = margin / m.x;
  for (const area of areas) {
    const b = area.box;
    if (lat < b.s - dLat || lat > b.n + dLat || lon < b.w - dLon || lon > b.e + dLon) continue;
    if (area.closed && inside(lat, lon, area.ring)) return true;
    if (margin > 0 && distanceToRing(lat, lon, area.ring, m) <= margin) return true;
  }
  return false;
}

// Points d'essai le long d'un segment : les deux bouts et un point tous les 25 m
function samples(a, b, m) {
  const length = Math.hypot((b.lon - a.lon) * m.x, (b.lat - a.lat) * m.y);
  const steps = Math.max(1, Math.ceil(length / 25));
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push({ lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) });
  }
  return out;
}

// Réponse Overpass → tuile compacte.
// distances : { touch: 50 (forêt, cours d'eau, pré ou champ qui touchent la route), near: 200 (forêt proche, pour la mosaïque) }
export function buildTile(osm, box, distances, time = Date.now()) {
  const elements = osm.elements || [];
  const isForest = (t) => t && (t.landuse === 'forest' || t.natural === 'wood');
  const isTown = (t) => t && ['residential', 'commercial', 'retail'].includes(t.landuse);
  const isWater = (t) => t && ['river', 'stream', 'canal'].includes(t.waterway);
  const isField = (t) => t && (['meadow', 'farmland', 'grass'].includes(t.landuse) || t.natural === 'grassland');
  const forests = prepareAreas(elements.filter((e) => isForest(e.tags)));
  const towns = prepareAreas(elements.filter((e) => isTown(e.tags)));
  const places = placesOf(elements);
  const waters = prepareAreas(elements.filter((e) => e.type === 'way' && isWater(e.tags)));
  const fields = prepareAreas(elements.filter((e) => isField(e.tags)));
  const m = metersPerDegree((box.south + box.north) / 2);
  const buildings = buildingGrid(elements, m);
  const { touch, near } = distances;

  const ways = [];
  for (const element of elements) {
    if (element.type !== 'way' || !element.tags?.highway || !element.geometry || element.geometry.length < 2) continue;
    const cls = roadClass(element.tags);
    const g = element.geometry;
    const coords = [];
    let lastLat = 0, lastLon = 0;
    for (const p of g) {
      const lat = Math.round(p.lat * SCALE), lon = Math.round(p.lon * SCALE);
      coords.push(lat - lastLat, lon - lastLon);
      lastLat = lat;
      lastLon = lon;
    }
    const built = builtSegments(g, buildings, m);
    let flags = '';
    for (let i = 1; i < g.length; i++) {
      const points = samples(g[i - 1], g[i], m);
      const any = (areas, margin) => points.some((p) => touches(p.lat, p.lon, areas, margin, m));
      const forest = any(forests, touch);
      let flag = 0;
      if (forest) flag += FLAG.forest;
      if (cls === 'R' || urban(element.tags) || built[i - 1] || any(towns, 0) || points.some((p) => nearPlace(p.lat, p.lon, places, m))) flag += FLAG.town;
      if (any(waters, touch)) flag += FLAG.water;
      if (any(fields, touch)) flag += FLAG.field;
      if (forest || any(forests, near)) flag += FLAG.forestNear;
      flags += flag.toString(32);
    }
    ways.push([cls, element.tags.ref || '', coords, flags]);
  }
  // b : 1 si les bâtiments ont été comptés (nos tuiles), 0 sinon (tuile demandée à Overpass par le téléphone)
  return { v: TILE_FORMAT, box, time, b: buildings.size ? 1 : 0, ways };
}

// Tuile compacte → segments prêts à chercher : [{ a, b, cls, ref, forest, town, water, field, forestNear }] en degrés
export function readTile(tile) {
  const segments = [];
  for (const [cls, ref, coords, flags] of tile.ways) {
    let lat = 0, lon = 0;
    const points = [];
    for (let i = 0; i < coords.length; i += 2) {
      lat += coords[i];
      lon += coords[i + 1];
      points.push({ latitude: lat / SCALE, longitude: lon / SCALE });
    }
    for (let i = 1; i < points.length; i++) {
      const flag = parseInt(flags[i - 1] || '0', 32);
      segments.push({
        a: points[i - 1],
        b: points[i],
        cls,
        ref,
        forest: (flag & FLAG.forest) !== 0,
        town: (flag & FLAG.town) !== 0,
        water: (flag & FLAG.water) !== 0,
        field: (flag & FLAG.field) !== 0,
        forestNear: (flag & FLAG.forestNear) !== 0,
      });
    }
  }
  return segments;
}
