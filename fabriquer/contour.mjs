// contour.mjs : contour de la carte de Geofabrik (fichier .poly) → cases de tuiles entièrement couvertes.
// La carte de France de Geofabrik ne contient que la France (et une petite bordure), pas tout le rectangle de la zone :
// une case qui dépasse le contour n'a pas toutes ses routes. Seules les cases entièrement dans le contour sont
// publiées ; ailleurs (pays voisins, bord du contour), l'appli demande à Overpass (défaut trouvé le 02/12/2026).
// Format .poly : https://wiki.openstreetmap.org/wiki/Osmosis/Polygon_Filter_File_Format
import { readFileSync } from 'node:fs';

// Anneaux du contour : [{ hole, points: [[lon, lat], …] }]
export function readPoly(path) {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).map((l) => l.trim());
  const rings = [];
  let ring = null;
  for (const line of lines.slice(1)) {
    if (!line) continue;
    if (line === 'END') {
      if (ring) rings.push(ring);
      ring = null;
      continue;
    }
    if (!ring) {
      ring = { hole: line.startsWith('!'), points: [] };
      continue;
    }
    const [lon, lat] = line.split(/\s+/).map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat)) ring.points.push([lon, lat]);
  }
  if (!rings.length) throw new Error(`Contour vide : ${path}`);
  return rings;
}

function inRing(points, lon, lat) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function inContour(rings, lon, lat) {
  let inside = false;
  for (const ring of rings) {
    if (inRing(ring.points, lon, lat)) inside = ring.hole ? false : true;
  }
  return inside;
}

// Le segment [a, b] touche-t-il le rectangle ? (découpage de Liang-Barsky)
function segmentTouches([x0, y0], [x1, y1], w, s, e, n) {
  const dx = x1 - x0, dy = y1 - y0;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, x0 - w], [dx, e - x0], [-dy, y0 - s], [dy, n - y0]]) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

// Cases (rangée, colonne) entièrement dans le contour : le centre y est, et aucun bord du contour ne traverse la case.
// Renvoie { rangée: [début, fin, début, fin, …] } (colonnes, bornes comprises).
export function coveredCells(rings, size, [south, west, north, east]) {
  const edges = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.points.length; i++) edges.push([ring.points[i], ring.points[(i + 1) % ring.points.length]]);
  }
  const covered = {};
  const firstRow = Math.round(south / size), lastRow = Math.round(north / size) - 1;
  const firstCol = Math.round(west / size), lastCol = Math.round(east / size) - 1;
  for (let r = firstRow; r <= lastRow; r++) {
    const s = r * size, n = s + size;
    const rowEdges = edges.filter(([a, b]) => Math.max(a[1], b[1]) >= s && Math.min(a[1], b[1]) <= n);
    const ranges = [];
    for (let c = firstCol; c <= lastCol; c++) {
      const w = c * size, e = w + size;
      const ok = inContour(rings, w + size / 2, s + size / 2) && !rowEdges.some(([a, b]) => segmentTouches(a, b, w, s, e, n));
      if (!ok) continue;
      if (ranges.length && ranges[ranges.length - 1] === c - 1) ranges[ranges.length - 1] = c;
      else ranges.push(c, c);
    }
    if (ranges.length) covered[r] = ranges;
  }
  return covered;
}

export function isCovered(covered, row, col) {
  const ranges = covered[row];
  if (!ranges) return false;
  for (let i = 0; i < ranges.length; i += 2) if (col >= ranges[i] && col <= ranges[i + 1]) return true;
  return false;
}
