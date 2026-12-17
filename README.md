# CSV Studio

Application 100 % côté navigateur pour dédoublonner, rapprocher et nettoyer des CSV. Aucun backend, aucune donnée n'est envoyée sur le réseau. Fonctionne hors ligne après le premier chargement ; le travail en cours est persisté localement (IndexedDB) et retrouvé à la réouverture de l'onglet.

## Lancer le projet

```bash
bun install       # installe les 3 workspaces (packages/core, apps/web, apps/mcp)
bun run dev       # serveur de dev Vite (apps/web)
bun run test      # tests du moteur et du script de livrables (Vitest, tous workspaces)
bun run build     # typecheck de packages/core puis build de production d'apps/web
bun run samples   # régénère samples/ (CSV, ReportSpec, PDF brouillon/officiel de démonstration)
```

## Monorepo

Workspaces Bun : `packages/core` (moteur pur, aucune dépendance React/DOM/navigateur — types,
opérations, agrégation, validation de `Recipe`/`ReportSpec`, parseurs CSV), `apps/web` (l'app,
consomme `@csv-studio/core`), `apps/mcp` (serveur MCP stdio — voir ci-dessous et `CLAUDE.md` pour
le détail de la répartition).

## Serveur MCP (`apps/mcp/`)

Serveur MCP **stdio local uniquement** : lit des fichiers CSV sur le disque, n'ouvre aucune
connexion sortante. Transport JSON-RPC 2.0 écrit à la main (aucun SDK MCP ajouté). Six outils —
`profile_csv`, `preview_pipeline`, `apply_pipeline`, `match_files`, `find_duplicates` (exact, normalisé ou approché),
`build_report` — chacun réutilisant directement les fonctions déjà testées de `@csv-studio/core`.
Toute réponse est bornée : jamais une table entière, toujours un résumé, un échantillon plafonné
(30 lignes par défaut, 200 au plafond configurable) et le total réel annoncé avec un indicateur de
troncature. Les écritures (`apply_pipeline`, `match_files` avec un chemin de sortie) n'écrasent
jamais un fichier existant sans `overwrite: true`, et restent confinées au répertoire de travail
passé au démarrage.

```bash
bun run apps/mcp/src/index.ts /chemin/vers/le/répertoire/de/travail
```

Le pont app ↔ MCP décrit dans le prompt de conception est construit : le bouton « Copier pour un
assistant » de l'app (voir plus bas) copie un profil de colonnes dans le même esprit que
`profile_csv`, mais enrichi d'un échantillon de lignes anonymisé et du format `ReportSpec` attendu
— un assistant qui n'a pas accès au serveur MCP peut quand même écrire un `ReportSpec` valide à
partir de ce seul texte collé.

## État actuel

