# Analyse fonctionnelle — CSV Studio

Document d'analyse : état actuel des fonctionnalités et pistes d'amélioration. Rédigé le 2026-08-12
par revue du code (`packages/core/src/engine/operations/`, `apps/web/src/components/`,
`apps/mcp/src/tools/`) et des documents `README.md`/`CLAUDE.md`. À mettre à jour si l'app évolue —
ce n'est pas une spec figée.

## 1. Ce qu'est l'app

Application 100 % navigateur (aucun backend, aucune donnée réseau) pour nettoyer, dédoublonner,
rapprocher deux CSV et produire des rapports PDF. Un moteur pur (`packages/core`, sans dépendance
DOM) exécute un pipeline d'opérations rejouable/annulable ; l'app web (`apps/web`) l'expose via une
UI React ; un serveur MCP stdio (`apps/mcp`) expose les mêmes capacités à un assistant IA en local.

## 2. Fonctionnalités actuelles

### 2.1 Import / export
- Import CSV par glisser-déposer (`ImportZone.tsx`), parsing via PapaParse.
- Export CSV de la table active (`ExportDialog.tsx`).
- Pas d'export XLSX (choix explicite, voir README « pas encore fait »).
- Onglets multi-tables (`TableTabs.tsx`) — plusieurs fichiers ouverts en parallèle dans un même espace de travail.

