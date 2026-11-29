#!/usr/bin/env bash
# Une bande : carte OpenStreetMap (PBF) → lignes GeoJSON (osmium export) → tuiles (decouper.mjs)
# Arguments : fichier sud ouest nord est (une ligne de coeurs.txt)
set -euo pipefail
file="$1"; shift
osmium export "bandes/$file" -c fabriquer/export.json -f geojsonseq -x print_record_separator=false \
  --geometry-types=point,linestring,polygon 2> "journaux/$file.export.txt" \
  | node --max-old-space-size=4500 fabriquer/decouper.mjs "$@" site/v5
