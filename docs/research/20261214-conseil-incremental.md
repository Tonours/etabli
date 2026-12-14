# Conseil de revue : que peut-on vraiment réutiliser entre deux révisions ?

14 décembre 2026. Les liens vers des branches décrivent les sources consultées à cette date, pas des versions garanties immuables. Les tests externes cités ont été lus ou identifiés, pas exécutés. Aucun score externe n'est un résultat du conseil.

## Choix pour Établi

Une empreinte Git identique permet de réutiliser des faits syntaxiques à parseur et dialecte constants. Elle ne garantit ni la même résolution d'import après un déplacement, ni les mêmes appelants. Le moteur reconstruit ces liens sur les deux arbres. Un changement de corps peut casser un consommateur sans modifier la signature. On ne met donc en cache ni la portée de la revue ni le verdict.

| Source primaire | Mécanisme, limite et décision |
| --- | --- |
| [Git, protocole par lots](https://git-scm.com/docs/git-cat-file), [tests](https://github.com/git/git/blob/master/t/t1006-cat-file.sh) | Regrouper les lectures. Séparer chemins et texte du diff par les métadonnées NUL ; découper les blobs par longueur en octets et non en caractères. |
| [TypeScript 5.9.3, builder](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/compiler/builderState.ts), [appels](https://github.com/microsoft/TypeScript/blob/v5.9.3/src/services/callHierarchy.ts) | Distinguer interface et contenu. Utiliser le parseur, pas un projet configuré à partir de la PR. Une relation syntaxique ne vaut pas une résolution par le compilateur. |
| [rust-analyzer, tests incrémentaux](https://github.com/rust-lang/rust-analyzer/blob/master/crates/hir-def/src/nameres/tests/incremental.rs) | Tester explicitement ce qui n'est pas recalculé. Un compteur de succès du cache ne suffit pas : comparer aussi le résultat. |
| [Salsa, algorithme](https://github.com/salsa-rs/salsa/blob/master/book/src/reference/algorithm.md), [rustc, rouge-vert](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation.html) | Arrêter la propagation d'un résultat inchangé suppose de connaître toutes ses dépendances. Ici on mémorise les faits du fichier, sans prétendre disposer d'un moteur rouge-vert interprojets. |
| [Gleam, empreinte de source](https://github.com/gleam-lang/gleam/pull/2046), [tests](https://github.com/gleam-lang/gleam/blob/main/compiler-core/src/build/module_loader/tests.rs) | Le contenu prime sur la date. Vérifier la réutilisation d'un même chemin par un autre contenu. |
| [Zoekt, conception](https://github.com/sourcegraph/zoekt/blob/main/doc/design.md), [benchmark Git](https://github.com/sourcegraph/zoekt/blob/main/gitindex/catfile_bench_test.go) | Les trigrammes accélèrent des recherches répétées mais coûtent en espace et en construction. Pas de nouvel index global pour une requête ponctuelle. |
| [Aho-Corasick](https://docs.rs/aho-corasick/latest/aho_corasick/struct.AhoCorasick.html) | Un automate mutualise le parcours de nombreux motifs. Pour vingt noms au plus, garder un seul `git grep -F` avant d'ajouter une dépendance. |
| [Stack Graphs](https://github.com/github/stack-graphs/blob/fcb7705d5b38ae13b3665a9b2c882e5a97243d44/README.md), [SCIP](https://github.com/scip-code/scip/blob/main/scip.proto) | Séparer extraction par document et résolution entre documents. Un format d'occurrences n'est pas un algorithme d'invalidation. |
| [Jest, dépendances inverses](https://github.com/jestjs/jest/blob/a47fa649a8f20e79f7740d59941e2388cfe89a51/packages/jest-resolve-dependencies/src/index.ts#L105-L168), [tests](https://github.com/jestjs/jest/blob/main/packages/jest-resolve-dependencies/src/__tests__/dependency_resolver.test.ts) | Partir du changement puis remonter les consommateurs. Limiter la largeur et la profondeur, ne pas conclure à l'absence d'appels dynamiques. |
| [Aider, carte du dépôt](https://github.com/Aider-AI/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/aider/repomap.py#L476-L529) | PageRank personnalisé est une option de classement. Préférer ici les appelants non visibles aux lignes déjà données, plutôt que les symboles les plus populaires. |
| [Kodus, comparaison](https://github.com/kodustech/kodus-graph/blob/30d7327b3dfab5f77b2751526db0626b909d7f55/src/analysis/diff.ts#L177-L240), [test d'équivalence](https://github.com/kodustech/kodus-graph/blob/main/tests/commands/update-equivalence.test.ts) | Comparer les contrats et confronter systématiquement mise à jour et reconstruction. Les déclarations homonymes ne suffisent pas à établir une modification de signature. |
| [X-Ray, impact](https://github.com/lynxstac/xray/blob/6ceb620663d83f2335c00d46052d18a1521b06e8/packages/impact/src/analyze.ts#L100-L173), [Marginal, graphe](https://github.com/exactml/marginal/blob/cea5086d98543f4c053928e35c603ad7de816048/marginal/graph/diff.py#L32-L79) | Une suppression se lit aussi dans la base. Chercher les consommateurs hors du diff, y compris dans le fichier modifié. |
| [OpenQodex, validation](https://github.com/openqodex/openqodex/blob/beec7519c2cc1c03bcb10d1657a06e98c3dff3f8/packages/review/src/stages.ts#L435-L460), [reviewdog, filtres](https://github.com/reviewdog/reviewdog/blob/98eecbd85ec19a62965ddfc9c617afd39d9fe147/filter/filter.go#L35-L67) | Contrôler chaque citation. Séparer preuve recevable, réalité du défaut et admissibilité du commentaire GitHub. |
| [SonarQube, suivi](https://github.com/SonarSource/sonarqube/blob/master/sonar-core/src/main/java/org/sonar/core/issue/tracking/Tracker.java), [tests](https://github.com/SonarSource/sonarqube/blob/master/sonar-core/src/test/java/org/sonar/core/issue/tracking/TrackerTest.java) | Un déplacement de ligne ne prouve pas une nouvelle régression. Coter la cause, le déclencheur et l'effet, pas seulement le numéro de ligne. |

## Protocole

Sur des objets Git épinglés, sans exécuter le projet, comparer les entrées de `prepare` et `prompt` pour les deux lecteurs. Le témoin est le moteur de `45de902a`. Isoler le regroupement Git en conservant la sélection historique (`analysis: false`). Pour l'analyse enrichie, comparer chaque paquet à sa reconstruction `cache: false`, puis recommencer sur une révision ultérieure. Les statistiques de cache restent hors du paquet. Mesurer le démarrage du processus à part. Conserver toute divergence comme échec, pas comme valeur aberrante.

Pour la qualité, figer avant essai les cas, témoins, budgets, rôles, modèles et critères. A : historique ; B : sélection diversifiée (`analysis: 'selection'`) ; C : consommateurs et contrats (`'relations'`) ; D : scénarios (`true`) ; E : mêmes entrées que D, validation par observation. Comparer D et E sur les **mêmes réponses brutes** ; ne pas facturer une deuxième génération ni attribuer un nouveau diagnostic à un changement de validation. Ne jamais donner au lecteur le correctif futur ou le corrigé. Garder les textes et réponses privés.

Une cotation indépendante, masquée sur la variante et le verdict, attribue à chaque observation une preuve et une classe : cible connue, autre défaut confirmé, faux positif ou indéterminé. Dédupliquer par cause et effet sur la même PR. Compter séparément les cibles confirmées, les confirmations nouvelles, les faux `GO` sur cas positifs, les faux positifs, les `INCOMPLETE` et `UNCERTAIN`. Sommer les compteurs natifs (entrée, écriture, lecture, sortie) de toutes les tentatives ; un compteur absent ou un dénominateur nul rend le coût unitaire inconnu. Comparer médiane et p95 des temps complets. Réserver des PR nouvelles pour la confirmation, sans réglage sur ces cas. Un témoin sans défaut connu n'est pas une preuve d'absence de défaut.

## Mesures locales du 14 décembre

Commande privée : `XDG_CONFIG_HOME="$HOME/.config" node .workflow/council-bench.mjs` puis la même avec `holdout`. Linux x64, Ryzen 5 5600G, Node 26.14.0, Git 2.56.1. Moteurs SHA-256 `26c7687c0327f2f4aa08c376901cb67379a4f22596fd8ee7a0dd7e891f389e36` (témoin) et `07603b4472770f04990244a282e3ca1983982b2f6fc08a6be142514771ea5799`. Données privées hors dépôt.

Médiane / p95 en ms de `files + prepare` dans un même processus, système de fichiers chaud. Deux échauffements, douze mesures par case en ordre alterné, aucune exclusion ; ici le p95 au rang supérieur est le maximum. Génération et comparaison des prompts hors chrono. Référence de chaque commit : son premier parent. La machine servait à d'autres travaux : un passage du même jour donnait des temps presque deux fois plus courts pour le témoin aussi. Seules les comparaisons à l'intérieur d'une ligne ont un sens.

| Commit | Avant | Git groupé seul | Enrichi sans cache | Enrichi à chaud |
| --- | ---: | ---: | ---: | ---: |
| `e9967dac` | 55,40 / 103,90 | 45,85 / 78,21 | 297,23 / 316,25 | 106,17 / 152,65 |
| `0a30385a` | 82,80 / 103,36 | 55,88 / 70,76 | 289,93 / 312,09 | 127,75 / 133,43 |
| `853517fd` | 93,06 / 141,05 | 50,20 / 56,12 | 249,98 / 270,58 | 111,09 / 126,31 |
| `ec804ca6` | 162,95 / 214,04 | 58,82 / 74,87 | 292,42 / 341,55 | 124,64 / 147,87 |

Le regroupement seul réduit la médiane de 17 à 64 % et conserve les entrées des deux lecteurs, sur ces quatre cas comme sur les 40 cas historiques. L'analyse enrichie coûte plus que le témoin sur trois cas sur quatre, même à chaud. Sans cache, un processus neuf par cas a pris 620, 578, 577 et 586 ms, démarrage et vérifications compris (une observation chacun). À titre d'échelle, une revue complète du 12 décembre durait 21,1 s en médiane avec les deux modèles.

Sur 40 changements historiques, dont 14 témoins, une préparation par variante et par cas : médianes A/B/C/D de 126,9 / 81,0 / 282,1 / 279,1 ms. Pour D, p95 de 896 ms et maximum de 3,31 s, contre 12,92 s au pire pour A. D ajoute des indications d'appelants dans 25 cas, de contrats dans 7 et de variation d'opérateur dans 2. Vingt-sept cas signalent une limite syntaxique. Les deux prompts cumulés passent de 3 409 085 à 3 407 779 octets entre A et D. **Ce n'est pas une économie de tokens démontrée.**

Une première version de l'analyse remplissait une partie des 48 lignes avec des extraits déjà présents dans le patch. Les lignes réellement nouvelles passent de 1 224 à 1 535 sur 1 615, et les appelants hors du patch de 137 à 143. Cela mesure ce que le lecteur reçoit, pas ce qu'il trouve.

L'activation du cache conserve paquets et prompts pour ces 40 cas, 8 mises à jour et trois PR distinctes (#175, #174, #173) vérifiées séparément. Le traitement E retrouve 13 observations valides dans les réponses historiques de quatre revues incomplètes, en rejette cinq et n'invente rien pour une réponse manquante. Cette vérification de validation ne mesure pas la précision. Ces PR ne remplacent pas une nouvelle campagne de cotation à l'aveugle.

## Limites connues

- Pas de recherche de consommateurs au-delà de 20 noms ou pour une fonction au nom de moins de quatre caractères (`run`, `get`). `sample.limits` l'indique par `symbols`.
- Un appel de méthode n'est relié à sa déclaration que dans le même fichier. Ailleurs, il ne reste que l'occurrence textuelle.
- Les fonctions écrites comme propriétés (`{ run: () => … }`, champ de classe) ne sont pas des déclarations suivies.
- Le parseur vient de `pi/node_modules` du dépôt qui exécute le conseil, jamais de la révision relue.