- **Moteur** (`packages/core/src/engine/`) : types, registre d'opérations, rejeu, undo/redo, édition en place du pipeline, profil de colonnes, recette + remappage par nom (y compris pour un rapprochement à deux fichiers). Testé (Vitest).
- **Colonnes / normalisation / filtres** : renommer, réordonner (glisser l'en-tête), supprimer (avec confirmation), masquer/afficher, dupliquer ; ajout de colonne (constante, concaténation, extraction, numérotation, expression simple) ; normalisation (trim, espaces, casse, accents, ponctuation, chiffres seuls, écraser ou nouvelle colonne) ; filtres avec groupes ET/OU, opérateurs selon le type détecté, aperçu du nombre de lignes concernées avant d'appliquer.
- **Doublons** : détection par groupe (clés libres, comparaison exacte ou normalisée), bloc par groupe avec cellules divergentes surlignées, action par défaut ou par groupe, export des doublons vers une nouvelle table.
  - **Valeur à garder par colonne** : pour chaque colonne qui diffère dans un groupe, une règle décide de la valeur de la ligne gardée — valeur prioritaire (ex. « oui » l'emporte sur « non », casse et accents ignorés), 1re/dernière valeur non vide, plus grand/petit nombre, somme, date la plus récente/ancienne, texte le plus long, valeur la plus fréquente, concaténation des valeurs distinctes. Règles **pré-remplies** d'après les valeurs (oui/non → valeur positive en priorité, date → la plus récente, nombre → le plus grand, texte → 1re non vide), modifiables.
  - **Garder selon un critère** : la ligne gardée est celle dont une colonne (date ou nombre) est la plus grande ou la plus petite.
  - **Aperçu et choix au clic** : chaque groupe montre la ligne « Résultat » ; cliquer une cellule en rouge force cette valeur pour ce groupe seulement (prime sur les règles).
  - **Traçabilité** : colonne optionnelle « nombre de doublons » (taille du groupe d'origine) et bouton « Archiver les lignes supprimées » (nouvel onglet).
  - **Doublons approchés** (comparaison « Approchée ») : « Jean Dupont », « Jean Dupond » et « Dupont Jean » regroupés selon une ressemblance minimale réglable (même score que le rapprochement flou), ordre des mots indifférent en option, colonnes devant être identiques en option (ex. la ville). Chaque groupe affiche sa ressemblance ; l'action **Pas un doublon** écarte un faux positif. Calcul par voisinage trié (chaque ligne comparée à ses 40 voisines après tri, dans les deux sens) : rapide sur de grosses tables, au prix de rares rapprochements manqués.
  Tout est enregistré dans l'étape `deduplicate` : annulable, rejouable et portable dans une recette (colonnes par nom).
- **Rapprochement exact et flou** (bouton « Rapprocher ») : import d'un second fichier, paires de colonnes-clés, collisions de noms, jointure gauche/interne, cas 1→N (première/agrégation/signalement). En mode flou : normalisation + comparaison par jetons non ordonnés, score Jaro-Winkler/Levenshtein, blocage obligatoire, deux seuils, écran de validation manuelle pair-à-pair (Valider/Rejeter/Passer au clavier). Les décisions manuelles sont indexées par valeurs de clé normalisées et voyagent avec la recette. Le résumé indique aussi combien de lignes du **fichier de droite** n'ont jamais été retenues par personne (utile quand le fichier de droite est plus petit que le fichier de gauche) : un écran dédié liste ces lignes, permet de les exporter, ou d'apparier manuellement l'une d'elles à une ligne de gauche précise — même si le blocage les avait exclues de toute comparaison automatique.
- **Normalisation des clés avant comparaison** : chaque paire de colonnes-clés (rapprochement exact) et chaque critère de blocage (rapprochement flou) a son propre mode — *brute* (comparaison telle quelle), *texte* (casse, accents, ponctuation, espaces ignorés) ou *date* (« 19/07/2026 », « 19-07-2026 », « 9/7/2026 » et « 2026-07-19 » sont reconnus comme la même date, quel que soit le séparateur ou le zéro-padding). Par défaut « texte » pour toute nouvelle paire — s'ajuste par colonne, pas globalement, puisqu'une clé composite mélange souvent un champ texte et un champ date.
- **Ajouter des lignes depuis un fichier** (bouton « Ajouter des lignes ») : importe un second fichier et, pour chaque colonne de la table active, permet de choisir la colonne correspondante à copier (pré-rempli par similarité de nom) ; les lignes du fichier importé sont ajoutées à la fin, les colonnes non mappées restent vides sur ces nouvelles lignes. Distinct du rapprochement : celui-ci ajoute des *colonnes*, celui-là ajoute des *lignes*.
- **Second fichier depuis un onglet déjà ouvert** : dans « Rapprocher » et « Ajouter des lignes », en plus de l'import depuis le disque, un sélecteur liste tous les onglets ouverts, du projet actuel comme des autres projets. Deux réglages : les données **telles qu'affichées** (après le pipeline de cet onglet, calculées dans le Worker) ou son **fichier d'origine** ; une **copie figée** (copiée une fois, comme un fichier importé) ou un **lien vivant** (recalculé depuis l'onglet à chaque rejeu — modifier l'onglet lié met à jour le résultat). Un lien qui créerait une boucle entre onglets est refusé dès le choix ; si l'onglet lié est fermé ou son projet supprimé, la dernière copie est utilisée et un bandeau le signale, avec un bouton pour retirer le lien et garder la copie. Logique dans `apps/web/src/lib/linkedTables.ts` — le moteur n'en sait rien, la table auxiliaire est simplement remplacée sous le même `id` avant le rejeu.
- **Persistance & recettes** : l'espace de travail (tables, pipelines, fichiers de droite) est sauvegardé dans IndexedDB (Dexie) à chaque changement et restauré au chargement. Une recette (pipeline sans données) peut être enregistrée (Dexie + export `.json`) et rechargée sur un autre fichier via un écran de remappage — colonnes principales et, le cas échéant, colonnes du second fichier d'un rapprochement ou d'un ajout de lignes, chacune pré-remplie par similarité de nom mais jamais devinée silencieusement.
- **Web Worker** (`apps/web/src/worker/`) : le rejeu du pipeline, le calcul des groupes de doublons, le rapprochement (exact et flou) et l'aperçu du générateur de graphiques (profil + agrégation) tournent hors du thread principal, jamais l'UI ne gèle. Barre de progression (réelle pour le rapprochement flou — le calcul le plus coûteux — indéterminée ailleurs), affichée seulement au-delà de 150 ms. Annulation de l'aperçu flou en cours dès que la config change. Détail de la conception dans `WEB_WORKER.md`.
- **Résumer (agrégation / tableau croisé)** (bouton « Résumer ») : opération `summarize` qui produit une table dérivée à une granularité différente — regroupement sur une ou plusieurs colonnes (chacune avec sa propre normalisation brute/texte/date), agrégats (`count`, `countDistinct`, `countNonEmpty`, `sum`, `avg`, `min`, `max`, `median`, `first`, `concat`), binning numérique en tranches (largeur fixe, nombre de tranches, ou bornes explicites) et regroupement d'une colonne de dates par période (`date_period` : jour, semaine ISO, mois, trimestre, année ; dates JJ/MM/AAAA ou AAAA-MM-JJ, séparateurs `/ - .`) — les tranches et périodes vides restent visibles avec un compte de zéro et gardent leur ordre naturel (au-delà de 1 000 périodes entre la première et la dernière date, typiquement à cause d'une date aberrante, seules les périodes observées sont gardées ; une valeur non reconnue comme date est isolée sous « (date invalide) »). Parsing de nombre tolérant à la virgule décimale française et aux espaces de milliers (normal, insécable, fine insécable) ; une cellule vide est exclue d'une moyenne, jamais comptée comme zéro. Comme toute autre étape, c'est rejouable/désactivable/annulable et calculé dans le Worker.
- **Supprimer des lignes** : case à cocher par ligne (et « tout sélectionner ») dans la grille, puis « Supprimer » ajoute une étape `delete_rows` au pipeline — rejouable/désactivable/annulable comme toute étape, la table source n'est jamais modifiée. Comme `edit_cells`, cette étape vise des lignes précises de ce fichier et ne peut pas être rejouée depuis une recette (refus explicite au chargement).
- **Créer un graphique** (bouton « Graphique ») : choix du type (barres verticales/horizontales, barres empilées, ligne, camembert, anneau, histogramme), de la colonne d'axe et de son adaptation (brute, texte normalisé, tranches numériques, périodes de date — proposé par défaut pour une colonne détectée comme date), d'une ou plusieurs séries agrégées ; aperçu SVG en direct calculé dans le Worker, puis export PDF d'un `ReportSpec` à un seul bloc. L'aperçu écran et le PDF partagent la même géométrie (`reportGeometry.ts`) mais pas les mêmes teintes : le PDF garde sa palette échelonnée en luminance pour l'impression noir et blanc.
- **Transformer** (menu à côté de « Colonne », pré-rempli avec les colonnes sélectionnées) : **rechercher / remplacer** (partout dans la cellule, cellule entière ou expression régulière avec `$1`, sur toutes les colonnes ou une sélection, aperçu du nombre de cellules touchées) ; **découper une colonne** (sur un séparateur — la dernière colonne garde le reste — ou un motif à groupes, aperçu sur les premières valeurs) ; **remplir les cellules vides** (valeur du dessus, valeur fixe ou autre colonne) ; **convertir des dates** vers un gabarit (`DD/MM/YYYY`, `YYYY-MM-DD`, `D MMMM YYYY`…, source JJ/MM ou MM/JJ précisée explicitement, valeurs non reconnues laissées intactes et comptées) ; **tableau croisé** (`pivot` : une ligne par clé, une colonne par valeur, mêmes agrégats que « Résumer », 500 colonnes au plus, case sans donnée laissée vide) et **colonnes en lignes** (`unpivot`). Chaque transformation est une étape de pipeline comme les autres (rejouable, annulable, enregistrée dans les recettes).
- **Contrôler les lignes** (menu « Transformer ») : règles par colonne — obligatoire, nombre de caractères, entier ou nombre (avec bornes), date, liste de valeurs, motif, sans doublon — avec message personnalisable. L'étape `validate_rows` ajoute une colonne « Contrôle » listant les règles non respectées de chaque ligne (une cellule vide n'est contrôlée que par « obligatoire ») ; les lignes en faute sont surlignées dans la grille et un bandeau propose d'**exporter les lignes à corriger** (CSV ou Excel). Aucune donnée n'est modifiée.
- **Comparer deux versions** (bouton « Comparer ») : l'onglet actif (tel qu'affiché) face à un fichier importé ou un autre onglet ouvert ; lignes appariées par une ou plusieurs colonnes clés, autres colonnes par leur nom ; lignes ajoutées, supprimées et cellules modifiées (avant / après), colonnes apparues ou disparues, clés en double signalées. Option « ignorer majuscules, accents et espaces ». Le détail s'exporte en CSV ou s'ouvre dans un nouvel onglet. Calcul dans le Worker (`packages/core/src/engine/compare.ts`), aucune étape ajoutée au pipeline.
- **Notes d'étape** : chaque étape du pipeline peut porter une note libre (« pourquoi »), modifiable depuis la barre latérale ; elle est reprise dans le rapport `.txt`, la traçabilité du PDF brouillon et les recettes.
- **Recette en lot** (bouton « Recette en lot ») : une recette appliquée à plusieurs fichiers (CSV ou Excel) d'un coup. Remappage automatique : un fichier dont une colonne attendue manque est écarté, une correspondance de nom seulement approchée n'est appliquée que si l'on coche la case correspondante. Sortie au choix : un onglet par fichier (pipeline modifiable ensuite) ou une archive `.zip` de résultats (CSV ou Excel) avec un `_rapport.txt`. Une recette qui demande un second fichier (rapprochement, ajout de lignes) est refusée en lot.
- **Excel (.xlsx)** : import depuis l'écran d'accueil (une table par feuille non vide) et partout où l'on choisit un second fichier (première feuille) ; export depuis « Exporter ». Toute valeur devient une chaîne : nombres avec la précision d'Excel, dates en JJ/MM/AAAA (heure ajoutée si présente), formules remplacées par leur résultat. À l'export, les cellules sont écrites en texte pour garder zéros initiaux et dates intacts. Bibliothèque `exceljs`, chargée seulement au premier usage.
- **Affichage en FCFA** : bouton « Afficher en FCFA » sur les colonnes sélectionnées — « 1 250 000 FCFA », arrondi à l'entier. Affichage seulement : la valeur d'origine reste visible au survol et c'est elle qui part à l'export et dans les calculs.
- **Format `ReportSpec` (moteur seulement, pas encore d'UI)** : `packages/core/src/engine/reportSpec.ts` définit un format de rapport JSON portable, sœur de `Recipe` — mêmes principes (colonnes référencées par nom, `expectedColumns`, remappage obligatoire pré-rempli par similarité). Cinq types de blocs : `text`, `kpi_row`, `chart` (barres verticales/horizontales, barres empilées, lignes, secteurs/anneau, histogramme — le champ `summarize` d'un bloc `chart` est passé tel quel à l'opération `summarize`, aucun recalcul séparé), `table` (avec filtre et troncature `maxRows`), `page_break`. `validateReportSpec` collecte toutes les erreurs d'un document malformé en un seul passage, avec un chemin JSON précis par erreur (ex. `blocks[2].summarize.groupBy[0].column`) plutôt qu'un échec silencieux.
- **Export PDF (bouton « Rapport PDF »)** : colle ou importe un `ReportSpec` JSON (voir plus bas), mappe ses colonnes attendues sur la table active (même écran de remappage que les recettes), choisis le mode, télécharge le PDF. Rendu vectoriel réel (texte sélectionnable, pas de capture d'écran) via `@react-pdf/renderer`, graphiques dessinés avec `d3-scale`/`d3-shape` dans une couche géométrique commune sans DOM (`reportGeometry.ts`) — un futur aperçu écran consommerait cette même couche. Police Liberation Sans embarquée en local (aucune requête vers un tiers — le seul fetch est le chargement de cette police, strictement same-origin, depuis le bundle de l'app lui-même), séries de graphique distinguables imprimées en noir et blanc. Deux modes : **brouillon** (filigrane, bloc de traçabilité complet — fichiers sources, recette, étapes du pipeline avec comptes d'entrée/sortie, appariements auto/manuels, non-appariés) et **officiel** (en-tête avec nom de structure, pagination réelle, traçabilité condensée en pied de page). Les deux modes produisent strictement les mêmes chiffres, seule la présentation change. L'éditeur de rapport WYSIWYG (glisser-déposer des blocs, ajouter un graphique depuis l'UI) reste hors périmètre — le `ReportSpec` s'écrit à la main ou se génère via un assistant (le serveur MCP, `build_report`/`profile_csv`).
- **Copier pour un assistant (bouton « Copier pour un assistant »)** : copie dans le presse-papiers
  un texte Markdown pensé pour être collé à un assistant IA qui doit écrire un `ReportSpec` — le
  profil de chaque colonne (nom, type détecté, taux de remplissage, nombre de valeurs distinctes,
  types d'anomalie sans les exemples réels), un échantillon de 3 lignes **anonymisées** (le contenu
  est fictif mais la forme est fidèle : même longueur de texte, même séparateur décimal, même
  format de date exact — `anonymize.ts`, testé), et un rappel condensé du format `ReportSpec`
  (`REPORT_SPEC_FORMAT_GUIDE`). Aucune valeur réelle de la table n'y figure jamais.
- **Livrables de démonstration (`samples/`)** : générés par `bun run samples` (`apps/web/scripts/generateSamples.ts`) — un jeu de données synthétique reproductible de 500 candidats (`candidats-session-juillet-2026.csv`, avec accents, valeurs manquantes, doublons volontaires exacts et quasi-exacts), passé par un vrai pipeline de dédoublonnage puis résumé par un `ReportSpec` de démonstration à 7 blocs (`report-spec.json`), exporté en `rapport-brouillon.pdf` et `rapport-officiel.pdf`. Ces fichiers illustrent bout en bout la chaîne CSV → pipeline → ReportSpec → PDF sur un cas réaliste, pas un exemple jouet. Les deux PDF embarquent un horodatage réel, donc les régénérer change toujours leurs octets même sans changement de comportement ; le CSV et le JSON, eux, sont strictement reproductibles (graine fixe).
- **Pas encore fait** : éditeur de rapport WYSIWYG (le `ReportSpec` s'importe en JSON, aucune UI de construction visuelle de blocs).

## Modèle du moteur

- `Table` : colonnes (`ColumnId` stable) + lignes (toutes les valeurs en `string`). La table source n'est jamais mutée.
- `Operation` : `{ id, type, enabled, params, label?, note? }`, params référencent toujours les colonnes par `ColumnId`, jamais par nom. `note` est un commentaire libre de l'utilisateur, jamais interprété.
- `Pipeline` : liste ordonnée de `PipelineStep` + un `cursor`. Undo/redo = déplacer `cursor`. Désactiver/modifier/supprimer une étape au milieu recalcule tout depuis la table source (`replay`).
- `Recipe` : le pipeline exporté en JSON, sans données. Les colonnes y sont référencées **par nom** (portable d'un fichier à l'autre) ; le rejeu passe par un écran de remappage nom → colonne réelle. Une étape `enrich_join` ou `append_rows` porte en plus un bloc `secondary` (nom et colonnes attendues du second fichier), remappé séparément au rejeu.

## Format d'une recette (JSON)

```json
{
  "id": "…",
  "name": "Rapprochement présence + notes",
  "formatVersion": 1,
  "createdAt": "2026-07-30T10:00:00.000Z",
  "expectedColumns": ["nom", "prenom", "date_naissance"],
  "steps": [
    {
      "type": "normalize_columns",
      "note": "Les noms arrivent en minuscules depuis l'export du rectorat",
      "enabled": true,
      "params": { "columnNames": ["nom"], "steps": ["trim", "upper"], "mode": "overwrite" }
    },
    {
      "type": "enrich_join",
      "enabled": true,
      "params": {
        "matchStrategy": "exact",
        "keyPairs": [{ "leftName": "nom", "rightName": "nom_complet", "normalization": "text" }],
        "copyColumns": [{ "rightName": "nb_presences", "asName": "nb_presences" }],
        "collision": "suffix",
        "joinType": "left",
        "multiMatch": "first"
      },
      "secondary": { "tableName": "presence", "expectedColumns": ["nom_complet", "nb_presences"] }
    }
  ]
}
```

Au chargement sur un nouveau fichier, chaque nom dans `expectedColumns` (et, pour une étape `enrich_join` ou `append_rows`, chaque nom dans `steps[i].secondary.expectedColumns` une fois le second fichier réimporté) est proposé au remappage — pré-rempli par similarité, jamais deviné silencieusement — avant que le pipeline ne soit reconstruit et exécutable.

## Format d'un ReportSpec (JSON)

```json
{
  "formatVersion": 1,
  "kind": "report",
  "title": "Rapport de session — Formation mototaxi",
  "subtitle": "Session de juillet 2026",
  "expectedColumns": ["nom", "prenom", "nb_presences", "note", "decision"],
  "blocks": [
    { "type": "text", "content": "Contexte de la session…" },
    {
      "type": "kpi_row",
      "items": [
        { "label": "Candidats", "agg": { "fn": "count" } },
        { "label": "Moyenne", "agg": { "fn": "avg", "column": "note" } }
      ]
    },
    {
      "type": "chart",
      "chartType": "bar",
      "title": "Répartition des décisions",
      "summarize": {
        "groupBy": [{ "column": "decision", "normalization": "text" }],
        "aggregates": [{ "fn": "count", "asName": "effectif" }]
      },
      "x": "decision",
      "series": [{ "column": "effectif", "label": "Candidats" }]
    },
    {
      "type": "table",
      "title": "Candidats non appariés",
      "columns": ["nom", "prenom"],
      "maxRows": 200
    },
    { "type": "page_break" }
  ]
}
```

`normalization` accepte `"raw"` (comparaison brute — équivalent JSON du `"none"` interne du moteur), `"text"`, ou `"date"`, exactement comme le rapprochement. Le champ `summarize` d'un bloc `chart` est passé tel quel à l'opération `summarize` du moteur (`packages/core/src/engine/operations/summarize.ts`) une fois ses noms de colonnes résolus — un graphique ne recalcule jamais rien lui-même. `validateReportSpec` (`packages/core/src/engine/reportSpecValidate.ts`) rejette un document malformé avec une liste d'erreurs précises (chemin JSON + message actionnable) plutôt qu'un échec silencieux ; `computeReport` (`packages/core/src/engine/reportSpecCompute.ts`) calcule les données de chaque bloc contre une table et un remappage confirmés, sans jamais modifier la table.

## Stack

React + TypeScript + Vite, Tailwind v4 (primitives façon shadcn/ui écrites à la main : cva + tailwind-merge, pas de CLI), PapaParse (import/export CSV), Dexie (persistance IndexedDB), TanStack Table + react-virtual (grille virtualisée), Web Worker natif (rejeu/doublons/rapprochement), Vitest (tests moteur).

## Performance

Mesuré sur une table de test générée pour l'occasion : 50 000 lignes × 25 colonnes
(`apps/web/scripts/measurePersistence.ts`, `bun run apps/web/scripts/measurePersistence.ts`).

- **Écritures IndexedDB (Dexie) débouncées et différentielles** — `apps/web/src/state/persistWorkspace.ts`
  (`syncWorkspaceEntries`, testé) + une debounce de 500 ms dans `workspace.tsx`. Avant : chaque
  dispatch (ex. une frappe qui modifie un paramètre de pipeline) réécrivait **tous** les onglets
  ouverts en entier, y compris ceux qui n'avaient pas changé. Scénario mesuré — 3 onglets ouverts,
  10 modifications rapprochées sur un seul d'entre eux :
  - **Avant** : 30 écritures Dexie déclenchées, ~2168 Mo sérialisés au total.
  - **Après** : 1 écriture (seul l'onglet réellement modifié, une fois la frappe terminée), ~72 Mo
    sérialisés — **97 % d'écritures et de volume en moins** sur ce scénario.
  - Un vidage immédiat (non débouncé) a lieu à la fermeture de l'onglet (`pagehide`) pour ne jamais
    perdre la dernière modification si elle tombe dans la fenêtre de la debounce — la garantie
    « le travail survit à la fermeture de l'onglet » n'est pas affaiblie.
- **Chargement paresseux du moteur de rapprochement flou — tenté, abandonné, documenté.** L'idée
  (`import()` dynamique de `fuzzyJoin.ts` dans le Worker) a été essayée puis retirée : Vite a
  lui-même signalé l'import dynamique comme inefficace (`INEFFECTIVE_DYNAMIC_IMPORT`), parce que
  `fuzzyJoin.ts` est **déjà** importé de façon statique par `enrich_join.ts` — une opération
  toujours enregistrée par `registerAllOperations()`, elle-même appelée aussi bien dans le Worker
  que côté thread principal. Le séparer réellement demanderait de rendre `OperationDefinition.apply()`
  asynchrone pour toutes les opérations (actuellement synchrone par contrat) — un changement
  d'architecture du moteur, pas une optimisation locale ; jugé trop invasif pour cette session,
  dans le même esprit que le report du stockage colonnaire et de l'état résidant dans le Worker
  (voir `NIGHT_LOG.md`, phase 7).
- **Chargement paresseux de l'export PDF — fait, une fois le bouton câblé.** Le bouton « Rapport
  PDF » (`ReportExportDialog.tsx`) charge `exportReportPdfBrowser.tsx` via un `import()` dynamique,
  jamais importé statiquement ailleurs dans l'app — contrairement à la tentative de la phase 7 sur
  `fuzzyJoin.ts`, ce chargement paresseux fonctionne réellement : `@react-pdf/renderer` (~1,48 Mo)
  et la police embarquée restent hors du bundle initial (592 → 608 Ko, la légère hausse vient du
  nouveau dialogue lui-même, pas de la bibliothèque PDF), chargés uniquement au premier clic.
- **Non fait, par choix explicite de portée** : table résidant dans le Worker plutôt que
  sérialisée à chaque aller-retour, et stockage colonnaire dans `packages/core` (un tableau par
  colonne plutôt qu'un tableau d'objets par ligne). Les deux sont le gain potentiel le plus
  important pour un gros fichier, mais aussi les changements les plus invasifs de la liste — à
  faire ensemble plutôt qu'en session autonome.

## Déploiement

Déployé sur Cloudflare Workers (assets statiques) : **https://csv-studio.bonitofotso55.workers.dev**
(`bun run build` puis `npx wrangler deploy` depuis `apps/web/`, avec `apps/web/wrangler.toml` —
`[assets]` pointant vers `apps/web/dist/`, mode SPA via `not_found_handling = "single-page-application"`).

`apps/web/public/_headers` (copié tel quel dans `dist/` par Vite) pose : cache immuable sur les
assets hashés (`/assets/*`), `no-cache` sur `index.html`, et une CSP stricte —
`connect-src 'self'` (l'app n'ouvre aucune connexion vers un tiers, mais le bouton d'export PDF
charge sa police embarquée par `fetch()`, strictement same-origin), `worker-src 'self'`
(nécessaire au Web Worker dont dépend tout le rejeu de pipeline), `style-src 'unsafe-inline'`
(largeurs en style React inline — barre de progression, colonnes redimensionnables de la grille).
`script-src 'self' 'wasm-unsafe-eval'` — **pas** `'unsafe-eval'` : rien dans ce projet n'évalue de
chaîne JavaScript arbitraire (l'évaluateur d'expression du moteur est un arbre restreint), mais
`@react-pdf/renderer` compile un module WebAssembly en interne (fontkit, pour la police embarquée)
et `WebAssembly.instantiate()` est gouverné par `script-src` comme n'importe quel eval —
**découvert seulement après la mise en ligne** : le serveur de dev Vite n'applique aucune CSP,
cette classe de bug n'est donc visible qu'en conditions réelles de déploiement, jamais en local.
