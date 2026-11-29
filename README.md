# applifaune-donnees

Tuiles de routes de l'application APPLIFAUNE (vigilance faune au volant), publiées sur GitHub Pages.

Pour chaque bout de route, une tuile dit si une forêt, un cours d'eau ou un pré la touche, et si elle est
en agglomération. Ces données servent au téléphone à calculer la vigilance, même sans réseau.

- Adresse : `https://repmick.github.io/applifaune-donnees/v5/<rangée>/<colonne>.json.gz`
  (cases de 0,05°, rangée = partie entière de latitude / 0,05, colonne = partie entière de longitude / 0,05).
- Sommaire : `v5/index.json` ; liste des tuiles : `v5/liste.json.gz`.
- Fabriquées chaque mois par GitHub Actions (`.github/workflows/tuiles.yml`) à partir de l'extrait France de
  Geofabrik. Les tuiles ne sont jamais enregistrées dans ce dépôt : chaque publication remplace tout le site.
- Le calcul est celui de l'appli : `fabriquer/roadTiles.js` est une copie de `src/roads/roadTiles.js`
  du dépôt de l'appli. **À recopier à chaque changement de ce fichier.**

Ce dépôt ne contient aucune donnée des conducteurs : seulement des données OpenStreetMap, déjà publiques.

## Licence

Données © les contributeurs d'OpenStreetMap, disponibles sous la licence ODbL (Open Database License) :
https://www.openstreetmap.org/copyright. Les tuiles sont une base de données dérivée, publiée sous la même licence.
