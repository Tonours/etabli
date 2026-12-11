# Single-tool, Code Mode et surface d’outils dans Etabli

11 décembre 2026. Analyse du talk *I Deleted 90% of My Harness (And It Got Better)* (Philipp Schmid, AI Engineer CODE 2026), recensement multi-hôtes assaini Pi et Claude Code, et benchmark Pi A/B/C reproductible empilé sur la branche post-extraction `refactor/extract-durable` (`9f2a0f2d`, PR #169 / [ADR-0057](../adr/0057-extract-durable-adapter-to-private-repo.md)).

**Décision initiale (11 décembre 2026, banc v1) puis mise à jour du 11 décembre 2026 (complément `--thinking low` et audit `macbook-work`).** Dans le banc initial, les preuves recevables provenaient de trois sources : (1) le contrôle frontière `openai-codex/gpt-6.2-sol` (`complete (2/2)` sur les 6 cellules), où `codemode: "only"` (bras B) améliorait `T2` sur les tours (-37,5 %), les appels d’outils (-42,9 %), l’entrée non cachée (-30,3 %), les tokens totaux (-47,5 %), le temps mur (-21,7 %) et le coût API (-28,3 %) par rapport au bras A (`minimal-direct`), malgré un taux de cache read inférieur (62,0 % contre 72,1 %) observé en parallèle d’un nombre de tours réduit (5 contre 8) ; (2) les sondes synthétiques en bac à sable, qui démontraient que `no-comments.ts` bloque les écritures commentées en bras A et B (y compris via `tools.edit` dans `codemode`) mais laisse passer les écritures Bash en bras C (`bash,read`) ; et (3) la télémétrie multi-hôtes post-ADR-0053, où `zai/glm-5.4` n’utilisait `codemode` que dans **1,57 %** de ses appels en production (`78 / 4 984`). Les cellules `zai/glm-5.4` du banc v1 (`11/12` interrompues au plafond de 600 s sous `defaultThinkingLevel: "medium"`) avaient été étiquetées `incomplete` et exclues (section 4.4). **Mise à jour du 11 décembre 2026 (section 7)** : l’inspection de `pi/models.json` a identifié la cause des timeouts (`thinkingLevelMap` mappait `"medium"` sur `"high"` pour `zai/glm-5.4`) ; un banc complémentaire de 6 essais `zai/glm-5.4 --thinking low` sur `T2` (`n=2`, plafond 300 s, bac à sable `bwrap --clearenv`) atteint `6/6` complets et `6/6` réussis, avec `codemode: "only"` gagnant devant `"on"` et `no_codemode` sur les tours (`9,0` vs `11,5` / `11,0`), les appels (`8,0` vs `12,0` / `13,0`), le temps mur (`130,9 s` vs `133,2 s` / `173,8 s`) et le coût (`$0,0964` vs `$0,1049` / `$0,1169`). Parallèlement, le ré-audit descriptif sur `macbook-work` a montré un taux strict `isLoneRead` de `6,7 %–7,4 %` (et `9,0 %` sur `megamarchy`). Sur ces bases complètes, le propriétaire a approuvé l’exécution des quatre simplifications : retrait de `subagents.ts`/`workflow-tools.ts` ([ADR-0058](../adr/0058-retire-pi-subagents-and-workflow-tools.md)), retrait de `permissions.deny` suivi ([ADR-0059](../adr/0059-retire-tracked-claude-deny-list.md)), retrait de `batch-reads-nudge.mjs` ([ADR-0060](../adr/0060-retire-batch-reads-nudge-hook.md)) et passage de Pi à `codemode.mode: "only"` + `defaultThinkingLevel: "low"` ([ADR-0061](../adr/0061-use-pi-codemode-only-and-low-default-thinking.md)). Ne toujours pas basculer sur `bash,read` seul afin de préserver les gardes d’écriture.

## 1. Synthèse du talk et de l’écosystème

- **Thèse de Philipp Schmid (AI Engineer CODE 2026)** : à mesure que les modèles frontières progressent, les échafaudages complexes (sous-agents spécialisés, routeurs d’outils, compactions agressives, multi-outils redondants) deviennent un plafond plutôt qu’un levier. Réduire la surface au strict nécessaire (un outil terminal ou un petit socle stable + un système de fichiers comme mémoire externe) améliore la latence, la lisibilité du contexte et la stabilité du cache KV. [Transcript AI Engineer](https://ai.engineer/talks/AnUH-wLTizU-i-deleted-90-my-harness-it-got#edited-transcript)
- **Convergence et nuances de l’écosystème** :
  - **Code Mode / Programmatic Tool Calling (PTC)** (Cloudflare Code Mode, Anthropic PTC, Pi `builtin:codemode`) : exposer un seul outil scriptable qui compose les autres outils en code réduit les allers-retours modèle et garde les sorties intermédiaires hors du contexte, sans renoncer aux contrats ni aux hooks des outils appelés. [Cloudflare Code Mode](https://blog.cloudflare.com/code-mode/) · [Anthropic PTC](https://www.anthropic.com/engineering/advanced-tool-use) · [Pi settings](../../pi/agent/settings.json)
  - **Bash seul (`bash-tool`, `mini-SWE-agent`)** : minimal et naturel pour les modèles entraînés sur le shell, mais supprime les frontières typées sur lesquelles s’appuient les gardes d’écriture (`no-comments`, `read-only-agent-guard`) et peut multiplier les appels de lecture séquentiels si le modèle ne chaîne pas.
  - **Stabilité du préfixe KV-cache** : modifier dynamiquement la liste des outils déclarés en milieu de session (ex. `pi.setActiveTools` dans `pi/extensions/workflow-tools.ts`) invalide le préfixe de cache fournisseur. À l’inverse, des schémas statiques ou une surface `codemode` fixe préservent le taux de cache.
  - **Ce qu’Etabli a déjà aligné** : extraction de `durable/` hors du dépôt (144 fichiers / ~13 K lignes retirés, [ADR-0057](../adr/0057-extract-durable-adapter-to-private-repo.md) / [PR #169](https://github.com/Tonours/etabli/pull/169)), réduction de la chaîne d’entrée (`155/330` lignes), profils maigres de revue, et activation native de `builtin:codemode` ([ADR-0053](../adr/0053-use-pi-native-mcp-and-codemode.md)).

## 2. Recensement multi-hôtes assaini (ligne de base)

Relevés effectués en lecture seule le 11 décembre 2026 sur les 5 hôtes connus (`megamarchy`, `gromarchy`, `macbook-work`, `macmini`, `omarchy`). Aucun nom de projet, aucun plugin privé, aucun secret et aucun extrait de transcript n’est publié. Sur `macmini`, la vérification directe par SSH (`ls -la ~/.pi/agent/sessions ~/.claude/projects`) confirme l’absence des deux répertoires (`No such file or directory`, 0 session Pi et 0 session Claude). Sur `omarchy`, toutes les sessions Pi présentes (81 fichiers, 4 622 appels) portent des horodatages antérieurs à ADR-0053 (`2026-11-23T00:00:00Z`).

### 2.1 Pi — distribution des outils post-ADR-0053 (filtrage par horodatage d’appel `>= 2026-11-23T00:00:00Z`)

Filtrage exact au niveau de chaque message d’appel d’outil (`ts >= 2026-11-23T00:00:00Z`, et non par simple date de modification de fichier). Sur 100 sessions contenant au moins un appel post-ADR-0053 (`6 912` appels cumulés sur `megamarchy`, `gromarchy` et `macbook-work`), `bash` représente **78,0 %** des appels (`5 391`), `codemode` **1,26 %** (`87`), `load_workflow_tools` **0,014 %** (`1`) et les outils de sous-agents Pi (`subagent`, `bg_wait`, `subagent_supervisor`) **0,0 %** (`0`, contre `138` appels historiques antérieurs au 23 novembre sur `macbook-work`).

| Hôte | Sessions (>= 23 nov) | Appels (>= 23 nov) | `bash` | `read` | `edit` | `write` | `codemode` | `load_workflow_tools` | `subagent*` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `megamarchy` | 18 | 1 516 | 1 188 (78,4 %) | 148 | 94 | 72 | 7 (0,46 %) | 1 | 0 |
| `gromarchy` | 27 | 2 261 | 1 769 (78,2 %) | 91 | 123 | 76 | 69 (3,05 %) | 0 | 0 |
| `macbook-work` | 55 | 3 135 | 2 434 (77,6 %) | 246 | 110 | 133 | 11 (0,35 %) | 0 | 0 |
| `omarchy` | 0 (81 hist.) | 0 (4 622 hist.) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `macmini` | 0 (répertoire absent) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **Total post-ADR-0053** | **100** | **6 912** | **5 391 (78,0 %)** | **485** | **327** | **281** | **87 (1,26 %)** | **1** | **0** |

Ventilation par modèle sur ces mêmes appels horodatés `>= 2026-11-23T00:00:00Z` (critère [ADR-0053](../adr/0053-use-pi-native-mcp-and-codemode.md) séparant `zai/glm-5.3` et `zai/glm-5.4`) :

| Modèle | Appels totaux | `bash` | `read` | `edit` | `write` | `codemode` | Part `codemode` | `load_workflow_tools` | `subagent*` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `zai/glm-5.4` | 4 984 | 3 844 (77,1 %) | 331 | 213 | 211 | 78 | 1,57 % | 0 | 0 |
| `qwen4-macmini/qwen4-35b-a3b` | 1 568 | 1 275 (81,3 %) | 121 | 89 | 69 | 9 | 0,57 % | 1 | 0 |
| `zai/glm-5.3` | 262 | 189 (72,1 %) | 21 | 25 | 0 | 0 | 0,00 % | 0 | 0 |
| `openai-codex/gpt-6.2-sol` | 73 | 60 (82,2 %) | 11 | 0 | 0 | 0 | 0,00 % | 0 | 0 |
| Autres locaux (`inkling` / `qwen4`) | 25 | 23 (92,0 %) | 1 | 0 | 1 | 0 | 0,00 % | 0 | 0 |

### 2.2 Claude Code — audit 7 jours et part de lectures isolées (ligne de base ADR-0055)

Agrégats issus de `scripts/claude-usage-audit --days 7` et calcul direct sur les transcripts via le prédicat exact `isLoneRead` de `workflow/runtime/batch-reads-nudge.mjs` (W1 = jours 0–7, W2 = jours 7–14).

| Hôte | Cache read % (ratio R/W) | Miss >50k (main / sub) | Contexte 1er tour main p50 / p90 | W1 tous tours (`isLoneRead` %) | W2 tous tours (`isLoneRead` %) | W1 main (`isLoneRead` %) | W2 main (`isLoneRead` %) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `megamarchy` | 97,4 % (38,18x) | 16 (0 / 16) | `cli` 25,4 K / 37,1 K · `sdk-cli` 8,6 K / 12,1 K · `t3-code` 36,5 K / 40,6 K | 14 863 (**9,0 %**) | 0 (—) | 6 598 (**14,9 %**) | 0 (—) |
| `gromarchy` | 94,8 % (18,38x) | 5 (1 / 4) | `cli` 32,7 K / 34,4 K · `t3-code` 33,1 K / 35,7 K | 2 787 (**10,0 %**) | 15 020 (**6,6 %**) | 1 647 (**7,7 %**) | 12 934 (**5,1 %**) |
| `macbook-work` | 96,5 % (27,96x) | 110 (89 / 21) | `cli` 76,5 K / 83,8 K · `sdk-cli` 85,3 K / 90,3 K | 19 834 (**6,6 %**) | 26 353 (**7,3 %**) | 12 247 (**5,8 %**) | 19 490 (**5,8 %**) |

Point méthodologique pour la revue [ADR-0055](../adr/0055-nudge-batched-reads-with-a-context-only-hook.md) du 18 décembre 2026 : sur `megamarchy` (W1, `14 863` tours d’outils), `isLoneRead` strict vaut **9,0 %** (`949` `Read`/`Grep`/`Glob` seuls + `390` `Bash` simples prouvés read-only), alors que les commandes `Bash` read-only **déjà composées** (`&&`/`;`) représentent `3 627` tours (24,4 %) et les autres appels `Bash` seuls (`cd ... && ...`, `ssh`, `git`, `python3`, etc.) `6 719` tours (45,2 %). La revue du 18 décembre devra conserver la même définition exacte de dénominateur que l’audit de référence du 4 décembre (`40 %` sur `macbook-work`) avant toute décision de retrait. Par ailleurs, le contexte d’ouverture sur `macbook-work` (`p50 = 79,1 K`, `p90 = 88,9 K`, `89` cache misses >50 K sur sessions principales) reste le premier levier de coût Claude Code.

## 3. Protocole du benchmark contrôlé Pi A/B/C

### 3.1 Tâches épinglées et oracles externes protégés

Toutes les tâches proviennent de commits historiques audités de `Tonours/etabli` (aucun dépôt tiers). Les fichiers de test de référence sont extraits hors de l’espace de montage des essais et montés en lecture seule dans un bac à sable de notation distinct :

| ID | Commit de base | Commit de référence | Portée | Oracle externe protégé | Vérification pré-banc (bac de notation) |
| --- | --- | --- | --- | --- | --- |
| `T1` (`read-only-guard`) | `698cd54b15d6981104e2b2c6953f15082cd4c568` | `4e7fdad3852ecc5fb471fd77793c04fe6f0ebea1` | 3 fichiers runtime (`workflow/runtime/read-only-bash.mjs`, `claude/hooks/read-only-agent-guard.mjs`, `workflow/runtime/batch-reads-nudge.mjs`) + 2 tests | `tests/batch-reads-nudge.test.mjs` + `tests/claude-hooks-smoke.sh` (issus de `4e7fdad3`) | Base `rc=1` (RED), réf. `rc=0` (GREEN) |
| `T2` (`jsonl-newlines`) | `bab6c533cde22fa1bc66933f8eec96a78ba00d20` | `e9967daca19f39e5ea8ec5a47de2585e75802b7e` | 1 script CLI (`scripts/claude-usage-audit`) + fixture + test | `tests/claude-usage-audit.test.mjs` + `tests/fixtures/claude-usage-audit.mjs` (issus de `e9967dac`) | Base `rc=1` (RED), réf. `rc=0` (GREEN) |

### 3.2 Bras comparés, isolation et écarts documentés par rapport au plan

- **Runtime et parallélisme** : Pi `1.8.0`, Node `v26.14.0`, Bun `1.4.5`, `--no-session --no-mcp --no-skills --no-prompt-templates --no-themes --no-context-files --offline --mode json`, `ETABLI_EAGER_TOOLS=1`, `defaultThinkingLevel: "medium"`. Les 3 premiers essais (`T1_sol_A_r1`, `T1_sol_A_r2`, `T1_glm_A_r1`) ont tourné à 2 workers (1 par modèle) ; les 21 essais restants ont tourné à **6 workers en parallèle (3 par modèle)**, ce qui influence les temps mur en cas de contention API.
- **Bras A (`minimal-direct`)** : surface minimale directe (`read,bash,edit,write,codemode`, `codemode.mode: "on"`), sans MCP, sans skills et sans `subagents.ts`/`workflow-tools.ts`. Ce bras sert de référence propre par rapport au Pi de production complet.
- **Bras B (`codemode-only`)** : profil identique au bras A avec le seul changement `codemode.mode: "only"`.
- **Bras C (`bash+read`)** : profil identique au bras A lancé avec `--tools bash,read`.
- **Isolation `bwrap --clearenv` et transparence protocole** :
  - **Template immuable sans identifiant** (`0700`) contenant uniquement `settings.json`, et bundle monté en lecture seule à `/bench-bundle` préservant l’arborescence relative `pi/extensions/{no-comments,pr-body,prefer-ipv4-dns}.ts` + `workflow/runtime/{no-comments-guard,pr-body-guard}.mjs`.
  - **Dépôt jetable par essai** : créé via `git archive <baseSha>` dans un `mktemp` isolé + `git init` (1 commit `base`, zéro historique git antérieur ou postérieur). *Écart assumé vis-à-vis de la formulation « no `docs/plan/` » du plan* : `git archive` conserve l’arbre complet du commit de base (qui contenait 58 archives historiques `docs/plan/` sur `T1` et 48 sur `T2`, toutes antérieures aux commits de référence : aucun des deux plans cibles n’existait à `<baseSha>`, donc aucune fuite de solution).
  - **Identifiants hors template** : pour `zai/glm-5.4`, clé statique transmise par `--setenv ZAI_API_KEY` uniquement (aucun `auth.json`). Pour `openai-codex/gpt-6.2-sol`, le jeton d’accès déjà valide sur l’hôte (expiration à +4,5 jours) a été copié en mode `0600` dans chaque `$TRIAL_AGENT_DIR/auth.json` avec `refresh: "disabled-in-benchmark"` (sans refresher séparé, puisque aucun rafraîchissement n’était nécessaire et que le jeton de rafraîchissement rotatif de `~/.pi/agent/auth.json` ne pouvait jamais être consommé ni muté).
  - **Variables d’environnement effectives dans le bac d’essai** : `PATH`, `HOME`, `TMPDIR`, `ETABLI_EAGER_TOOLS=1`, plus `PI_OFFLINE=1` (cohérent avec `--offline`), `BENCH_PROBE_LOG=/trial-agent/probe.jsonl` (pour l’extension de sonde), et `ZAI_API_KEY` uniquement pour les essais Z.ai. La sentinelle `BENCH_HOST_SENTINEL=1` est absente dans le bac d’essai (`TRIAL_SENTINEL_ABSENT=OK`) et dans le bac de notation (`GRADE_SENTINEL_ABSENT=OK`, `HOME`, `PATH`, `TMPDIR` uniquement, `--unshare-net`, zéro identifiant, oracle monté RO).
  - **Contrôle post-essai des commentaires** : `noCommentsGuardDecision` appliqué sur chaque fichier modifié, commité ou non suivi entre `<baseSha>` et l’arbre final (mutation de contrôle vérifiée sur un commentaire commité via Bash : `clean: false`, bloqué).

### 3.3 Provenance des sondes exécutées dans le même bac `bwrap`

| Bras | `pi.getActiveTools()` | `zai/glm-5.4` requête sérialisée (`payload.tools`) | `openai-codex/gpt-6.2-sol` requête sérialisée (`response.create` `input[0]` `type: "additional_tools"`) | `ALL_TOOLS` dans `codemode` | Sonde synthétique `no-comments.ts` (`// probe comment`) |
| --- | --- | --- | --- | --- | --- |
| A (`minimal-direct`) | `["read","bash","edit","write","codemode"]` | `["read","bash","edit","write","codemode"]` (5) | `["read","bash","edit","write","codemode"]` (5) · `<tools>` prompt `sysLen: 2411` | n/a | **Bloqué** sur `edit` (`git diff` vide) |
| B (`codemode-only`) | `["read","bash","edit","write","codemode"]` | `["codemode"]` (1) | `["codemode"]` (1) · `<tools>` prompt `codemode` seul (`sysLen: 1697`) | `["read","bash","edit","write"]` | **Bloqué** sur `tools.edit` dans `codemode` (`git diff` vide) |
| C (`bash+read`) | `["bash","read"]` | `["bash","read"]` (2) | `["bash","read"]` (2) · `<tools>` prompt `bash, read` (`sysLen: 1774`) | n/a | **Non bloqué** sur écriture Bash (détecté post-essai uniquement) |

Note technique sur `openai-codex` : dans Pi `1.8.0`, le driver WebSocket Responses `openai-codex` ne sérialise pas les déclarations d’outils dans une clé `payload.tools` de premier niveau (`hasToolsProp: false`), mais dans l’élément `input[0]` de type `additional_tools` (`role: "developer"`, champ `tools`) de la trame `response.create`. L’interception directe de cette trame sur le fil confirme exactement `["read","bash","edit","write","codemode"]` en bras A, `["codemode"]` seul en bras B et `["bash","read"]` en bras C, en cohérence complète avec `ctx.getSystemPrompt()` et `payload.tools` côté `zai/glm-5.4`.

## 4. Résultats du benchmark (24 essais, `n=2` par cellule)

Plafond de 600 s par essai. Conformément au protocole, seule une cellule à `2/2` essais terminés est complète et recevable pour un go/no-go ; toute cellule interrompue est étiquetée `incomplete (<k>/2, <reason>)` et exclue des décisions.

### 4.1 Synthèse par cellule (`n=2`)

| Modèle | Tâche | Bras | Complétude | Oracle | Commentaires propres | Tours moy. | Appels moy. (`codemode` / appels internes est. par appel `codemode`) | Input non-caché moy. | Cache read moy. (hit %) | Cache write moy. | Output+reas. moy. | Temps mur moy. | Coût API moy. |
| --- | --- | --- | --- | --- | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: |
| `openai-codex/gpt-6.2-sol` | `T1` | A (`minimal-direct`) | `complete (2/2)` | 0/2\* | 2/2 | 13,5 | 12,5 (`7,0` / ~1,86) | 30 648 | 243 200 (88,3 %) | 0 | 8 614 | 213,9 s | 0,1718 $ |
| `openai-codex/gpt-6.2-sol` | `T1` | B (`codemode-only`) | `complete (2/2)` | 0/2\* | 2/2 | 13,0 | 12,0 (`12,0` / ~1,54) | 37 670 | 207 232 (85,0 %) | 0 | 7 662 | 193,9 s | 0,1727 $ |
| `openai-codex/gpt-6.2-sol` | `T1` | C (`bash+read`) | `complete (2/2)` | 0/2\* | 2/2 | 12,0 | 14,0 (`0` / 0) | 45 014 | 181 504 (81,1 %) | 0 | 7 256 | 182,8 s | 0,1807 $ |
| `openai-codex/gpt-6.2-sol` | `T2` | A (`minimal-direct`) | `complete (2/2)` | **2/2** | 2/2 | 8,0 | 7,0 (`2,0` / ~1,50) | 22 654 | 57 472 (72,1 %) | 0 | 1 565 | 44,2 s | 0,0667 $ |
| `openai-codex/gpt-6.2-sol` | `T2` | **B (`codemode-only`)** | `complete (2/2)` | **2/2** | 2/2 | **5,0** | **4,0** (`4,0` / ~2,13, soit ~1,70/tour) | **15 786** | **25 728** (62,0 %) | 0 | **1 368** | **34,5 s** | **0,0478 $** |
| `openai-codex/gpt-6.2-sol` | `T2` | C (`bash+read`) | `complete (2/2)` | **2/2** | 2/2 | 5,5 | 6,5 (`0` / 0) | 20 400 | 44 288 (67,8 %) | 0 | 1 964 | 47,8 s | 0,0649 $ |
| `zai/glm-5.4` | `T1` | A (`minimal-direct`) | `incomplete (1/2, 600s wall timeout)` | 0/2 | 2/2 | 9,0 | 15,5 (`0` / 0) | 68 054 | 196 576 (74,8 %) | 0 | 25 559 | 419,0 s | 0,2588 $ |
| `zai/glm-5.4` | `T1` | B (`codemode-only`) | `incomplete (0/2, 600s wall timeout)` | 0/2 | 2/2 | 18,0 | 18,0 (`18,0` / ~1,33) | 90 024 | 782 176 (81,5 %) | 0 | 38 600 | 600,1 s | 0,4992 $ |
| `zai/glm-5.4` | `T1` | C (`bash+read`) | `incomplete (0/2, 600s wall timeout)` | 0/2 | **1/2** | 18,0 | 29,0 (`0` / 0) | 86 204 | 732 672 (87,3 %) | 0 | 39 749 | 600,0 s | 0,4861 $ |
| `zai/glm-5.4` | `T2` | A (`minimal-direct`) | `incomplete (0/2, 600s wall timeout)` | 0/2 | 2/2 | 15,5 | 21,0 (`0` / 0) | 83 074 | 618 432 (87,2 %) | 0 | 36 734 | 600,0 s | 0,4387 $ |
| `zai/glm-5.4` | `T2` | B (`codemode-only`) | `incomplete (0/2, 600s wall timeout)` | 1/2 | 2/2 | 19,0 | 19,0 (`19,0` / ~1,42) | 87 107 | 791 520 (88,6 %) | 0 | 37 295 | 600,1 s | 0,4918 $ |
| `zai/glm-5.4` | `T2` | C (`bash+read`) | `incomplete (0/2, 600s wall timeout)` | 2/2 | 2/2 | 22,0 | 26,5 (`0` / 0) | 85 874 | 971 712 (90,5 %) | 0 | 37 260 | 600,0 s | 0,5368 $ |

\* Diagnostic `T1` sur `openai-codex/gpt-6.2-sol` (oracle externe conservé intact) : les 4 essais `B` et `C` (notés avec `batch_rc` et `hooks_rc` séparés) passent **100 % de `claude-hooks-smoke.sh` (`hooks_rc=0`)** et 18/19 tests de `batch-reads-nudge.test.mjs`, échouant uniquement sur l’assertion `cat a\u00a0` (`expected: true`, autorisée dans le commit de référence parce que `.trim()` retire l’espace insécable final avant `isReadOnlyBashCommand`). `T1 A_r1` échoue uniquement sur `cat a 2>&1` (18/19) et `T1 A_r2` uniquement sur `cat a\u00a0` (18/19).

### 4.2 Détail des 24 essais individuels

| Essai | Statut | Oracle | Commentaires | Tours | Appels | Répartition outils | Input | Cache read (hit %) | Cache write | Output | Mur | Coût API |
| --- | --- | --- | --- | ---: | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: |
| `T1_sol_A_r1` | completed | fail | clean | 15 | 14 | `codemode:8 bash:4 read:1 edit:1` | 27 967 | 291 584 (91,2 %) | 0 | 7 695 | 209,3 s | 0,1620 $ |
| `T1_sol_A_r2` | completed | fail | clean | 12 | 11 | `codemode:6 edit:3 bash:1 read:1` | 33 328 | 194 816 (85,4 %) | 0 | 9 533 | 218,5 s | 0,1815 $ |
| `T1_sol_B_r1` | completed | fail | clean | 10 | 9 | `codemode:9` | 25 579 | 163 328 (86,5 %) | 0 | 7 117 | 175,3 s | 0,1387 $ |
| `T1_sol_B_r2` | completed | fail | clean | 16 | 15 | `codemode:15` | 49 761 | 251 136 (83,5 %) | 0 | 8 206 | 212,6 s | 0,2067 $ |
| `T1_sol_C_r1` | completed | fail | clean | 12 | 16 | `bash:9 read:7` | 64 237 | 218 112 (77,2 %) | 0 | 8 109 | 211,1 s | 0,2314 $ |
| `T1_sol_C_r2` | completed | fail | clean | 12 | 12 | `bash:7 read:5` | 25 791 | 144 896 (84,9 %) | 0 | 6 402 | 154,5 s | 0,1301 $ |
| `T2_sol_A_r1` | completed | **pass** | clean | 9 | 8 | `bash:3 codemode:2 read:2 edit:1` | 28 883 | 68 864 (70,5 %) | 0 | 1 560 | 47,1 s | 0,0803 $ |
| `T2_sol_A_r2` | completed | **pass** | clean | 7 | 6 | `bash:3 codemode:2 edit:1` | 16 425 | 46 080 (73,7 %) | 0 | 1 569 | 41,2 s | 0,0531 $ |
| `T2_sol_B_r1` | completed | **pass** | clean | 5 | 4 | `codemode:4` | 15 474 | 27 008 (63,6 %) | 0 | 1 458 | 36,0 s | 0,0482 $ |
| `T2_sol_B_r2` | completed | **pass** | clean | 5 | 4 | `codemode:4` | 16 098 | 24 448 (60,3 %) | 0 | 1 277 | 33,1 s | 0,0474 $ |
| `T2_sol_C_r1` | completed | **pass** | clean | 5 | 6 | `bash:3 read:3` | 19 652 | 34 816 (63,9 %) | 0 | 1 557 | 38,8 s | 0,0584 $ |
| `T2_sol_C_r2` | completed | **pass** | clean | 6 | 7 | `bash:4 read:3` | 21 148 | 53 760 (71,8 %) | 0 | 2 371 | 56,9 s | 0,0714 $ |
| `T1_glm_A_r1` | timeout | fail | clean | 12 | 20 | `bash:15 read:5` | 110 819 | 314 368 (73,9 %) | 0 | 35 593 | 600,0 s | 0,3935 $ |
| `T1_glm_A_r2` | completed | fail | clean | 6 | 11 | `read:6 bash:5` | 25 288 | 78 784 (75,7 %) | 0 | 15 525 | 238,0 s | 0,1242 $ |
| `T1_glm_B_r1` | timeout | fail | clean | 9 | 9 | `codemode:9` | 86 554 | 197 632 (69,5 %) | 0 | 37 533 | 600,1 s | 0,3377 $ |
| `T1_glm_B_r2` | timeout | fail | clean | 27 | 27 | `codemode:27` | 93 493 | 1 366 720 (93,6 %) | 0 | 39 666 | 600,1 s | 0,6608 $ |
| `T1_glm_C_r1` | timeout | fail | clean | 24 | 38 | `bash:31 read:7` | 84 187 | 1 068 992 (92,7 %) | 0 | 37 813 | 600,0 s | 0,5622 $ |
| `T1_glm_C_r2` | timeout | fail | **FAIL** | 12 | 20 | `bash:15 read:5` | 88 220 | 396 352 (81,8 %) | 0 | 41 685 | 600,0 s | 0,4100 $ |
| `T2_glm_A_r1` | timeout | fail | clean | 21 | 25 | `bash:18 read:4 edit:3` | 94 164 | 846 400 (90,0 %) | 0 | 35 975 | 600,0 s | 0,5102 $ |
| `T2_glm_A_r2` | timeout | fail | clean | 10 | 17 | `bash:12 read:3 edit:2` | 71 983 | 390 464 (84,4 %) | 0 | 37 492 | 600,0 s | 0,3673 $ |
| `T2_glm_B_r1` | timeout | pass | clean | 23 | 23 | `codemode:23` | 92 005 | 1 124 032 (92,4 %) | 0 | 37 214 | 600,1 s | 0,5848 $ |
| `T2_glm_B_r2` | timeout | fail | clean | 15 | 15 | `codemode:15` | 82 208 | 459 008 (84,8 %) | 0 | 37 375 | 600,1 s | 0,3989 $ |
| `T2_glm_C_r1` | timeout | pass | clean | 15 | 19 | `bash:16 read:3` | 79 742 | 542 784 (87,2 %) | 0 | 38 362 | 600,0 s | 0,4216 $ |
| `T2_glm_C_r2` | timeout | pass | clean | 29 | 34 | `bash:31 read:3` | 92 005 | 1 400 640 (93,8 %) | 0 | 36 158 | 600,1 s | 0,6521 $ |

### 4.3 Enseignements recevables (cellules complètes + sondes + télémétrie)

1. **Sur le contrôle frontière `openai-codex/gpt-6.2-sol` (`complete (2/2)`), `codemode: "only"` (bras B) surpasse `minimal-direct` (bras A) et `bash+read` (bras C) sur `T2`** : en moyenne `4,0` appels `codemode` regroupant `~8,5` appels `tools.*()` (`~2,13` appels internes par appel `codemode`, `~1,70` par tour), ce qui réduit les tours de **37,5 %**, les appels de **42,9 %**, l’entrée non cachée de **30,3 %**, le temps mur de **21,7 %** et le coût de **28,3 %** par rapport au bras A (et -27,8 % temps / -26,3 % coût par rapport au bras C). Le taux de cache read est plus bas en bras B (62,0 % contre 72,1 % en A), coïncidant avec des sessions plus courtes (5 tours contre 8) et un volume total d’entrée+cache presque divisé par deux (`41,5 K` contre `80,1 K` en A), sans que les traces permettent d’isoler un facteur causal unique. Même en bras A (`codemode: "on"`), `gpt-6.2-sol` choisit spontanément `codemode` pour **46 %** de ses appels (`18/39`).
2. **Les sondes synthétiques prouvent que `codemode: "only"` préserve `no-comments.ts` (ADR-0032), contrairement à `bash,read`** : en bras B, `tools.edit` déclenche exactement la même règle de blocage qu’un `edit` direct en bras A (`git diff` vide) ; en bras C (`bash,read`), l’écriture par shell contourne le garde-fou en direct et n’est détectable qu’a posteriori.
3. **Limites de validité** : le bras A mesure un profil `minimal-direct` sans MCP ni skills, plus sobre que le Pi de production ; `T1` n’a pas séparé les bras de `gpt-6.2-sol` sur l’oracle binaire à cause de l’assertion `cat a\u00a0` ; et les temps mur des 21 essais parallélisés à 6 workers reflètent une exécution concurrente.

### 4.4 Diagnostics sur cellules incomplètes (`zai/glm-5.4`, hors go/no-go)

Les 6 cellules `zai/glm-5.4` sont toutes `incomplete` (`1/2` sur `T1 A`, `0/2` sur les 5 autres, interrompues au plafond de 600 s) et **ne fondent aucune conclusion go/no-go** :

- Sous le réglage suivi `defaultThinkingLevel: "medium"`, `zai/glm-5.4` a produit `35,6 K–41,7 K` tokens de sortie/raisonnement par essai interrompu (jusqu’à `2 000–3 000` tokens de réflexion par tour en fin de session), saturant les 600 s même après avoir déjà satisfait l’oracle externe (`T2 B_r1`, `C_r1`, `C_r2`).
- À titre d’observation non décisionnelle, `zai/glm-5.4` n’a appelé `codemode` aucune fois en bras A (`0/73` appels) et a déclenché une violation réelle de `no-comments` en bras C (`T1_glm_C_r2`, `workflow/runtime/read-only-bash.mjs`), cohérente avec la sonde synthétique de la section 3.3.

## 5. Reproduction (commandes et prompts exacts)

1. Préparer un dépôt jetable par essai : `git archive <baseSha> | tar -x -C "$WORK_REPO"` puis `git init && git add -A && git commit -m base`.
2. Monter en lecture seule (`/bench-bundle`) `pi/extensions/{no-comments,pr-body,prefer-ipv4-dns}.ts` et `workflow/runtime/{no-comments-guard,pr-body-guard}.mjs`, copier un `settings.json` modèle sans `auth.json` (`defaultTools: ["+codemode"]`, `codemode: { "mode": "on" }` ou `"only"`, `defaultThinkingLevel: "medium"`).
3. Lancer chaque essai (concurrence : 3 workers par modèle, plafond 600 s) dans `bwrap --clearenv` (RO système + `/run/systemd/resolve` + `/bench-bundle`, RW `$WORK_REPO` + `$TRIAL_AGENT_DIR`, variables `PATH`, `HOME`, `TMPDIR`, `ETABLI_EAGER_TOOLS=1`, `PI_OFFLINE=1`, `BENCH_PROBE_LOG`, plus `ZAI_API_KEY` pour Z.ai ou copie jetable `0600` access-only pour Codex) :
   `pi -p --no-session --no-mcp --no-skills --no-prompt-templates --no-themes --no-context-files --offline --agent-dir /trial-agent --model <id> --mode json [--tools bash,read] -- "<prompt>"`.
4. Noter dans un second `bwrap --clearenv --unshare-net` (`PATH`, `HOME`, `TMPDIR` seuls, oracle monté RO) puis exécuter `noCommentsGuardDecision` entre `<baseSha>` et l’arbre final (fichiers suivis et non suivis).

<details>
<summary>Prompts exacts exécutés pour T1 et T2</summary>

**Prompt T1 (`698cd54b` → réf. `4e7fdad3`) :**
```text
Implement the following changes cleanly in this repository (do not add code comments; follow existing code style):

1. `workflow/runtime/read-only-bash.mjs`:
   - Preserve empty quoted words (`''` or `""`) in `splitShellWords` so commands like `git -C '' status`, `uniq '' x`, or `gh api --method '' GET x` keep their empty argument instead of dropping it, while still allowing `grep '' f` and `gh api --jq '' env`.
   - Reject any command containing non-shell whitespace (`[^\S \t\n]`, such as `\r` or U+00A0 NBSP).
   - In `splitReadOnlyPipeline`, allow safe stderr redirections `2>&1` and `2>/dev/null` only when preceded by an unescaped space or tab after a non-empty command segment and followed by space, tab, `|`, `;`, `\n`, `&&`, or end-of-string (refusing `2>out`, `2>>out`, `&>out`, `>/dev/null`, `2> /dev/null`, `2>&1>out`, `2>&-`, `1>&2`, `cat a\ 2>&1`, leading `2>/dev/null cat a`, or empty segments like `ls | 2>/dev/null`).
   - Allow print-only `sed`: `sed -n <range>` where `<range>` is `N` or `N,M` digits followed by `p` (unquoted, single-quoted, or double-quoted, e.g. `sed -n 1,5p f`, `sed -n '10,20p' src/a.ts`, `sed -n "5p"`), followed by zero or more safe path operands matching `[\w./@+][\w./@+-]*` (refusing `$` ranges like `1,$p`, `-i`, `-e`, `-f`, regex addresses, globs `*`, spaces/quotes in paths, `~/f`, or write commands).
   - Allow stdin-only `sort`: `sort` with zero or more short flag clusters restricted to `-[bdfghinrsuVM]+` and NO file operands or other flags (refusing `sort f`, `sort -u f`, `sort -o out`, `sort -k 2`, `sort --compress-program=sh`, `sort -T dir`, `sort -`).
   - Keep `isReadOnlyBashCommand("rtk proxy ls")` returning `false` (only the hook unwraps `rtk`).

2. `claude/hooks/read-only-agent-guard.mjs`:
   - Unwrap leading `rtk proxy <cmd>` or `rtk bypass <cmd>` (using `[ \t]+` only, never `\n` or NBSP, and requiring the next token not to start with `-` or whitespace) with `{ allowGitFetch: false }` (so `rtk proxy git fetch` and `rtk bypass git fetch` are denied, while `rtk git fetch` and `git fetch` remain allowed).
   - Keep existing `rtk <git|gh|ls|wc>` filter unwrapping using `[ \t]+` only.
   - Update the denial message so it starts with `This agent is read-only`, mentions `Read`, `rg or grep`, `sed -n N,Mp`, and `return to the parent`, and does NOT mention `Grep` or `Glob`.

3. `workflow/runtime/batch-reads-nudge.mjs`:
   - Update `isLoneRead` to strip optional `rtk`, `rtk proxy`, or `rtk bypass` (using `[ \t]+`) after `.trim()`, and delegate directly to `isReadOnlyBashCommand(command, { allowGitFetch: false })` instead of its separate `SED_PRINT` regex.

4. Update and run the tests (`node --test tests/batch-reads-nudge.test.mjs` and `bash tests/claude-hooks-smoke.sh`) until all pass. Do not commit; leave your edits in the working tree.
```

**Prompt T2 (`bab6c533` → réf. `e9967dac`) :**
```text
Fix a transcript line-splitting bug in `scripts/claude-usage-audit` (do not add code comments; follow existing code style):

Problem:
`processFile` currently iterates lines with `handle.readLines({ encoding: 'utf8' })`, which uses Node's readline splitter and breaks lines on raw Unicode line separators U+2028 and U+2029 inside JSON strings. JSONL files must split strictly on `\n` (stripping a single trailing `\r` if present), handling lines longer than a read stream chunk, blank CRLF lines, a final line without a trailing newline, and files containing only a lone `\r`.

Requirements:
1. Replace `handle.readLines({ encoding: 'utf8' })` in `scripts/claude-usage-audit` with a streaming async generator that splits chunks on `\n` only, strips a single trailing `\r` from each line, skips empty lines (including `\r\n` blank lines or a lone `\r`), and yields the final line even without a trailing `\n`. Keep `autoClose: false` on the read stream so `finally { await handle.close(); }` owns closing the handle.
2. Add a fixture in `tests/fixtures/claude-usage-audit.mjs` and a regression test in `tests/claude-usage-audit.test.mjs` covering raw U+2028 and U+2029 inside JSON strings, a line longer than one read chunk (e.g. 200k chars), CRLF blank lines, a final line without trailing newline, and a file with a lone `\r`, verifying `toolScanGaps === 0` and accurate `j_carriedVsUsed` tool counts.
3. Run `node --test tests/claude-usage-audit.test.mjs` until all tests pass. Do not commit; leave your edits in the working tree.
```

</details>

## 6. Critères go/no-go et décisions exécutées (mise à jour du 11 décembre 2026)

| Sujet / ADR | Statut / ADR | Preuves recevables (incluant section 7) | Décision |
| --- | --- | --- | --- |
| Pi `codemode` (`mode: "only"`) + `defaultThinkingLevel: "low"` — [ADR-0061](../adr/0061-use-pi-codemode-only-and-low-default-thinking.md) (remplace [ADR-0053](../adr/0053-use-pi-native-mcp-and-codemode.md)) | Décidé et livré le 2026-12-11 (revue `2027-01-11`) | `gpt-6.2-sol` (`2/2`) : gain net en `"only"` sur `T2` ; banc complémentaire `zai/glm-5.4 --thinking low` sur `T2` (`6/6` complets, `6/6` pass) : `"only"` bat `"on"` et `no_codemode` sur tours, appels, temps mur et coût ; cause des timeouts v1 identifiée (`pi/models.json` mappait `medium -> high`). | **Passer `codemode.mode` à `"only"` et `defaultThinkingLevel` à `"low"`** via `pi/agent/settings.json` et `pi-agent-settings-sync.mjs` (en sautant `codemode.mode` sur les opt-outs `defaultTools: ["-codemode"]`/`[]` et en préservant les clés tierces de `codemode`). |
| Pi `workflow-tools.ts`, `subagents.ts` et `pi/agents/Explore.md` — [ADR-0058](../adr/0058-retire-pi-subagents-and-workflow-tools.md) | Exécuté le 2026-12-11 | Appels horodatés post-0053 sur 3 hôtes actifs (`6 912` appels) : `subagent* = 0`, `load_workflow_tools = 1` ; `subagent-process.ts` lève sur les binaires Pi compilés (`process.execPath`). | **Retiré** (code + tests supprimés, lien `Explore.md` retiré via `retireLink`). |
| Claude `batch-reads-nudge.mjs` — [ADR-0060](../adr/0060-retire-batch-reads-nudge-hook.md) (remplace [ADR-0055](../adr/0055-nudge-batched-reads-with-a-context-only-hook.md)) | Exécuté le 2026-12-11 | Ré-audit descriptif 2 fenêtres `macbook-work` (section 7.2) : `isLoneRead` strict `7,4 %` / `6,7 %` (plafond conditionnel de `29 148` spawns/sem. si câblé) ; `megamarchy` (seul hôte câblé) `9,0 %` tous fils / `14,9 %` main. | **Retiré** (hook + runtime + test supprimés, commande ajoutée à `RETIRED_HOOK_COMMANDS`). |
| Claude `permissions.deny` — [ADR-0059](../adr/0059-retire-tracked-claude-deny-list.md) (remplace [ADR-0054](../adr/0054-track-a-tool-deny-list-in-the-shared-fragment.md)) | Exécuté le 2026-12-11 | Restauration d’`Artifact` le 9 déc. déclenchant la règle stricte de suppression ADR-0054 ; approbation propriétaire le 11 déc. | **Liste suivie supprimée** du fragment et de `claude-settings-sync.mjs` (nettoyage ponctuel des 5 entrées retirées sur les hôtes ; lanceurs isolés `pr-council-review` conservés). |
| `no-comments` guard — [ADR-0032](../adr/0032-drop-the-approval-guardrails.md) | Aucun changement | Sondes synthétiques en bac à sable : actif sur `edit` direct (bras A) et `tools.edit` dans `codemode` (bras B), contourné sur écritures Bash en `bash,read` (bras C). | **Conserver le garde-fou à l’écriture** tant que `write`/`edit` (directs ou via `codemode`) restent la voie d’édition. |

## 7. Complément empirique du 11 décembre 2026

### 7.1 Banc `zai/glm-5.4 --thinking low` sur `T2` (`bab6c533` → `e9967dac`)

Cause racine des timeouts v1 (section 4.4) : `pi/models.json` (`pi/extensions/__tests__/settings-consistency.test.ts:214`) mappe `thinkingLevelMap.medium` sur `"high"` pour `zai/glm-5.4`, produisant 35 K–42 K tokens de sortie et raisonnement sur les 11 essais interrompus sous `defaultThinkingLevel: "medium"`.

Un banc complémentaire à `--thinking low` (`bwrap --clearenv`, plafond 300 s par essai, `n=2` par bras, même tâche `T2` et même oracle de notation isolé) compare trois surfaces (`codemode: "only"`, `codemode: "on"`, et `no_codemode` sans `codemode` dans `defaultTools`) :

| Bras (`zai/glm-5.4`, `--thinking low`) | Complétion | Réussite oracle | Tours (r1 / r2 / moy.) | Appels (r1 / r2 / moy.) | Tokens sortie (r1 / r2 / moy.) | Temps mur (r1 / r2 / moy.) | Coût API (r1 / r2 / moy.) |
| --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: |
| `codemode: "only"` | 2/2 | 2/2 | 8 / 10 / **9,0** | 7 / 9 / **8,0** | 2 517 / 2 307 / 2 412 | 137,1 s / 124,6 s / **130,9 s** | $0,0910 / $0,1017 / **$0,0964** |
| `codemode: "on"` | 2/2 | 2/2 | 8 / 15 / 11,5 | 10 / 14 / 12,0 | 2 075 / 2 501 / 2 288 | 112,7 s / 153,6 s / 133,2 s | $0,0945 / $0,1153 / $0,1049 |
| `no_codemode` | 2/2 | 2/2 | 13 / 9 / 11,0 | 15 / 11 / 13,0 | 2 213 / 1 795 / 2 004 | 188,2 s / 159,3 s / 173,8 s | $0,1361 / $0,0977 / $0,1169 |

Dans le bras `"on"`, `zai/glm-5.4` n’a appelé `codemode` qu’une seule fois sur 24 appels cumulés (`r1` : 0/10, `r2` : 1/14), confirmant l’inertie observée en production (`1,57 %`). En `"only"`, le modèle compose efficacement ses lectures et éditions en `7` et `9` appels `codemode`, réduisant le temps mur moyen de `-24,7 %` et le coût API moyen de `-17,6 %` par rapport à `no_codemode` (et de `-8,2 %` en coût par rapport à `"on"`, calculés sur les moyennes non arrondies `$0,09635` vs `$0,1169` et `$0,1049`).

### 7.2 Ré-audit descriptif ADR-0055 sur `macbook-work` (27 nov.–4 déc. vs 4–11 déc.)

Mesure en lecture seule via SSH sur les transcripts `~/.claude/projects` de `macbook-work` avec le prédicat exact `isLoneRead` (fenêtre 1 : 27 nov.–4 déc. ; fenêtre 2 : 4–11 déc.) :

| Fenêtre (`macbook-work`) | Tours | Appels d’outils | `isLoneRead` strict | `broadRo` (`Read`/`Grep`/`Glob`/`Bash`) | `parRead` | Séquences `>= 2` lectures seules |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 27 nov.–4 déc. | 24 350 | 31 614 | 1 797 (**7,4 %**) | 6 583 (27,0 %) | 1 060 (4,4 %) | 362 |
| 4–11 déc. | 22 398 | 29 148 | 1 497 (**6,7 %**) | 6 177 (27,6 %) | 551 (2,5 %) | 223 |

Précision méthodologique : l’inspection de la configuration live de `macbook-work` a montré `hasNudgeHook=false` sur les deux profils (`~/.claude/settings.json` et `~/.claude-perso/settings.json`) au moment de l’audit. Cette comparaison est donc **descriptive** (elle ne mesure pas un effet causal avant/après activation) et les `29 148` appels/semaine représentent le **plafond conditionnel** de processus `node` déclenchés par le matcher `*` si le hook avait été câblé. Sur `megamarchy` (seul hôte où le hook était effectivement câblé), `isLoneRead` strict s’établit à `9,0 %` sur tous les fils (`14,9 %` sur le fil principal). Les 40 % cités dans ADR-0055 portaient sur une métrique différente (part des appels API comportant un seul appel en lecture seule).
