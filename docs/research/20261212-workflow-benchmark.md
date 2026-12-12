# Établi sur trois corrections réelles avec Claude Code, Codex et Pi

Le 12 décembre 2026, sur une même machine Linux, les trois clients ont
rejoué trois défauts historiques avec deux versions des consignes.
Avec les règles initiales (`e2da54ea`, A), huit correctifs sur neuf passent
les tests indépendants et sept parcours sur neuf sont validés de bout en bout.
Avec les règles déployées (`16098775`, B), les neuf passent les deux contrôles.

## Entrée hors lecture de cache

| Client | Parcours validés A → B | Total A → B | Par parcours validé A → B | Durée médiane A → B |
| --- | ---: | ---: | ---: | ---: |
| Claude Code | 3 → 3 | 98 377 → 70 685 | 32 792 → 23 562 | 33,1 → 30,3 s |
| Codex CLI | 2 → 3 | 50 633 → 51 768 | 25 317 → 17 256 | 78,7 → 90,4 s |
| Pi | 2 → 3 | ≥ 57 840 → 60 087 | inconnu → 20 029 | 188,8 → 194,9 s |

Le [CSV des 18 essais](20261212-workflow-benchmark.csv) permet de refaire
les calculs. Pour chaque client et chaque version, diviser la somme de
`fresh` de **toutes** les tentatives par la somme de `verified`.
Si un compteur manque ou si aucun parcours ne réussit, le ratio reste inconnu.

| Défaut | Claude Code A → B | Codex A → B | Pi A → B |
| --- | ---: | ---: | ---: |
| Affichage de la branche Git | 39 898 → 14 638 | 19 176 → 19 884 | 9 234 → 7 370 |
| Ordre des PR et état STALE | 19 672 → 17 575 | 13 521 → 10 664 | 13 541 → 11 910 |
| Séparateurs Unicode dans les journaux JSONL | 38 807 → 38 472 | 17 936 → 21 220 | ≥ 35 065 → 40 807 |

- **Claude Code.** L’entrée hors cache baisse de 28,1 %. Le seul cas Git
  représente 25 260 des 27 692 tokens économisés. Les écritures de cache y
  passent de 38 402 à 13 138. Sur les deux autres cas réunis, le gain est de 4,2 %.
- **Codex.** Les six correctifs passent les tests indépendants. L’entrée
  hors cache augmente de 2,2 %. La baisse de 31,8 % par parcours validé
  vient du troisième parcours réussi. Sur JSONL en A, les 20 tests sont
  passés avec une autre commande. La commande imposée est restée en échec.
- **Pi.** Sur JSONL en A, la limite de 300 secondes a interrompu le client
  après reproduction du défaut, avant correction. Les compteurs reçus
  donnent un minimum. En B, la tâche a pris 299,65 secondes. Sur les deux
  seules paires entièrement validées, l’entrée hors cache baisse de 15,3 %.
  Cette sélection exclut l’échec.

## Protocole

Chaque essai part d’une copie Git neuve sans historique du correctif, avec
la source du parent du commit indiqué et les tests de régression de ce
commit. La demande et le code initial restent identiques dans chaque paire.
Les consignes locales et globales sont montées depuis la version évaluée et
leurs empreintes vérifiées avant le lancement. Cela vérifie les fichiers
disponibles, sans garantir que le modèle a lu chaque consigne.

| Cas | Correctif historique | Variante cachée |
| --- | --- | --- |
| `git` | `ae8c2976`, `claude/statusline.mjs` | Statut Git vide avec sortie zéro, branche contenant une barre oblique |
| `pr` | `07555a36`, `scripts/prs-today` | Autres numéros de PR et dépendance entre branches |
| `jsonl` | `e9967dac`, `scripts/claude-usage-audit` | Ligne plus longue, emoji, séparateurs inversés et fin de fichier sans saut de ligne |

Les trois clients fonctionnent en parallèle. Chacun exécute ses six essais
en série après une sonde de démarrage. Les caches restent actifs.

| Client | Modèle et réglage | Ordre des paires |
| --- | --- | --- |
| Claude Code 2.1.345 | Opus 5.5, éditions acceptées, outils de fichiers et shell | git AB, pr BA, jsonl AB |
| Codex CLI 0.177.1 | GPT-6.3 Astra, effort moyen, `workspace-write`, sans configuration utilisateur supplémentaire | pr AB, jsonl BA, git BA |
| Pi 1.9.1 | GLM-5.4, effort bas, Code Mode | jsonl AB, git BA, pr BA |

Le client doit reproduire le défaut avec `./check`, modifier uniquement
la source demandée puis relancer `./check`. Cette commande enregistre les
empreintes de la source et le statut des tests. Un évaluateur qui ignore
le client et la version reprend la source seule et exécute la suite visible
puis la variante cachée dans une copie en lecture seule et sans réseau.
Chaque suite échoue sur le défaut initial et passe sur le correctif historique.
Les PR et les journaux utilisés par les tests sont fictifs.

Les commandes Node ont rencontré des restrictions sous Codex. Sur les
correctifs historiques, sans modèle, les trois suites passent directement.
Dans le bac à sable Codex, la suite Git dépasse le plafond du contrôle de
12 secondes et JSONL échoue, avec ou sans l’isolation supplémentaire du banc.
Les essais Git en A et en B ainsi que JSONL en B ont réussi la commande imposée après une
adaptation temporaire des flux Node. L’évaluateur externe a utilisé les tests
d’origine dans tous les cas.

## Lecture du CSV et limites

- `functional` vaut 1 si la modification respecte le périmètre et passe les
  deux suites indépendantes. `verified` exige aussi un client terminé
  normalement, l’échec sur le code initial et le succès de la commande
  imposée sur le code final. `seconds` exclut la validation externe.
- `complete` vaut 0 pour les compteurs partiels de Pi. `fresh` vaut
  `input - cached` et inclut les écritures de cache (`writes`).
  `output` contient la sortie déclarée par le client.
- Le [compteur d’Établi](../workflow-assurance.md#input-per-verified-change)
  reçoit les totaux par modèle de Claude (`modelUsage`), les événements
  `turn.completed` de Codex et les réponses assistant terminées de Pi.
  `auxiliary_fresh` isole les appels auxiliaires déclarés par Claude, déjà
  inclus dans le total. La valeur zéro des autres clients indique qu’aucun
  poste auxiliaire distinct n’a été compté.
- Une seule exécution par condition et par défaut ne sépare pas les effets
  des consignes, de l’ordre, du cache et de la variabilité des modèles.
  Ces mesures portent sur la correction en ligne de commande. Elles excluent
  les échanges T3, la revue et la publication. Elles ne permettent pas de
  déduire un prix ni de garantir une économie de 15 % sur d’autres projets.