### 2.2 Colonnes
- Renommer, réordonner (glisser l'en-tête), supprimer (avec confirmation), masquer/afficher, dupliquer.
- Ajouter une colonne : constante, concaténation, extraction (regex/sous-chaîne), numérotation (séquence), expression simple (arbre restreint, pas d'`eval`).
- Normalisation : trim, espaces, casse, accents, ponctuation, chiffres seuls — écraser en place ou nouvelle colonne.
- `set_value_where` : fixer une valeur sur une colonne selon condition.
- `edit_cells` : modifier des cellules précises.

### 2.3 Filtres et tri
- Groupes ET/OU, opérateurs dépendant du type détecté, aperçu du nombre de lignes concernées avant application.
- `sort_rows` : tri par colonne.

### 2.4 Doublons
- Détection par groupe (clés libres), comparaison exacte ou normalisée.
- Bloc par groupe de doublons avec cellules divergentes surlignées.
- Action par défaut ou par groupe (garder/supprimer), export des doublons vers une nouvelle table.

### 2.5 Rapprochement (deux fichiers)
- Exact et flou (Jaro-Winkler/Levenshtein + tokenisation, blocage obligatoire, deux seuils).
- Jointure gauche/interne, gestion des collisions de noms, cas 1→N (première ligne / agrégation / signalement).
- Écran de validation manuelle pair-à-pair pour le flou (Valider/Rejeter/Passer, raccourcis clavier).
- Décisions manuelles indexées par clé normalisée, voyagent avec la recette.
- Écran dédié pour les lignes du fichier de droite jamais retenues (export ou appariement manuel ciblé).
- Normalisation par paire de colonnes-clés : brute / texte / date (multi-formats de date reconnus).
- `append_rows` : ajouter les lignes d'un second fichier à la table active (mapping colonne à colonne), distinct du rapprochement (ajoute des lignes, pas des colonnes).

### 2.6 Agrégation / tableau croisé (« Résumer »)
- `summarize` : regroupement multi-colonnes (chacune avec sa normalisation), agrégats `count`, `countDistinct`, `countNonEmpty`, `sum`, `avg`, `min`, `max`, `median`, `first`, `concat`.
- Binning numérique (largeur fixe, nombre de tranches, bornes explicites), tranches vides visibles.
- Parsing tolérant à la virgule décimale française et aux espaces de milliers.

### 2.7 Pipeline / recettes
- Rejeu, undo/redo, activer/désactiver/modifier/supprimer une étape au milieu (recalcul complet depuis la source).
- Recette exportable en JSON, colonnes référencées par nom (portable), écran de remappage par similarité au rechargement sur un autre fichier.
- Persistance automatique de tout l'espace de travail dans IndexedDB (Dexie), débouncée et différentielle.

### 2.8 Rapports PDF
- Format `ReportSpec` JSON (types, validation stricte avec chemin d'erreur précis) : blocs `text`, `kpi_row`, `chart` (barres, barres horizontales, empilées, lignes, secteurs/anneau, histogramme), `table`, `page_break`.
- Export PDF vectoriel réel (texte sélectionnable), géométrie de graphique commune (`reportGeometry.ts`, sans DOM).
- Deux modes : brouillon (filigrane + traçabilité complète) et officiel (en-tête + pagination + traçabilité condensée).
- Pas d'éditeur WYSIWYG — le `ReportSpec` s'écrit à la main ou via un assistant IA.

### 2.9 Pont vers l'IA
- Bouton « Copier pour un assistant » : profil de colonnes (sans valeurs réelles) + échantillon anonymisé + rappel du format `ReportSpec`, en Markdown, copié dans le presse-papiers.
- Serveur MCP stdio (`apps/mcp`) : 6 outils — `profile_csv`, `preview_pipeline`, `apply_pipeline`, `match_files`, `find_duplicates`, `build_report` — réponses toujours bornées (jamais une table entière), confinement strict au répertoire de travail.

### 2.10 Performance / robustesse
- Tout calcul lourd (rejeu, doublons, rapprochement) tourne dans un Web Worker, jamais sur le thread principal.
- Grille virtualisée (TanStack Table + react-virtual) pour les grandes tables.
- Export PDF chargé en `import()` dynamique (hors bundle initial).

## 3. Ce qui manque déjà, noté comme tel dans le projet

- Export XLSX (CSV uniquement).
- Éditeur de rapport WYSIWYG (le `ReportSpec` s'importe en JSON seulement).
- Table résidant dans le Worker / stockage colonnaire (optimisations perf jugées trop invasives pour une session).
- Aucun test UI (seul le moteur est testé par Vitest).

## 4. Pistes d'amélioration proposées

Classées par impact perçu / effort. Ce sont des suggestions à discuter, pas un engagement — certaines
touchent des invariants du moteur (voir `CLAUDE.md`) et demandent réflexion avant implémentation.

### Impact élevé, effort modéré

1. **Export XLSX.** Demande courante en environnement bureautique (Excel plutôt que CSV) —
   formats de nombre/date figés lors de l'export contrairement au CSV brut. Faisable sans toucher
   au moteur (bibliothèque type SheetJS côté `apps/web` uniquement, en aval du pipeline) ; attention
   à l'invariant « pas de reformatage silencieux » — l'export doit rester une transcription fidèle
   des chaînes, pas une réinterprétation typée.
2. **Tests UI (composants React).** Le moteur est bien couvert, l'UI ne l'est pas du tout. Un
   changement dans `DataGrid.tsx`, les dialogues de rapprochement flou ou l'écran de remappage peut
   régresser silencieusement. Vitest + Testing Library, en commençant par les flux critiques
   (import → pipeline → export, rapprochement flou avec validation manuelle).
3. **Annuler un import / réinitialiser une table sans perdre les autres onglets.** Actuellement,
   corriger une erreur d'import demande de fermer l'onglet — vérifier s'il existe un raccourci pour
   « recharger le même fichier corrigé en gardant le pipeline » (utile si l'utilisateur corrige une
   erreur de source après avoir déjà construit un pipeline dessus).
4. **Recherche/filtrage rapide dans la grille** (barre de recherche plein-texte au-dessus de la
   table, indépendante du système de filtres du pipeline) — pour explorer les données avant de
   construire une étape de filtre formelle.

### Impact élevé, effort plus lourd

5. **Éditeur `ReportSpec` visuel minimal** (pas un WYSIWYG complet) : formulaire pour ajouter/
   réordonner des blocs `kpi_row`/`chart`/`table` sans écrire de JSON à la main, tout en gardant le
   JSON comme format d'échange sous-jacent. Réduirait la dépendance à un assistant IA pour créer un
   rapport simple. Gros morceau UI, mais le moteur de calcul (`reportSpecCompute.ts`) et la
   validation existent déjà — le travail resterait côté `apps/web` uniquement.
6. **Aperçu écran du rapport avant export PDF.** Le README note explicitement que
   `reportGeometry.ts` a été conçu pour être réutilisable par un futur aperçu — c'est un chantier
   prévu par l'architecture, pas une extension arbitraire. Éviterait l'aller-retour "exporter →
   ouvrir le PDF → ajuster → réexporter".
7. **Undo/redo au niveau workspace (pas seulement pipeline).** Aujourd'hui `undo/redo` porte sur le
   curseur du pipeline d'une table ; une erreur de manipulation sur la structure de l'espace de
   travail (suppression d'onglet, écrasement d'une recette) n'a pas de filet de sécurité équivalent.

### Impact moyen, effort modéré

8. **Détection/alerte de colonnes à fort taux d'anomalie au moment de l'import**, pas seulement
   dans le panneau de profil consulté à la demande — un bandeau proactif ("3 colonnes ont plus de
   20 % de valeurs manquantes") aiderait un utilisateur qui ne pense pas à ouvrir le profil.
9. **Historique des recettes appliquées avec diff visuel** entre deux versions d'une recette
   (utile pour un service qui réutilise la même recette chaque mois mais l'ajuste légèrement).
10. **Raccourcis clavier documentés** (une palette de commandes ou un écran d'aide) — le
    rapprochement flou a déjà des raccourcis (Valider/Rejeter/Passer) mais rien d'autre dans l'app
    ne semble en avoir ; les utilisateurs power-user en bénéficieraient sur les opérations répétées
    (renommer colonne, ajouter filtre).
11. **Alertes de cohérence inter-colonnes dans le profil** (ex. une colonne "date_fin" toujours
    antérieure à "date_debut") — au-delà du profil actuel par colonne isolée. À évaluer : peut
    facilement dériver vers de l'inférence métier hors périmètre d'un outil générique CSV.

### Impact plus incertain / à valider avec l'utilisateur avant d'investir

12. **Multi-fichiers en entrée d'un rapprochement** (au-delà de deux fichiers) — a un vrai coût
    d'architecture (le format `secondary` de `Recipe` est pensé pour un seul fichier annexe par
    étape) ; à ne considérer que si un besoin réel se présente, pas en anticipation.
13. **Partage/collaboration** (lien partageable, multi-utilisateur) — irait à l'encontre de
    l'invariant central « 100 % navigateur, aucune donnée réseau » ; nécessiterait une décision de
    produit explicite avant tout travail technique, ce n'est pas une extension naturelle de
    l'architecture actuelle.
14. **Import direct depuis un tableur en ligne (Google Sheets, etc.)** — casserait l'invariant
    « aucune requête réseau vers un tiers » (CLAUDE.md) sauf à en faire une fonctionnalité
    explicitement opt-in et clairement documentée comme exception à la CSP `connect-src 'self'`.

## 5. Non-recommandations

Deux idées qui reviennent souvent pour ce type d'outil mais ne collent pas à ce projet précis :

- **Inférence de type destructive à l'import** (convertir automatiquement une colonne en nombre/
  date typé) — irait directement à l'encontre de l'invariant central du moteur (« aucune valeur de
  cellule n'est autre chose qu'une string », voir `CLAUDE.md`). Le profil sert à *suggérer* des
  opérateurs, jamais à convertir silencieusement.
- **Ajout d'un backend** pour accélérer les gros fichiers — irait à l'encontre de la promesse
  produit (« 100 % côté navigateur, aucune donnée envoyée sur le réseau »), qui est probablement le
  principal argument de confiance de l'app pour des données sensibles (ex. listes de candidats).
  Les optimisations déjà envisagées et non retenues (table dans le Worker, stockage colonnaire,
  voir README « Performance ») restent la bonne direction si la taille des fichiers devient un
  problème réel.
