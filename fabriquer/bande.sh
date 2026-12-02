#!/usr/bin/env bash
# Une bande : découpée en blocs (osmium extract), puis bloc après bloc :
# carte OpenStreetMap (PBF) → lignes GeoJSON (osmium export) → tuiles (decouper.mjs).
# Argument : nom de la bande (une ligne de bandes.txt)
set -euo pipefail
name="$1"
# En cas d'erreur : le dire dans le journal de GitHub, avec la fin des messages d'osmium
trap 'echo "ÉCHEC $name (ligne $LINENO)" >&2; tail -n 15 journaux/$name.*.txt >&2 || true' ERR
mkdir -p "blocs/$name"
osmium extract -c "blocs/$name.json" --strategy=smart "bandes/$name.osm.pbf" --overwrite \
  2> "journaux/$name.extract.txt"
rm "bandes/$name.osm.pbf"
while read -r file s w n e <&3; do
  osmium export "blocs/$name/$file" -c fabriquer/export.json -f geojsonseq -x print_record_separator=false \
    --geometry-types=point,linestring,polygon 2>> "journaux/$name.export.txt" \
    | node --max-old-space-size=3000 fabriquer/decouper.mjs "$s" "$w" "$n" "$e" site/v5
  rm "blocs/$name/$file"
done 3< "blocs/$name.txt"
echo "Bande $name terminée" >&2
