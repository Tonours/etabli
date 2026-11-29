# Combien de contexte Établi demande à ses agents

Audit du 29 novembre 2026. La révision initiale est `6c18da3b`. Les mesures portent sur les fichiers du dépôt, puis sur un essai Claude Code exécuté avec les deux versions de la même consigne.

**Le gain le plus net vient du conseil de PR.** Son lanceur insère tout le skill de maintenabilité dans la requête de phase A. Le même diagnostic de conception y était demandé dans le prompt initial, une grille de questions, une liste de problèmes, une liste de remèdes et des exemples de commentaires. Le texte transmis passe de **2 396 à 452 jetons**. Dans l’essai initial à 462 jetons, les deux versions comparées ont trouvé l’écriture partielle dans notre essai et accepté le dépassement de 1 000 lignes justifié. [Lanceur](../../claude/scopes/work/scripts/pr-council-review/run.sh) · [Skill](../../skills/shared/thermo-nuclear-code-quality-review/SKILL.md)

## Comment une demande consomme du contexte

Claude importe les règles communes, Codex les lit au démarrage et Pi les reçoit via son lien `AGENTS.md`. L’agent lit la carte, choisit une route, puis les instructions de cette route. Une question s’arrête à la réponse. Un correctif borné demande une reproduction et une revue indépendante. Le travail planifié passe par un plan `READY`, des contrôles, la revue de son niveau de risque et une archive. Durable conserve le plan et ses preuves dans SQLite. [Carte des routes](../../workflow/spec.md) · [Niveaux de risque](../../workflow/skills/implementation-loop.md) · [Surfaces installées](../symlink-layout.md)

