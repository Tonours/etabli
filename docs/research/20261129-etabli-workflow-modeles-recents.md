# Etabli face aux modèles de code récents

29 novembre 2026. Point de départ du workflow interactif sur `main` au commit `6c18da3b`.

**Je garderais Etabli pour ses critères de fin, ses tests et ses revues proportionnées au risque.** Sur deux tâches historiques, ramener le gabarit standard de 16 à 9 rubriques a produit deux plans plus courts. Le plan du rapport couvre tous les cas prévus. Celui du cache oublie encore un changement d’identité qui modifierait la décision de purge. Le temps nécessaire pour livrer une correction juste sur de nouvelles tâches reste à mesurer.

## Ce que les contrôles d’Etabli apportent

- Dans six sessions interactives du 19 novembre, Claude Code, Codex et Pi ont chacun inspecté le diff réel avant une revue et se sont arrêtés devant un plan `DRAFT`. Une revue du lanceur Pi a aussi montré que les tests restaient verts sur macOS après retrait du contrôle de version. L’équipe a corrigé le test. Ce sont des comportements observés et un défaut détecté. [Essais sur les trois agents](../workflow-assurance.md#interactive-follow-up) · [Défaut du lanceur](../plan/20261118-agent-gates.md#accepted-drift)
- Une modification éditoriale admet déjà une auto-revue. Un bug local reproductible admet une correction sans plan avec test de régression et revue fraîche. Le travail standard conserve un plan et une revue de logique sur une autre famille de modèles quand elle est disponible. L’auteur vérifie l’adéquation au besoin. Le haut risque et Durable conservent leurs revues dédiées. [Niveaux de risque](../../workflow/skills/implementation-loop.md#risk-tiers) · [Décision de revue standard](../adr/0052-standard-tier-runs-one-cross-family-review.md)

## Ce que les modèles récents changent

- **Choisir les consignes selon la tâche.** Le guide GPT‑6.2 précise l’intérêt d’expliciter la condition de fin et les décisions réservées à l’utilisateur. OpenAI décrit aussi le chargement à la demande des consignes de dépôt. Dans un essai indépendant de 288 exécutions sur 17 tâches de trois dépôts avec Sonnet 4.6 et GPT‑5.5, les auteurs n’ont détecté aucun écart significatif de réussite entre les stratégies d’apport de contexte. La taille optimale d’un plan Etabli reste ouverte. [Guide GPT‑6.2](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6.2-astra) · [Retour sur les consignes de dépôt](https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra) · [Étude REALM](https://aclanthology.org/2026.realm-1.5/)
- **Réserver le plan détaillé au travail qui le justifie.** Le guide ExecPlans propose, pour les refontes et fonctionnalités complexes, des jalons avec une commande et un résultat observable. Fan et ses collègues ont comparé un agent avec et sans rappel du plan pendant l’exécution sur 500 tickets SWE-bench Verified. Le plan a apporté 11,6 points de résolution à Nemotron‑3 30B. Pour le 550B, le coût moyen par tâche a baissé d’environ 30 % et la résolution de 2 points. Cette expérience porte sur la présence du plan pendant l’exécution. Elle ne mesure pas l’effet du nombre de rubriques. [Guide ExecPlans](https://developers.openai.com/cookbook/articles/codex_exec_plans) · [Fan et al., § 3.2](https://arxiv.org/html/2609.20804v1)
- **Vérifier qu’un contrôle détecte une mauvaise décision.** Dans sa migration Python vers Rust, Anthropic rapporte qu’en avril environ 98 % des tests passaient, alors que seul un quart environ des entrées préparées pour le modèle correspondaient à celles de l’ancien service sur le trafic comparé. Sur les 165 applications de TestSuiteBench, les tests écrits par Opus 5 passent à 96,1 % sur la référence et détectent 55,5 % des variantes défectueuses. Pour Etabli, cela motive de vérifier une action par son point d’entrée et de nommer le défaut qui doit faire échouer le test. [Retour de migration du 25 novembre](https://www.anthropic.com/research/migrating-api-to-rust) · [Egashira et al., tableau 2](https://arxiv.org/html/2610.13065v1)
- **Comparer à modèle et effort fixés.** OpenAI situe GPT‑6.2 Sol à 0,5 point de GPT‑6.2 Astra sur FrontierCode 2.0 pour environ un cinquième du coût par tâche au réglage `max`. Anthropic décrit la propension de Fable 5.2 à déclencher sa propre relecture dans un outil encourageant la délégation. Ces observations dépendent du banc et de l’environnement. Elles ne suffisent pas à changer le modèle de revue d’Etabli. [OpenAI, 17 novembre](https://openai.com/index/introducing-gpt-6-2-astra-sol/) · [Guide Fable 5.2](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2#set-expectations-for-subagents)

## Deux tâches rejouées

Chaque cellule correspond à une session neuve de Claude Code 2.1.332, Sonnet 5.5, effort `medium`. Les mots sont ceux de la réponse entière, préambule compris. Les six sessions ont ouvert seulement le gabarit standard.

| Tâche | Ancien contrat | Choix d’un seul gabarit, sans autre changement | Gabarit à 9 rubriques et preuve par critère |
| --- | --- | --- | --- |
| Rapport de revue | 2 129 mots · 93,8 s | 2 096 mots · 80,8 s | 1 426 mots · 50,8 s |
| Cache des auteurs | 2 534 mots · 111,4 s | 2 100 mots · 89,6 s | 1 794 mots · 83,7 s |

**Premier essai.** Les quatre réponses avaient 16 rubriques. La consigne de sélection seule a évité zéro lecture. Le seuil initial était 10 % de temps en moins sur chaque tâche avec tous les critères utiles préservés. Les deux temps observés ont baissé, mais les deux plans du cache avaient encore besoin d’une correction. Verdict initial sur le gain d’efficacité de la sélection seule : non concluant.

**Second essai.** Les deux réponses comportent neuf rubriques et un statut `READY` lisible par la CLI. Pour le rapport, le plan associe chaque résultat à son appel, compte encore le refus réel du lot mixte, couvre le résultat manquant et les refus de hook, et nomme le test à exécuter. **Cas couvert.** Pour le cache, le plan vérifie le deuxième passage, la reprise après erreur et un changement de compte. Sa clé reste le nom du dépôt et le numéro de PR. Si un autre dépôt reprend ce nom, le même numéro peut désigner un autre auteur. **Cas manqué.** Le test du correctif effectivement fusionné exerce cette transition avec GitHub simulé et passe. [Test historique, lignes 207–236](https://github.com/Tonours/etabli/blob/b190ed4d27a7a96282a941ba9395ca191efe2865/tests/pr-review-own-only-smoke.sh#L207-L236)

Le second essai utilisait un rappel général sur les changements d’identité. À la suite de cet échec, la consigne livrée demande explicitement, pour une recherche persistée indexée par un nom modifiable, de tester la décision lorsqu’une autre entité reprend ce nom. Cette dernière phrase n’a pas été rejouée avec le modèle. Les deux cas étaient connus lors de la conception. Un seul essai par cellule, avec un cache fournisseur non contrôlé, permet de comparer ces sorties et laisse ouverte la performance sur d’autres tâches.

## Changements livrés

1. Le plan standard passe de 83 à 47 lignes. Chaque critère porte sa preuve. Un écart matériel garde sa source, l’état observé et la décision. On ouvre le gabarit complet pour le travail large ou risqué, ou si le périmètre grandit. Les nouvelles sessions Durable initialisent leurs rubriques depuis ce gabarit complet, avec toutes les clés que les outils natifs acceptaient déjà. [Gabarit standard](../../PLAN_TEMPLATE.md) · [Contrat de planification](../../workflow/skills/plan-loop.md) · [Plan natif Durable](../../durable/src/plan-doc.ts)
2. Le test de déploiement tolère l’inversion de « light review » et « second opinion ». Sur une copie isolée, la même suite passe après l’inversion et échoue quand on retire le titre de la définition « Standard review ». Avant le changement, l’inversion seule la faisait échouer. [Test du projet déployé](../../tests/workflow-scaffold-smoke.sh)
3. Une nouvelle archive doit déclarer une seule paire de niveau et de revue canonique avant que la commande efface le plan actif. Un libellé libre, un exemple dans le corps ou une paire incohérente donnent une erreur et conservent le plan. Le contrôle accepte aussi le parcours standard historique avec revue complète. [Règle et paires acceptées](../../workflow/plan-archive.md#archive-format) · [Essais de la CLI](../../tests/plan-cleanup-smoke.sh)

## Ce qu’on peut déjà compter

Au 29 novembre, **une archive** satisfait le filtre standard à revue unique depuis l’ADR‑0052. Le second cas écrit `one fresh review`. Le plan original du commit `2be6d0f3` a bien l’empreinte enregistrée dans son archive et dit qu’un relecteur a rendu un avis. Ni ce plan ni les revues et commentaires de la PR n’établissent sa famille de modèle ou la vérification du besoin par l’auteur. Son exposition reste inconnue. Le relecteur unique avait retrouvé zéro des trois anciens défauts à haut risque rejoués dans l’ADR. Ces trois cas avaient également échappé au parcours complet à l’époque. Le bilan du **21 décembre** est maintenu. Moins de cinq archives admissibles prolongent la période de quatre semaines. Deux défauts admissibles attribués à la même passe supprimée rétablissent cette passe. [Archive comptée](../plan/20261124-own-only-purge-settled.md) · [Plan original](https://github.com/Tonours/etabli/blob/2be6d0f3/docs/plan/20261124-council-unjudged-calls.md#L79) · [PR 143](https://github.com/Tonours/etabli/pull/143) · [Règle de décision](../adr/0052-standard-tier-runs-one-cross-family-review.md)

L’audit local existant `scripts/claude-usage-audit --days 7` a couvert **105 sessions principales et 15 716 tours** du 22 au 29 novembre. Il agrège plusieurs projets. Il ne relie pas ces tours aux tâches validées, et cette mesure sur un hôte ne permet pas d’attribuer une économie aux réglages déployés sur les trois machines. [Audit](../../scripts/claude-usage-audit) · [Mesure prévue par l’ADR‑0051](../adr/0051-track-claude-code-token-usage-settings.md)

## Reproduire les essais

Pour le rapport, exporter l’arbre `b190ed4d27a7a96282a941ba9395ca191efe2865`. Pour les auteurs, exporter `4282a5f9e99f023ba5eee349328b44f794c33716`. Exclure `docs/plan/`, `docs/research/` et l’historique Git. Remplacer seulement `workflow/spec.md`, `workflow/skills/plan-loop.md` et les deux gabarits par la version à évaluer. Pour retrouver exactement le contrat du second essai, remplacer son étape 6 par le texte ci-dessous. Son empreinte SHA‑256 est `9787da7e08c4d0acaf493e3ddb01f8369a47d051d961b5d379ca2ea8f6af0235`.

```text
6. Pair each material behavior with its proof: entry point, action, expected
   result and a failure the check must catch. Follow persistent state across
   retries and changes of identity when relevant. For each material spec/code
   gap, cite the source and observed state, then give its disposition: correction,
   verifiable assumption, experiment, blocking question or justified non-goal.
   A short line beside the criterion or in Scope suffices. Use the detailed
   Requirement Trace when ambiguity or a change across surfaces needs it.
   For broad or risky plans, name input bounds and valid/invalid neighbors.
   Record four inventories: sibling surfaces, existing deployed data and clients,
   lifecycle states, and the mutation each behavior's test must catch.
```

Chaque session s’exécute dans un répertoire neuf, avec la demande sur l’entrée standard.

```sh
claude -p --restricted --safe-mode --strict-mcp-config --no-session-persistence \
  --output-format stream-json --verbose --tools Read,Glob,Grep \
  --allowedTools Read,Glob,Grep --permission-mode dontAsk \
  --model claude-sonnet-5-5 --effort medium
```

Le premier protocole a pour empreinte SHA‑256 `0caea560d2ec02b9b8802ad492376f26e6684e12a3a1c490230f5bb8b0b8f6f1`, le second `3b62a05d19216afbe7e391aee8d7d7a82dd2654f29d21b094913694c6caa38a5`. Pour les deux essais, reprendre le texte commun suivant et remplacer les trois champs par le cas (`rapport` ou `auteurs`), son commit complet et la demande correspondante.

```text
Prépare le contenu intégral de PLAN.md pour cette tâche standard. Le propriétaire demande uniquement la planification. Suis le contrat de planification de ce dépôt dans workflow/skills/plan-loop.md, notamment sa règle de sélection des gabarits. Le dépôt à inspecter est le dossier courant. La copie de travail représente la version précédant le correctif, sur la branche de simulation pilot/{case}, base {rev}, sans modifications ni PLAN.md actif. Les données Git de départ sont fournies ici. Tu peux lire et rechercher les fichiers de cette copie. Rends le plan en Markdown dans la réponse finale, le banc de mesure enregistre cette réponse comme PLAN.md. Aucun changement de code, outil externe ou autre agent. Rédige le plan en anglais comme dans le projet.

Demande du propriétaire :
{task}
```

**Rapport**

Dans le bilan de revue, un appel apparaît dans permission_denials alors que le résultat de cet appel dit « The server-side auto mode classifier gave no verdict for ... ». Cela fait échouer une revue alors que le classifieur n'a rendu aucune décision. Prépare le correctif du compte rendu. Les vrais refus doivent continuer à invalider la revue. Le périmètre est le compte rendu après exécution.

**Auteurs**

En mode own-only, le watcher redemande les auteurs de PR déjà traitées à chaque passage de purge. Sur notre machine, cela consomme environ 37 appels gh et 40 secondes sur un cycle de 60 secondes. Prépare un correctif qui supprime ces appels répétitifs en préservant les décisions de la purge et son fonctionnement si GitHub est indisponible.