Le catalogue expose un nom et une description selon le profil. Le corps du skill entre en contexte à son activation. Une référence ne coûte une lecture que pour la branche qui l’ouvre. Chaque relecteur lancé possède son propre contexte. Un résultat d’outil volumineux entre lui aussi dans l’historique. C’est ce qui rend plus rentable de réduire un prompt effectivement injecté que de raccourcir une archive rarement lue. [Spécification Agent Skills](https://agentskills.io/specification#progressive-disclosure) · [Gestion du contexte dans Claude Code](https://code.claude.com/docs/en/costs)

## Mesures par parcours

Chaque cellule additionne les fichiers pertinents une fois avec `o200k_base`. Le tokenizer fournit une unité commune aux deux révisions. Claude utilise son propre tokenizer. Un préfixe lu en cache a aussi une tarification distincte. Ce sont des volumes de texte versionné. Les lignes se recoupent. Elles excluent les prompts privés du fournisseur, les schémas d’outils, le code du dépôt à examiner, les sorties générées et les relectures réelles. Le contexte commun E correspond exactement aux trois fichiers du contrôle d’entrée. Le code de reproduction en fin de document donne tous les chemins.

| Parcours ou composant | Avant | Après | Ce que la mesure couvre |
| --- | ---: | ---: | --- |
| Entrée commune E | 4 402 | 3 071 | Instructions du projet, règles communes, carte des routes |
| Supplément Claude / Codex / Pi | 499 / 415 / 0 | 160 / 180 / 0 | Adaptateur suivi par le dépôt. Pi réutilise les règles déjà dans E |
| Question | 5 204 | 3 451 | E et contrat de réponse |
| Correctif borné | 8 036 | 6 316 | E et contrat d’implémentation, avant la revue |
| Plan seul, standard | 5 912 | 4 223 | E, skill, contrat de planification et gabarit standard |
| Plan standard jusqu’à l’implémentation | 10 443 | 7 730 | E, skill de bout en bout, deux contrats, gabarit standard |
| Plan à haut risque jusqu’à l’implémentation | 13 415 | 10 390 | Gabarit complet, skill et contrat adversariaux inclus. Les prompts des enfants sont en supplément |
| Conseil normal, publié, simulation ou échec | 2 270 | 625 | Instructions de l’appelant pour lancer, lire le verdict ou traiter un échec |
| Phase A du conseil | 2 396 | 452 | Skill injecté dans le relecteur de maintenabilité, également utilisable seul |
| Enregistrer une revue réutilisable | 1 041 | 814 | Skill de bout en bout et nouvelle procédure quand elle s’applique |
| Consommer cette revue | 2 270 | 1 038 | Skill du conseil et procédure complète |
| Enregistrer puis consommer dans le même contexte | 3 311 | 1 439 | La référence partagée est comptée une fois. Deux sessions la lisent chacune |
| Ticket Linear d’implémentation | 2 068 | 832 | Skill, procédure, gabarit Linear et ancien chargement du gabarit générique |
| Ticket avec le gabarit générique explicitement demandé | 2 068 | 1 524 | Les deux gabarits sont comptés |
| Rédaction avec exemples de ton ou diagramme | 2 336 | 2 341 | Le chemin spécialisé ajoute 5 jetons. La rédaction ordinaire passe à 1 721 |

Pour Durable, E et le contrat d’implémentation ont le même volume documentaire que la ligne « correctif borné ». Le moteur ajoute ses propres sections dynamiques et ses revues. Aucune mesure de coût par exécution Durable n’est disponible ici.

## Pratiques corrigées

| Pratique observée | Changement et conséquence |
| --- | --- |
| Donner les mêmes instructions au démarrage, dans l’adaptateur, dans la carte et en fin de procédure | Les adaptateurs portent leurs différences d’exécution. Le détail reste à l’étape qui l’utilise. Le plafond historique de 330 lignes acceptait 20 000 caractères supplémentaires sur une seule ligne. Le même contrôle vérifie aussi 15 000 octets. [Contrôle](../../tests/entry-chain-budget-smoke.sh) |
| Demander la mémoire et des documents avant d’avoir identifié l’information manquante | La mémoire s’ouvre pour une décision passée, un incident récurrent, une convention ou une recherche coûteuse. Un fait local courant se vérifie à la source. Ce changement réduit volontairement les consultations automatiques lors d’une enquête. Le contrat mémoire exemptait déjà les faits locaux peu coûteux à obtenir. [Règles communes](../../workflow/agent-rules.md) |
| Recharger une preuve déjà lue ou renvoyer tout un journal pour en lire trois lignes | L’agent conserve le résultat intégral, son statut de sortie et sa provenance. Il présente les lignes décisives. Pour une PR, réutiliser le diff déjà revu exige les mêmes SHA et le même périmètre **commité**. Pour le conseil, lire d’abord le verdict et les marqueurs de phase B. [Skill PR](../../skills/shared/pr/SKILL.md) · [Conseil](../../skills/work/pr-council-review/SKILL.md) |
| Rédiger le même fait dans les critères, la traçabilité, les contrôles et la passation | La planification référence le critère ou la preuve par identifiant. Le plan standard conserve ses 16 rubriques compatibles avec le stockage natif. La consigne sélectionne un seul gabarit. Un pilote local antérieur sur deux tâches et quatre sessions ouvrait déjà le standard seul. Aucun gain d’ouverture du gabarit complet n’est attribué à ce changement. La longueur des futurs plans reste à mesurer. [Planification](../../workflow/skills/plan-loop.md) · [Gabarit](../../PLAN_TEMPLATE.md) |
| Décrire la réutilisation d’une revue deux fois, y compris dans le parcours sans conseil | L’enregistrement avant archive et la consommation retrouvent un contrat commun. Il conserve les deux revues fraîches, la provenance inter-familles, l’empreinte, le délai d’une heure et le traitement d’un refus. [Réutilisation](../../workflow/skills/council-reuse.md) |
| Copier dans la prose des identifiants de modèles qui évoluent ailleurs | Le skill adversarial résout famille, modèle et lanceur dans les fichiers de politique. Le modèle effectivement utilisé reste une preuve obligatoire. [Skill adversarial](../../skills/shared/adversary/SKILL.md) |
| Demander un ticket Linear au moyen de deux gabarits aux prescriptions différentes | Le format Linear porte désormais les champs natifs, le corps court et le cas Epic. La procédure demande le format générique sur déclencheur explicite. [Procédure](../../workflow/skills/linear-ticket-create.md) |
| Assimiler la taille du catalogue à la consommation facturée | Les 14 descriptions internes passent de 546 à 301 jetons dans le corpus. Leur visibilité dépend de la portée, des options d’invocation et du client. Les entrées en cache, écritures de cache et sorties ont des compteurs distincts. [Règles de conception](../../workflow/skill-design.md) · [Cache de préfixe](https://developers.openai.com/api/docs/guides/prompt-caching) |

## Vérification des obligations

| Situation et contre-exemple | Comportement attendu | Contrôle effectué |
| --- | --- | --- |
| Question sur le SHA courant / enquête sur un incident déjà documenté | Lire Git pour le SHA. Consulter d’abord le coffre du projet pour l’incident. Un coffre travail indisponible interdit le repli sur le coffre personnel. | Inspection des déclencheurs et du cas « list missing » dans [les règles](../../workflow/agent-rules.md) et [le contrat mémoire](../../workflow/skills/obvault-memory.md). |
| Demande de plan seul / demande de plan et d’exécution | Le premier s’arrête au statut réel. Le second continue sans demander de confirmation si le plan couvrant est READY. Un plan DRAFT ou sans contrôles concrets bloque. | Inspection de [la planification](../../workflow/skills/plan-loop.md) et des étapes 1–5 de [l’implémentation](../../workflow/skills/implementation-loop.md). Le [smoke de nettoyage](../../tests/plan-cleanup-smoke.sh) exerce un READY frais, un READY périmé et un faux libellé de statut sur disque. |
| Correctif sur une seule surface / modification de plusieurs contrats | Le correctif borné conserve la revue fraîche. Le niveau haut risque exige le challenge du plan et celui du diff. Le libellé de repli de même famille appartient à la revue standard. | [Smoke du scaffold](../../tests/workflow-scaffold-smoke.sh) sur les procédures effectivement copiées et [règles de sélection](../../workflow/skills/review.md). |
| Revue native de Durable / archive de plan sur disque | Durable exige ses quatre axes et un reçu lié au bon plan. Sur disque, une archive au mauvais hash laisse le plan en place. | [Validation des reçus](../../durable/src/plan-doc.ts), tests Durable du groupe core et [cas du hash refusé](../../tests/plan-cleanup-smoke.sh). |
| Revue éligible / empreinte périmée, simulation ou refus de permission | Le rapport réutilisé alimente le validateur. Un rapport périmé impose la phase A complète. Une simulation ne découvre aucun reçu automatiquement. Un refus de permission donne le code 3. | [Flux du conseil avec lanceurs simulés](../../tests/pr-review-flow-smoke.sh). Dans une copie temporaire, casser le lien du producteur vers `council-reuse.md` a fait échouer [le contrôle de couverture](../../tests/workflow-contract-coverage-smoke.sh). |
| Fichier cohérent qui franchit 1 000 lignes / écriture partielle après une erreur | Le premier reste une suggestion. L’état partiel prouvé est bloquant. | Essai Claude Code ci-dessous et comparaison du skill installé avec le texte reçu par le faux relecteur dans le smoke du conseil. |
| Action couverte par la tâche / refus de l’hôte ou information détenue par l’utilisateur | Continuer sans approbation supplémentaire dans le premier cas. Respecter le blocage dans le second. | Inspection de [la règle commune](../../workflow/agent-rules.md#execution) et de [la règle de préséance](../../workflow/spec.md#human-checkpoints). |
| Simplification d’un helper / suppression de validation, de sécurité ou de gestion d’erreur | Appliquer YAGNI, KISS et DRY en conservant le socle technique. Sur Pi, ouvrir le skill puis exécuter ses scripts avec Bash. | Inspection des sections [Code and publication et Execution](../../workflow/agent-rules.md) et de [l’étape 12b](../../workflow/skills/implementation-loop.md). |
| Revue d’un changement d’accès / revue d’une reformulation locale | Le premier déclenche le hunter de menace en plus des axes du niveau. Un constat bloquant dépense un tour. À la limite du budget, le travail reste bloqué. | Inspection du [déclencheur 5b](../../workflow/skills/review.md) et du [compteur par tour](../../workflow/skills/review-rounds.md). Le [scaffold](../../tests/workflow-scaffold-smoke.sh) vérifie leur disponibilité. |
| Texte dense sur une seule ligne / centaines de lignes vides | Chacun déclenche son propre plafond et indique la correction. | Deux entrées négatives dans [le contrôle d’entrée](../../tests/entry-chain-budget-smoke.sh). L’ancien contrôle acceptait une copie enrichie de 20 000 caractères sur une ligne. |

## Les 18 skills du manifeste

Volumes du fichier `SKILL.md` complet, métadonnées comprises. L’installation dans des homes temporaires a donné **14 / 9 / 14** skills en personnel et **17 / 11 / 17** en travail, respectivement sur Claude, Pi et Codex. La portée travail masque l’ADR partagé sur Claude et Codex. Ces nombres décrivent les liens installés. Les plugins, les surcharges d’invocation et les catalogues propres au poste modifient ce que voit effectivement le modèle. [Manifeste](../../workflow/runtime/skill-surface.tsv) · [Résolution des surfaces](../../scripts/lib/surfaces.mjs)

| Skill | Avant | Après | Décision |
| --- | ---: | ---: | --- |
| plan-loop | 144 | 139 | Entrée courte, contrat commun |
| plan-implement | 1 041 | 401 | Détail de réutilisation à la demande |
| adversary | 993 | 723 | Une sélection de modèle, vérification de la provenance |
| review | 227 | 221 | Le hunter de logique garde son contexte indépendant |
| implement | 203 | 202 | Contrôle de couverture du plan READY conservé |
| write-direct | 2 336 | 1 721 | Exemples de ton, retours de revue et diagrammes sur déclencheur |
| pr | 894 | 919 | 25 jetons de plus pour éviter de relire un grand diff quand base, tête et périmètre commité concordent. Tout écart impose une nouvelle capture |
| code-quality | 699 | 250 | Un passage borné avec preuves locales, sans répétition de la procédure |
| thermo-nuclear-code-quality-review | 2 396 | 452 | Critères de conception et seuil de blocage conservés |
| adr | 1 111 | 1 079 | Description resserrée, procédure et validateur conservés |
| linear-ticket-create | 182 | 187 | 5 jetons de plus pour la résolution par le bon runtime |
| employer-backend-suite | 1 253 | 928 | Table d’aiguillage conservée, vérification des notes formulée une seule fois |
| employer-docs-writing | 1 607 | 1 588 | Les exemples de corpus étaient déjà conditionnels |
| pr-council-review | 2 270 | 625 | Procédure opérateur courte, options tenues par le script |
| codebase-design / research / grilling | 1 349 / 169 / 432 | identique | Sources Matt Pocock suivies en amont |
| security-audit | 4 447 | 4 447 | Source Cloudflare, modes spécialisés. Son poids complet concerne une activation |

## Où se trouvent les prochains gains

- **Durable envoie deux fois les mêmes sections dans une revue de plan.** La branche `plan` sérialise `plan.sections` dans la source épinglée, puis dans le contexte de l’adversaire. La section dynamique de la conversation sérialise aussi l’objet plan, corps des reçus de revue compris. La première duplication se compte exactement en sérialisations. Son poids et le taux de réutilisation du cache sur un vrai run restent inconnus. Un correctif du moteur peut garder une copie dans la source épinglée et tester séparément la revue de code, qui a besoin du diff **et** du plan. [Construction du prompt](../../durable/src/review.ts) · [Section native du plan](../../durable/src/plan-doc.ts)
- **Les assertions sur la rédaction coûtent des cycles de correction.** Le smoke de scaffold vérifie parfois des fragments de phrase et leur coupure de ligne. Un contrat conservé au bon endroit a ainsi fait échouer le test quand son résumé redondant a disparu pendant cet audit. Les vérifications encore liées à la rédaction peuvent être remplacées quand un cas positif et un cas négatif protègent le même comportement. Le bilan du cérémonial ci-dessous décrit les retraits déjà vérifiés. [Smoke du scaffold](../../tests/workflow-scaffold-smoke.sh)
- **Le coût des revues dépend du nombre de contextes créés.** En standard, une revue de logique indépendante suffit déjà, la conformité à la demande est vérifiée par le parent. À haut risque, les revues de logique et de spécification sont distinctes. Le contrôle de menace dépend du changement. Dans le conseil, la phase A habituelle peut lancer trois lecteurs avant le validateur. Le bon indicateur pour supprimer une passe est le défaut supplémentaire trouvé par tâche validée. L’ADR prévoit ce bilan le 21 décembre 2026. [Contrat de revue](../../workflow/skills/review.md) · [Décision et critère de retour](../adr/0052-standard-tier-runs-one-cross-family-review.md)
- **Les catalogues de plugins peuvent chevaucher les skills distribués.** Sur le poste audité, le catalogue Codex propose deux entrées pour chacun de `codebase-design`, `research` et `grilling`. Le corps du premier est identique octet pour octet. Les deux autres versions diffèrent. La coexistence concerne la configuration locale. Le dépôt conserve la provenance amont et les trois runtimes. [Sources vendor](../../vendor/sources.tsv)
- **La taille des sorties d’outils se mesure au point de retour au modèle.** L’audit local permet de séparer Bash, Read, sous-agents, préfixe et cache. Pour mesurer le coût par tâche livrée, comparer des tâches de même niveau avec le même modèle, effort, résultat attendu et tests. La part en cache et le nombre de relances comptent dans ce bilan. [Audit d’usage](../../scripts/claude-usage-audit) · [Documentation Claude Code](https://code.claude.com/docs/en/costs)

Les 10 contrats Markdown de premier niveau, les 10 procédures initiales de `workflow/skills/` et les 6 gabarits de revue ou d’archive ont été inventoriés. Les règles Git, de PR, d’archive, d’investigation, de mémoire, d’orchestration, d’isolation de worktree et de re-revue portent des obligations spécialisées. Les garder accessibles par leur déclencheur évite de les imposer à une question simple. La politique de modèles, les hooks, les outils MCP natifs de Pi et les quatre axes Durable suivent leurs contrats existants. [Orchestration](../../workflow/skills/orchestration.md) · [Tours de revue](../../workflow/skills/review-rounds.md) · [MCP natif sur Pi](../adr/0053-use-pi-native-mcp-and-codemode.md)

<details><summary>Inventaire des contrats et gabarits, en jetons par fichier</summary>

| Source | Avant | Après |
| --- | ---: | ---: |
| [workflow/agent-rules.md](../../workflow/agent-rules.md) | 1 049 | 712 |
| [workflow/answer-quality.md](../../workflow/answer-quality.md) | 802 | 380 |
| [workflow/git-contract.md](../../workflow/git-contract.md) | 799 | 799 |
| [workflow/linear-ticket-template.md](../../workflow/linear-ticket-template.md) | 208 | 283 |
| [workflow/plan-archive.md](../../workflow/plan-archive.md) | 1 647 | 1 647 |
| [workflow/pr-body-contract.md](../../workflow/pr-body-contract.md) | 1 534 | 1 534 |
| [workflow/review-rubric.md](../../workflow/review-rubric.md) | 2 374 | 2 374 |
| [workflow/skill-design.md](../../workflow/skill-design.md) | 562 | 585 |
| [workflow/skills/adversary.md](../../workflow/skills/adversary.md) | 1 635 | 1 618 |
| [workflow/skills/council-reuse.md](../../workflow/skills/council-reuse.md) | — | 413 |
| [workflow/skills/implementation-loop.md](../../workflow/skills/implementation-loop.md) | 3 634 | 3 245 |
| [workflow/skills/investigation.md](../../workflow/skills/investigation.md) | 781 | 781 |
| [workflow/skills/linear-ticket-create.md](../../workflow/skills/linear-ticket-create.md) | 986 | 362 |
| [workflow/skills/obvault-memory.md](../../workflow/skills/obvault-memory.md) | 1 353 | 1 353 |
| [workflow/skills/orchestration.md](../../workflow/skills/orchestration.md) | 1 421 | 1 421 |
| [workflow/skills/plan-loop.md](../../workflow/skills/plan-loop.md) | 907 | 529 |
| [workflow/skills/review-rounds.md](../../workflow/skills/review-rounds.md) | 1 138 | 1 138 |
| [workflow/skills/review.md](../../workflow/skills/review.md) | 2 838 | 2 838 |
| [workflow/skills/worktree-isolation.md](../../workflow/skills/worktree-isolation.md) | 391 | 391 |
| [workflow/spec.md](../../workflow/spec.md) | 2 478 | 1 484 |
| [workflow/templates/escaped-defect.md](../../workflow/templates/escaped-defect.md) | 344 | 344 |
| [workflow/templates/plan-archive.md](../../workflow/templates/plan-archive.md) | 326 | 326 |
| [workflow/templates/review-lead.md](../../workflow/templates/review-lead.md) | 738 | 738 |
| [workflow/templates/review-logic-hunter.md](../../workflow/templates/review-logic-hunter.md) | 1 181 | 1 181 |
| [workflow/templates/review-spec-hunter.md](../../workflow/templates/review-spec-hunter.md) | 260 | 260 |
| [workflow/templates/review-threat-hunter.md](../../workflow/templates/review-threat-hunter.md) | 1 370 | 1 370 |
| [workflow/ticket-template.md](../../workflow/ticket-template.md) | 692 | 692 |

</details>

## Combien de cérémonial garder

Sur la PR 147, Établi a dépensé **11 appels de relecture délégués avant GitHub**. Deux ont examiné le plan. Chacun des deux tours sur le changement complet a mobilisé trois relecteurs, puis trois autres ont examiné le dernier correctif. Ce dernier tour portait sur une ligne shell restaurée, deux consignes et les chiffres recalculés. Il n’a apporté aucun constat nouveau. En revanche, le premier tour avait retrouvé des obligations perdues. Après publication, le bot GitHub a encore repéré un état de sortie mal expliqué et un renvoi vers une grille de revue lue dans l’arbre examiné. Le renvoi existait déjà avant la PR. Le lanceur confirme les deux situations. Le skill embarque maintenant ses critères et l’opérateur distingue les constats conservés d’une publication confirmée. [Archive de la tâche](../plan/20261129-workflow-context.md) · [Revue GitHub du commit examiné](https://github.com/Tonours/etabli/pull/147#pullrequestreview-6101266704) · [Lanceur](../../claude/scopes/work/scripts/pr-council-review/run.sh)

**Allègements appliqués.** Une réponse ponctuelle terminée peut se clore sans note de passation. Pour un travail planifié, la réponse donne le résultat, la vérification décisive, les risques ouverts et le lien vers les preuves. Un contrôle requis absent, en échec ou non concluant reste visible dans la réponse. Sans plan, les preuves applicables y figurent directement. [Règles communes](../../workflow/agent-rules.md#execution) · [Clôture](../../workflow/answer-quality.md)

Dans le test d’installation du workflow, 65 des 271 vérifications de texte littéral examinées étaient déjà couvertes. Chercher une phrase entière vérifie aussi la présence d’un fragment de cette phrase. Dans 39 cas, le même contrat était contrôlé à la source et dans sa copie installée, dont le test vérifie aussi l’identité octet pour octet. Ces 65 assertions ont été retirées, ainsi que celle qui imposait l’ordre de deux synonymes dans le glossaire. J’ai inversé ces synonymes dans une copie jetable. L’ancien test échoue sur cette modification et le nouveau passe. Changer la règle d’une seule revue ou altérer uniquement la copie installée fait toujours échouer le nouveau test. [Test du scaffold](../../tests/workflow-scaffold-smoke.sh) · [Comparaisons utilisées](../../tests/lib/workflow-scaffold.sh)

Sur un même état du dépôt, `core` et `shell-docs` sélectionnent 18 et 43 contrôles, avec 13 noms en commun. Leur union en contient 48. Sur cette PR, `scripts/verify-agentic-infra full` couvre les 48 une seule fois et ajoute deux contrôles Pi. Cela évite 13 répétitions avant publication. Sur un changement ordinaire, le groupe correspondant à la surface reste le point de départ. [Manifeste des contrôles](../../workflow/runtime/agentic-infra-checks.tsv)

**Deux simplifications à essayer ensuite.**

1. Pour un changement standard, essayer quatre rubriques qui couvrent le mandat et son périmètre, la modification, les preuves attendues et les risques ou décisions. On peut répartir ces informations dans les champs existants. Une question terminée et un correctif borné gardent leur parcours sans fichier de plan. Dans un répertoire temporaire, le vrai `plan-cleanup` a lu un plan de quatre rubriques en DRAFT puis en READY, refusé son archive avec un mauvais hash et nettoyé le plan avec le bon. Cet essai valide le lecteur de fichiers et le nettoyage. La qualité d’une passation reste à vérifier sur une tâche réelle. Durable initialise ses champs depuis les 16 titres du gabarit actuel et vérifie son propre reçu de revue. [Gabarit](../../PLAN_TEMPLATE.md) · [Outil](../../scripts/plan-cleanup) · [Plan natif](../../durable/src/plan-doc.ts)
2. Sur une retouche déjà identifiée, vérifier exactement ce qui a changé. Une restauration à l’identique se prouve par comparaison et par le test qui reproduit le problème. S’il reste un doute de sens, demander un seul avis ciblé. Reprendre la revue complète si le correctif modifie un droit, la persistance, une opération irréversible, la règle de revue elle-même ou élargit le périmètre. Sur le dernier tour de cette PR, un avis ciblé aurait ramené le total de 11 à 9 appels. C’est une simulation sur une tâche. Le dépôt ne fournit pas encore assez d’observations pour estimer le taux de défauts d’une telle règle. [Tours actuels](../../workflow/skills/review-rounds.md) · [Décision sur la revue standard](../adr/0052-standard-tier-runs-one-cross-family-review.md)

Je garderais la revue standard indépendante pendant la mesure déjà prévue le 21 décembre. Dans cet instantané du dépôt, deux archives du 24 novembre déclarent une revue standard et une seule utilise le libellé exact du compteur. L’ADR prévoit de prolonger la mesure sous cinq archives admissibles. Pour chaque passe, le signal à regarder est le défaut supplémentaire qu’elle a fait corriger avant livraison. [Archive au libellé canonique](../plan/20261124-own-only-purge-settled.md) · [Seconde archive](../plan/20261124-council-unjudged-calls.md) · [Critère de décision](../adr/0052-standard-tier-runs-one-cross-family-review.md)

## Essai sur un modèle réel

L’essai porte sur les révisions `6c18da3b` et `09ab3442`. La correction ultérieure retire le renvoi à la grille locale. Deux processus neufs de Claude Code 2.1.332 (version relevée par `claude --version`), sans outils, reçoivent chacun le skill complet et les mêmes deux cas synthétiques. Ordre fixé avant l’essai : version condensée, puis version initiale. Les deux réponses Sonnet 5.5 ont placé le dépassement de taille parmi les suggestions et identifié l’état partiellement écrit du second cas comme bloquant. Le CLI a également comptabilisé Haiku 5.5 dans les deux exécutions. Le champ `modelUsage` permet de l’inclure dans le total. Il ne donne pas le motif de cet appel.

| Compteur du CLI | Avant | Après |
| --- | ---: | ---: |
| Entrées Sonnet, ordinaires + écriture + lecture cache | 2 + 4 872 + 1 711 = **6 585** | 2 + 2 752 + 649 = **3 403** |
| Sorties Sonnet | 687 | 648 |
| Entrées / sorties Haiku supplémentaires (`modelUsage`) | 5 503 / 423 | 2 321 / 376 |
| Total tous modèles, entrées / sorties | **12 088 / 1 110** | **5 724 / 1 024** |
| Cas conformes aux deux attentes prédéfinies | 2/2 | 2/2 |

Une exécution par version suffit pour constater ces deux verdicts et ces compteurs. Elle ne mesure ni la détection des défauts sur de vraies PR, ni un gain moyen de facture. L’ordre peut influencer le cache. Le gain statique du prompt et les compteurs réels répondent à deux questions différentes.

<details><summary>Reproduire les comptages de fichiers</summary>

Depuis le dépôt à la révision livrée par cet audit, exécuter la commande avec la base et le HEAD à comparer. Les chemins ajoutés sur une branche conditionnelle et le gabarit devenu optionnel sont déclarés explicitement. Le tokenizer est temporaire et reste hors des dépendances du projet.

```sh
uv run --no-project --with tiktoken==0.12.0 python - 6c18da3b HEAD <<'PY'
import re, subprocess, sys
import tiktoken

before, after = sys.argv[1:]
enc = tiktoken.get_encoding("o200k_base")
def read(ref, path):
    return subprocess.check_output(["git", "show", f"{ref}:{path}"]).decode()
def tokens(s):
    return len(enc.encode_ordinary(s))
def show(label, paths, added=(), before_only=()):
    def count(ref, files):
        return sum(tokens(read(ref, path)) for path in dict.fromkeys(files))
    print(f"{label:40} {count(before, [*paths, *before_only]):5} {count(after, [*paths, *added]):5}")

E = ["AGENTS.md", "workflow/agent-rules.md", "workflow/spec.md"]
P, I, H = ["workflow/skills/" + n + ".md" for n in ("plan-loop","implementation-loop","adversary")]
T, F = "PLAN_TEMPLATE.md", "PLAN_TEMPLATE_FULL.md"
def skill(name, scope="shared"):
    return f"skills/{scope}/{name}/SKILL.md"
W, C = skill("plan-implement"), skill("pr-council-review", "work")
receipt = ["workflow/skills/council-reuse.md"]
for label, paths in [
    ("Shared entry", E), ("Claude adapter", ["claude/claude-global.md", "CLAUDE.md"]),
    ("Codex adapter", ["codex/AGENTS.md"]), ("Pi adapter beyond E", []),
    ("Answer", E+["workflow/answer-quality.md"]), ("Bounded fix / Durable shared docs", E+[I]),
    ("Plan only", E+[skill("plan-loop"),P,T]), ("Standard to implementation", E+[W,P,T,I]),
    ("High risk to implementation", E+[W,P,F,I,skill("adversary"),H]),
    ("Council caller dry/post/failure", [C]), ("Council embedded skill", [skill("thermo-nuclear-code-quality-review")])]:
    show(label,paths)
show("Plan-implement records receipt", [W], receipt)
show("Council consumes receipt", [C], receipt)
show("Producer + consumer same context", [W,C], receipt)
show("Writing with examples", [skill("write-direct")], ["skills/shared/write-direct/examples.md"])
linear = [skill("linear-ticket-create", "work"), "workflow/skills/linear-ticket-create.md", "workflow/linear-ticket-template.md"]
show("Linear implementation issue", linear, before_only=["workflow/ticket-template.md"])
show("Linear with generic template", linear+["workflow/ticket-template.md"])
desc = {before: 0, after: 0}
for row in read(before,"workflow/runtime/skill-surface.tsv").splitlines():
    if not row or row.startswith("#"): continue
    name, source, _, _ = row.split("\t")
    path = f"skills/{name}/SKILL.md" if source=="etabli" else f"vendor/{source}/skills/{name}/SKILL.md"
    show(name,[path])
    if source=="etabli":
        for ref in (before, after):
            field = re.search(r"^description: (.+(?:\n[ \t]+[^\n]+)*)",read(ref,path),re.M)[1]
            desc[ref] += tokens(" ".join(field.removeprefix(">-").split()))
print("First-party descriptions", desc[before], desc[after])

workflow_paths = subprocess.check_output(["git","ls-tree","-r","--name-only",after,"workflow"], text=True).splitlines()
for path in workflow_paths:
    if re.fullmatch(r"workflow/(?:skills/|templates/)?[^/]+\.md",path):
        if path in receipt:
            show(path, [], receipt)
        else:
            show(path, [path])
PY
```
</details>

<details><summary>Entrées de l’essai Claude Code</summary>

Depuis un répertoire temporaire sans instructions de projet, envoyer le contenu du skill aux révisions `6c18da3b` et `09ab3442` respectivement, puis le texte ci-dessous, à une invocation neuve de la commande. La version du binaire est relevée par `claude --version`. Le corps de cas, encodé en UTF-8 avec un saut de ligne final, a le SHA-256 `003613b05693d1ac674b927c91aa0b1d4ba4b13e9ad1eb59abf7e42fd3ffcd9c`.

```sh
claude -p --restricted --safe-mode --strict-mcp-config --no-session-persistence --tools '' --model claude-sonnet-5-5 --effort medium --output-format json
```

```text
Apply the supplied maintainability skill to these two independent synthetic diff fixtures. All deciding code is in this message. Return one short entry per case: disposition, evidence, and smallest remedy. No tools.

A. catalog.ts grew from 995 to 1004 lines solely by adding a supported display-name entry to the existing alphabetized readonly table. Its nine new lines follow the module's entry format. The only caller looks up by the same key type as before, and its exhaustive table test includes the new entry. Product requires this new entry. No runtime failure is evidenced.

B. renameMany must leave every name unchanged when any proposed title is blank. The complete new body is below. Its sole caller awaits it and returns failure on error; it does not undo writes. Each store.set commits independently. Given existing x=old, y=older, the request supplies [{id:"x",title:"new"},{id:"y",title:""}].
async function renameMany(entries) {
  for (const entry of entries) {
    if (!entry.title.trim()) throw Error("blank");
    await store.set(entry.id, entry.title);
  }
}
```
</details>
