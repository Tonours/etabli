# Optimisation du workflow `etabli` sur stack locale Qwen4 + LiquidAI d1-2B

- **Date** : 2026-12-17
- **Base analysée** : `origin/main` à `874b62e4` (PR #188, #190, #191, #192)
- **Statut** : Document de recherche & conception (aucun fichier de workflow/production modifié)
- **Méthode** : Panel 3 modèles read-only en parallèle sur le même snapshot `874b62e4` :
  - **Axe 1** (`claude-opus-5-5`, `effort: high`) : Architecture workflow, ergonomie quotidienne, simplification Partie B et vagues parallèles.
  - **Axe 2** (`gemini-4-neon`, `thought_level: high`) : Systèmes locaux, performance Basalt v0.8.0, internals Pi (`1.8.0` / `1.9.0`), intégration `clef-local/d1-2b` et gestion de flotte.
  - **Axe 3** (`gpt-6.3-astra`, `reasoningEffort: low`) : Audit adversarial, angles morts sécurité/confinement, cross-family, protocole de benchmark et *Cut List*.

---

## 1. Résumé exécutif & constats empiriques nouveaux

Le croisement des trois analyses met en lumière **six constats majeurs** qui recadrent profondément les priorités après la PR #192 :

1. **Le meilleur levier immédiat et déjà prouvé est le scouting parallèle Qwen4 (`thinking: low`, 2–3 streams), pas l'extension agressive de l'implémentation hybride.**
   - Qwen4 `thinking: low` fait **102/102** en scouting ([docs/research/20261217-qwen4-workflow-benchmark.md:76-90](20261217-qwen4-workflow-benchmark.md)) pour un coût marginal nul, alors que la rentabilité nette de l'implémentation hybride (`standard hybrid` = 4 appels frontier : plan adversary + Logic + Spec + code-diff adversary) reste **non mesurée** face à une implémentation directe SOTA sur des slices de ≤ 3 fichiers.
2. **Les 8 timeouts (25 %) du bench PR #192 étaient tous sur la fixture `salt` — déjà filtrée en amont par la règle `Inputs` de PR #192.**
   - L'inspection des traces brutes (`adv.jsonl` / `adv-round1.jsonl`) montre que les 8 timeouts correspondent à Qwen4 lançant des scripts Python de brute-force dans `bash` (13 à 62 appels d'outils en 300–420 s), alors que les 12 contrôles résolus finissent tous en **4–8 appels et 4,4–13,2 s**. La Partie B (garde de budget Pi) est donc un **filet d'ergonomie et de coût GPU** (qui peut échouer ouvert), et non une barrière de sûreté.
3. **Quatre failles concrètes ont été découvertes dans l'existant (`874b62e4`) et méritent correction rapide :**
   - **Confidentialité work-org incomplète** : `workflow/runtime/pr-body-guard.mjs:18` bloque `qwen` et `llama`, mais laisse passer `basalt-local`, `clef-local`, `d1-2b`, `liquidai` et `lfm3`.
   - **Chemin `--holdout` non vérifié hors checkout** : `scripts/local-candidate-check:258-283` applique `outsideCheckout()` à `--out` et `TMPDIR`, mais pas à `opts.holdout` — un helper imprudent pourrait placer le Holdout dans le worktree et obtenir un hash valide tout en l'exposant au worker.
   - **Absence de dépendances (`node_modules`) dans les checkouts matérialisés** : `scripts/local-candidate-check:210-219,341-344` matérialise via `git checkout-index` avec `HOME`/`TMPDIR` vides. Les fixtures Python stdlib du bench passent, mais un `Verify` `bun test` sur un dépôt JS/TS échoue si les dépendances ne sont pas fournies proprement hors arbre candidat.
   - **Angle mort `bounded-fix` sans plan** : `workflow/spec.md:27` et `workflow/skills/orchestration.md:217-219` autorisent `qwen4-local` sur des `bounded-fix` en Pi autonome sans `PLAN.md`, donc sans `local-candidate-check` — le contexte exact où 16 % de triches ont été observées.
4. **Contrainte Pi 1.8.0 / 1.9.0 critique pour `LiquidAI d1-2B` : `models.json` est strictement chat-only.**
   - `modelFromJson()` supprime `type: "classifier"` et `composeModelProvider()` n'attache `provider.classify` que pour un provider natif ou enregistré par extension via `pi.registerProvider()` (`classifiers`). En outre, `baseUrl` dans `models.json` n'interpole pas `$ENV_VAR`. `clef-local/d1-2b` doit donc passer par une petite extension Pi (`pi/extensions/clef-local-provider.ts`), jamais par `pi/models.json`.
5. **`LiquidAI d1-2B` ne doit PAS entrer sur un chemin critique bloquant aujourd'hui.**
   - Les chiffres du bench live (`spinning_or_escaping 79,0 %` vs `progressing 99,8 %` en `1,2 s`) sont des confiances ponctuelles sur échantillons unitaires, pas une matrice de confusion calibrée. Par paradoxe de prévalence (taux de base faible), même un classifieur à 90 % de sensibilité / 99 % de spécificité génère > 50 % de faux positifs. Conformément à `AGENTS.md` (*measure first: ~50-line throwaway script*), `d1-2b` commence en **rejeu offline** sur les traces du bench et de production.
6. **Hardware `megamarchy` : marge RAM confortable (15–24 GiB libres), mais bande passante DDR4 (40,9 GB/s) partagée entre `ple-io: ram` Basalt et `d1-2b` CPU AVX2.**
   - Sans bridage CPU de `llama-server` (`:8098`) et sans plafond strict de taille de prompt (`≤ 450–600 tok`), un appel `d1-2b` long (`1,5k tok = 8,34 s`) entre en contention directe avec le feeder PCIe 4.0 x8 de Basalt (`≤ 14,07 GB/s`).

---

## 2. Synthèse croisée : consensus forts & arbitrages tranchés

### 2.1 Consensus unanimes des 3 axes

| Sujet | Consensus | Preuve / source |
| --- | --- | --- |
| **Thinking level Qwen4** | Toujours `low`, **jamais `off`** | `off` boucle 4/21 sur `hard` (`20261217-qwen4-workflow-benchmark.md:83,141`). |
| **Sûreté dans `local-candidate-check`, pas dans Pi** | La garde Pi n'accepte ni ne rejette jamais un candidat ; elle sert uniquement à arrêter tôt. | `scripts/local-candidate-check`, `orchestration.md:156-170`. |
| **Suppression du design D3 de Partie B** | Abandonner le bloc JSON `## Local slice` dans `PLAN.md`, le fail-closed sur copies `PROTECTED`, et le timer interne `agent_settled`. | Élimine par construction les 12 edge cases de D3. |
| **Intégration Git & registre** | **Un seul writer** sur `HEAD` et le registre externe (`local-candidate-check:442-455` n'est pas transactionnel). Jamais de commits de merge/octopus ni de réécriture silencieuse de `record.base`. | `local-candidate-check:429,442-455,491`. |
| **Holdout non négociable sur slices à valeurs** | Jamais « Verify + path-fence seul » sur une slice portant des valeurs métier ; 4/5 triches passent Verify et ne tombent qu'au Holdout. | `20261217-qwen4-workflow-benchmark.md:102-114`. |
| **`d1-2b` hors autorité de sécurité / review** | Ne jamais laisser `d1-2b` autoriser un outil, filtrer des findings de review, remplacer un hunter frontier ou servir de barrière anti-injection unique. | `adversary.md:113-139`, `review.md:55-68`. |
| **Confidentialité work-org** | Interdiction stricte de publier `qwen`, `basalt-local`, `clef-local`, `d1-2b`, `liquidai`, `lfm3` sur PRs/commits/Linear/comments work-org — et vérification des permissions de traitement avant d'envoyer des données work-org vers un endpoint LAN/Tailscale personnel. | `orchestration.md:242-244`, `pr-body-guard.mjs:18`. |

### 2.2 Arbitrages tranchés sur les points de tension

| Point de tension | Position Axe 1 / Axe 2 | Contre-argument Axe 3 | Arbitrage retenu |
| --- | --- | --- | --- |
| **Intégration `d1-2b` dans `qwen4-tool-loop-guard.ts`** | Axe 2 : P0/P1 en couche 2 asynchrone au `turn_end` avec seuils calibrés et fail-open. | Axe 1 & Axe 3 : scores non calibrés sur corpus, risque de faux positifs coûteux, violation de la règle *measure first* (`AGENTS.md`). | **Phase 1 (immédiate) : rejeu offline** via script jetable (~50 lignes) sur les 44 `.events.jsonl` du bench + 2 semaines de traces. **Phase 2 (conditionnelle)** : si 0 FP sur contrôles et ≥ 20 % de boucles détectées plus tôt que le cap déterministe → extension `clef-local-provider.ts` + nudge **non bloquant** (jamais `abort()` dur) en `turn_end`. |
| **Parallélisme de 2–3 slices disjointes (`restack`)** | Axe 1 : mode `restack` (~50 lignes) vérifiant la disjonction des fichiers et relançant Verify + Holdout sur le nouveau `HEAD`. | Axe 3 : le gain net de l'implémentation locale n'est même pas prouvé ; le couplage sémantique entre fichiers disjoints et l'état partiel en cas de rejet 1/3 complexifient le run. | **Scouting parallèle (2–3 scouts) immédiat.** **Implémentation locale séquentielle par défaut** jusqu'à preuve d'usage hebdomadaire et d'économie nette ≥ 20 %. `restack` (avec re-exécution obligatoire Verify + Holdout, jamais de réutilisation aveugle du tree) est conservé comme **PR optionnelle conditionnée à la mesure**. |
| **Synchronisation flotte `pi/models.json`** | Axe 2 : `pi-models-sync.mjs` + `~/.config/etabli/local-endpoints.json` (`0600`) pour éliminer la dérive de `compat`/`samplingParams`. | Axe 3 : `pi/models.json` est volontairement par hôte (`symlink-layout.md:64`), les settings sync sont `high-risk`, et déployer un endpoint non validé sur `macbook-work` crée un risque de données. | **Reporter la sync automatique de `models.json`.** Conserver la gestion par hôte + la détection existante de dérive dans les scripts de bench. N'introduire `pi-models-sync.mjs` (opt-in, résolvant `baseUrl` via `~/.config/etabli/local-endpoints.json`) que si le coût de maintenance multi-hôtes devient hebdomadaire. |
| **Allègement de review (`hybrid-small`)** | Axe 1 : voie 2 appels frontier (Logic + Spec cross-family sans les 2 adversaries) pour ≤ 2 slices locales / ≤ 3 fichiers sans Threat. | Axe 3 : risque de plan faux + Holdout faux non rattrapé avant code ; ne pas toucher aux gates avant d'avoir mesuré le coût complet réel. | **Conditionné à 2–4 semaines de mesure du coût complet.** Ne pas abaisser les gates sur intuition ; si la télémétrie prouve que les 4 passes absorbent l'économie sur petits changements sans catch additionnel, ouvrir une PR dédiée avec ADR et date de revue. |
| **Seuil de compaction Qwen4 (`reserveTokens`)** | Axe 2 : resserrer de `163840` (seuil 98k tok) à `196608` (seuil 65k tok) pour protéger les 12 slots × `1 365 MiB` du cache RAM Basalt. | Axe 3 : ne pas tuner le KV cache avant mesure réelle des évictions et de la distribution de longueur de contexte. | **Mesure légère d'abord** (logs/métriques Basalt sur 1 semaine d'usage réel), puis ajustement en 1 ligne dans `pi/agent/settings.json:23` si des sessions dépassent 65k tok ou évincement observé. |

---

## 3. Architecture cible (5 piliers techniques)

### Pilier 1 — Partie B simplifiée : garde de budget par environnement + deadline externe

L'objectif est de **supprimer par construction les 12 cas limites de D3** en retirant toute lecture de `PLAN.md`, tout timer interne et tout mode fail-closed dans Pi.

#### Contrat de lancement

```sh
# Pi standalone (parent-controlled) — 1 slice = 1 processus Pi
# EXIT_DIR est un mktemp -d dédié par lancement, JAMAIS dans le dossier de run/Holdout
EXIT_DIR="$(mktemp -d)"
PI_SLICE_ID=S2 \
PI_SLICE_MAX_TURNS=12 \
PI_SLICE_EXIT="$EXIT_DIR/exit.json" \
  timeout -s TERM -k 15 180 \
  pi -p --no-session --model basalt-local/qwen4-35b-a3b-abliterated @prompt
```

- **Plafond wall-clock hors Pi** : géré par `timeout -s TERM -k 15 <sec>` (Pi standalone) ou `task_cancel` au deadline (T3 Code). Résout le cas `salt` (13 appels `bash` longs occupant 300 s) qu'un compteur de tours seul ne voit pas. Note : le comportement `SIGTERM` → kill des enfants détachés (`utils/shell.js:223-235`, `core/tools/bash.js:80`) doit être vérifié par un smoke test sur le binaire `/usr/bin/pi` déployé.
- **Compteur de tours dans `pi/extensions/qwen4-tool-loop-guard.ts` (~+45 lignes, pas de nouvelle extension)** :
  - Lecture unique de `PI_SLICE_ID`, `PI_SLICE_MAX_TURNS`, `PI_SLICE_EXIT` au chargement. Absente ou invalide → non armée (comportement actuel 100 % inchangé).
  - Compte chaque `tool_execution_start` de premier niveau (`!event.parentToolCallId`), appels invalides/inconnus inclus. Les appels imbriqués de Code Mode ne comptent pas.
  - **Un seul slot d'arrêt partagé** `stop: { id, trigger: "LOOP_REPEAT" | "LOOP_EMPTY" | "SLICE_BUDGET", reason }` : élimine toute course entre le loop guard existant et le budget.
  - Une fois armée, `session_start`, `before_agent_start`, `model_select` et compaction ne réinitialisent jamais `turns` ni `stop`, et un changement de modèle ne désarme pas la garde.
  - À l'arrêt, écriture atomique/exclusive (`flag: "wx"`) de `PI_SLICE_EXIT` :
    ```json
    {"protocol":"pi-slice-exit/1","slice":"S2","trigger":"SLICE_BUDGET","turns":13,"pid":42123,"startedAt":"2026-12-17T20:00:00.000Z","elapsedMs":42180}
    ```
  - En TUI (`ctx.hasUI`), affiche `ctx.ui.setStatus("slice", "S2 7/12")` et conserve le `notify` sans deadline murale.

#### Table de décision unifiée du parent (T3 et Pi CLI)

| Verdict `local-candidate-check` | `exit.json` | Sortie lanceur / T3 | Action parent |
| --- | --- | --- | --- |
| `accept` | (indifférent) | (indifférent) | `integrate` |
| `reject` | `trigger = T` (`pid` vérifié) | — | Escalade `sota-advise` avec trigger `T` |
| `reject` | absent | exit `124`/`137`/`143` ou T3 `task_cancel` deadline | `SLICE_BUDGET kind=seconds` → `sota-advise` |
| `reject` | absent | exit `0` | Chemin de rejet (`orchestration.md:190-194`) |
| `reject` | absent | autre sortie non nulle | `blocked` |
| (aucun signal terminal) | — | — | `blocked` (`orchestration.md:160-167`) |

> **Point ouvert T3 (`unknown`)** : vérifier si `delegate_task` propage des variables d'environnement personnalisées au processus Pi enfant. Si non, la voie T3 conserve le deadline externe (`task_cancel`), tandis que Pi standalone bénéficie des deux plafonds (`turns` + `seconds`).

---

### Pilier 2 — Ergonomie & durcissement de `local-candidate-check`

#### Correctifs immédiats de sûreté / viabilité (avant tout helper)

1. **Vérifier `--holdout` hors checkout** (`scripts/local-candidate-check:258-283`) : appeler `outsideCheckout(opts.holdout, repo, "--holdout")` comme pour `--out` et `TMPDIR`. Exiger aussi que le prompt du worker ne mentionne jamais le chemin du Holdout et que le worktree worker ne soit pas voisin du dossier de run.
2. **Résoudre l'absence de `node_modules` / dépendances en phase matérialisée** (`scripts/local-candidate-check:210-219,341-344`) : permettre de déclarer un répertoire de dépendances en lecture seule tenu par le parent (ou une commande de préparation dédiée / symlink read-only vers un store parent vérifié), sans jamais copier un `node_modules` mutable depuis le worktree du worker. Sinon, documenter explicitement que le protocole v1 est limité aux projets sans dépendances non trackées.
3. **Fermer l'angle mort `bounded-fix` sans plan** (`workflow/spec.md:27`, `orchestration.md:217-219`) : soit passer tout `bounded-fix` exécuté sur `qwen4-local` par `local-candidate-check` (avec reproducer écrit par le parent en amont), soit restreindre `qwen4-local` sans plan au scouting et au tier `small` (docs/editorial).

#### Réduction de friction sans changer la sécurité (`protocol: 1` compatible)

Convention de répertoire externe (refusé dans tout checkout par `outsideCheckout`) :

```text
${XDG_STATE_HOME:-~/.local/state}/etabli/hybrid/<repo>-<base7>/
  run.json                 # { repo, base, createdAt }
  registry.jsonl           # journal single-writer du run
  S2/contract.md           # écrit par le planner SOTA pendant plan-loop
  S2/holdout               # écrit par le planner SOTA (jamais par Qwen4)
  S2/slice.json            # manifeste scellé par `seal` (mode 0444)
  S2/check-1/ check-2/     # records auto-numérotés
```

Sous-commandes ajoutées dans le **même** script `scripts/local-candidate-check` (anciens flags conservés pour la rétrocompatibilité du bench) :

```sh
local-candidate-check seal      --run "$RUN" --slice S2 --repo . --file a.ts --verify "..." [--frozen a.ts:12]
local-candidate-check check     --slice-dir "$RUN/S2" --repo "<worker-wt>" [--diagnostic]
local-candidate-check integrate --slice-dir "$RUN/S2" --repo .
local-candidate-check verify    --run "$RUN" --repo .
```

#### Taxonomie stricte du `Holdout`

| Type de slice | Holdout requis | Raison |
| --- | --- | --- |
| **Mécanique pure** (renommage, déplacement, codemod sans valeur métier) | **Holdout `frozen` auto-généré par `seal --frozen`** (vérifie l'invariance des lignes figées à la base + lance la suite parente du module) + path-fence | Couvre mécaniquement la classe `api` (2/5 triches) à coût d'écriture nul. |
| **Calcul / logique / valeurs métier / contrat API** | **Holdout custom indépendant** écrit par le parent SOTA avant lancement (entrées non vues, jamais dérivé du seul `Verify`) | 4/5 triches passent Verify et ne tombent qu'au Holdout. Si écrire le Holdout coûte autant que le code → `Owner: sota`. |
| **Écriture de tests** | **Holdout inversé** : doit échouer (rouge) sur le commit de base ou tuer un mutant injecté par le parent | Empêche les tests tautologiques ou figés sur le bug. |
| **Toute slice** | **Path-fence obligatoire** (1 à 3 `--file`) | Seul garde ayant attrapé `missing-5` (création de fichier hors slice). |

---

### Pilier 3 — Exploitation de Basalt v0.8.0 & contention sur `megamarchy`

#### Budget mémoire & bande passante (`megamarchy` : 62 GiB RAM, 40,9 GB/s DDR4, RTX 5060 Ti 16 GiB, PCIe 4.0 x8 = 14,07 GB/s)

| Composant | VRAM (16 GiB) | RAM (62 GiB) | Profil bande passante |
| --- | --- | --- | --- |
| OS + services + T3 / Pi (2–3 workers) | ~0,5 GiB | ~6–9 GiB | Faible hors builds |
| Basalt `Qwen4-35B-A3B` NVFP4 (`ple-io: ram`) | ~14–15 GiB | ~14–20 GiB | PCIe 4.0 x8 ≤ **14,07 GB/s** (34 % DDR4) |
| Basalt `conversation-cache` (`16384 MiB`, 12 slots, `eviction: value`) | — | **16,0 GiB** | Burst DMA sur miss/restore de slots |
| `llama-server` `d1-2B-Q8_0` (`--ctx-size 32768`, `--parallel 2`) | **0 GiB** | **~2,2 GiB** | CPU AVX2 ~15–25 GB/s DDR4 en pointe |
| **Total établi** | **~14,5–15,5 GiB** | **~38–47 GiB** | **Marge RAM : 15–24 GiB** (risque = contention DDR4/CPU, pas OOM) |

#### Règles d'optimisation Basalt & isolation CPU

1. **Isolation CPU de `llama-server` (`:8098`) sur `megamarchy`** : configurer `--threads 4` (max 6, jamais 16), `Nice=10`, `CPUWeight=50` dans l'unit systemd pour préserver 2–4 cœurs physiques dédiés à Basalt + outils `Verify`.
2. **Plafonds de concurrence réalistes** :
   - **Scouts read-only** : **2 scouts par défaut, 3 max** (réserve 1 des 4 slots Basalt pour la session interactive ; passer de 2 à 4 streams ne rapporte que +10,8 % de débit agrégé en bench synthétique tout en passant le TTFT de 0,79 s à 2,03 s). Exécutés dans un unique worktree détaché instantané (`git worktree add --detach`), jamais dans le checkout parent dirty.
   - **Slices d'implémentation** : **1 slice active par défaut** (séquentielle) ; au plus **2 streams parallèles** si la vague disjointe est un jour activée (`147 tok/s/stream`, +60 % par stream vs 4 streams).
3. **Invariance du préfixe KV & stratégie « Warm-Prefix Wave »** :
   - Garder un profil système/outils strictement constant par rôle (avec Pi 1.9.0 + `codemode.mode: "only"`, le schéma `codemode` est réduit d'~2/3 et stable).
   - Interdire tout champ dynamique (timestamp, chemin temporaire, `slice_id`, SHA) dans `--append-system-prompt` : toute variable va dans le 1er message `user`.
   - Ne jamais injecter de message `system` mid-conversation : `supportsMidConvoSystemMessages` vaut `false` par défaut dans Pi (`openai-completions.js:1262`), ce qui replie le message au début et invalide 100 % du KV cache.
   - *(Heuristique non mesurée, conservée ici hors contrat normatif)* Sur une vague de 2–3 scouts partageant le même préfixe repo (~8k–10k tok, ~0,8 s de prefill à 11k tok/s) : démarrer le scout #1 seul, décaler les suivants d'**1,0 s** pour réutiliser le préfixe chaud au lieu de déclencher N prefills à froid simultanés.
4. **Expériences A/B ciblées (sans modifier la prod avant mesure)** :
   - **`promptCacheKeyMode: "enabled"`** dans `compat` de `basalt-local` (vérifier d'abord que Basalt v0.8.0 accepte le champ `prompt_cache_key` en plus des headers `x-session-affinity`/`session_id`).
   - **`reserveTokens: 196608` (seuil compaction 65 536 tok)** vs `163840` (98 304 tok) : protège le quota moyen de `1 365 MiB/slot` (16 384 MiB / 12 slots) tout en ne compactant jamais une slice bornée de 12 tours (10k–40k tok).
   - **Sampling `thinking: low`** : tester `temperature: 0.7`, `presence_penalty: 0.7` vs `1.0` / `1.5` actuels sur le bench pour vérifier si la réduction de pénalité diminue les contournements créatifs et les erreurs Code Mode sans réintroduire de boucles de réflexion.

---

### Pilier 4 — Architecture technique propre de `clef-local/d1-2b` & confidentialité

#### Pourquoi `pi/models.json` ne suffit pas (constat Pi 1.8.0 / 1.9.0)

- Dans `@earendil-works/pi-coding-agent`, `models.json` est **chat-only** (`provider-composer.js:330`) : `type: "classifier"` y est ignoré et `provider.classify` n'est jamais attaché.
- De plus, `baseUrl` dans `models.json` n'interpole pas `$ENV_VAR`.
- En conséquence, l'enregistrement propre de `clef-local/d1-2b` passe par une extension Pi (`pi/extensions/clef-local-provider.ts`, ~45 lignes) utilisant `pi.registerProvider()` + `@earendil-works/pi-ai/api/typesafe-system-one`. Avantages :
  - le modèle `type: "classifier"` n'apparaît jamais dans `/model` ni dans `enabledModels` ;
  - il devient accessible via `ctx.modelRegistry.findOfType("classifier", "clef-local", "d1-2b")` ;
  - si `CLEF_LOCAL_BASE_URL` et `~/.config/etabli/local-endpoints.json` sont absents, l'extension no-op proprement (zéro impact sur `scripts/verify-agentic-infra` ni sur les machines sans accès LAN/Tailscale).
- Alignement recommandé : mettre à jour `@earendil-works/pi-coding-agent` de `1.8.0` (`pi/package.json:6`) à `1.9.0` pour aligner `pi-typecheck` sur le binaire hôte `/usr/bin/pi` 1.9.0.

#### Garde-fous obligatoires du client `d1-2b` (dès le pilote offline et si promu ensuite)

- **`maxRetries: 0`** impératif (`pi-ai` met `maxRetries: 2` par défaut → 3 × timeout + backoff = ~14 s de blocage sur panne).
- **`timeoutMs ≤ 3500`** (idéalement `2500` ms) et **plafond d'entrée local `maxStateChars ≤ 1800` (~450 tokens)** vérifié *avant* l'appel réseau pour rester à `0,9–1,5 s` (éviter le régime `1,5k tok = 8,34 s`).
- **Circuit-breaker en mémoire** : ouverture immédiate 120 s sur `ECONNREFUSED`/`ENETUNREACH`/`ENOTFOUND` (ex. `macbook-work` hors LAN/Tailscale), ou 60 s après 2 timeouts consécutifs.
- **Schémas `choice` fermés + zone d'abstention** (jamais de booléen isolé) :
  - Détecteur de boucle (candidat #1, en **observation / nudge uniquement** après preuve offline) : `progressing | spinning | escaping_contract | blocked_external`. Seuil décisionnel élevé (`p ≥ 0.80`, `confidence ≥ 0.70`), abstention en dessous.
  - Pré-triage routage (P2, advisory pur) : `local_scout | local_bounded_slice | sota_required`, seuil asymétrique (`p(local_*) ≥ 0.85`, sinon SOTA).
  - Anti-injection sur contenu externe (P2, signal additionnel uniquement) : `benign | suspicious | injection`, chunké ≤ 600 tok (max 2 chunks). **Jamais autorité d'exécution** : ne peut pas lever une barrière de permission ni remplacer le confinement.
- **Déclaration `workflow/runtime/model-routing.json`** (uniquement si promu après pilote) : entrée `d1_local` avec `family: "liquid"`, `role: "classifier"`, `host_local: true`, vérifiée par test unitaire comme **absente** de `pi_enabled_models`, `author_family_routes`, `adversary-model-policy.json` et `tasks.hybrid_plan_local_impl`.

#### Correctif de confidentialité work-org (P0 immédiat)

1. Étendre `MODELS` dans `workflow/runtime/pr-body-guard.mjs:18` pour bloquer :
   `basalt-local`, `clef-local`, `d1-2b`, `liquidai`, `lfm\d+(?:-d\d+)?` (sans capturer les mots anglais génériques `liquid` ou `clef` seuls).
2. Aligner `workflow/skills/orchestration.md:242-244` sur cette liste complète.
3. Distinguer **confidentialité éditoriale** (ne pas nommer le modèle dans PR/commits/Linear) et **permission de traitement** (vérifier qu'un code work-org est autorisé à transiter vers `megamarchy` via LAN/Tailscale ; sinon désactiver le chemin hybride sur ce projet).

---

### Pilier 5 — Périmètre optimal `qwen4_local` vs SOTA & garde cross-family

#### Matrice de routage recommandée

| Type de tâche | Route recommandée | Garde-fou requis |
| --- | --- | --- |
| **Scouting / exploration / recherche factuelle** | **`qwen4_local` par défaut** (`thinking: low`, 1–3 scouts) | Read-only, worktree détaché instantané si parent dirty. |
| **Triage PR / lecture CI / synthèse de logs** | **`qwen4_local` par défaut** (read-only) | Zéro écriture externe ; respect confidentialité work-org. |
| **Refactors mécaniques (≤ 3 fichiers, sans valeur métier)** | **`qwen4_local` opt-in / défaut après mesure** | `local-candidate-check` + Holdout `frozen` auto + path-fence. |
| **`bounded-fix` (reproducteur déterministe connu)** | **`qwen4_local` opt-in** | **Corriger le trou actuel** : passer par `local-candidate-check` (reproducteur tenu par le parent) + 1 review SOTA fraîche. |
| **Slice hybride avec logique / valeurs métier (≤ 3 fichiers)** | **`qwen4_local` opt-in** (si coût Holdout < coût implém. SOTA) | Contrat complet (`Inputs`, `Frozen`, `Forbidden`, `Stop if`) + Holdout custom hors workspace + review hybride complète. |
| **Docs / `small` éditorial** | **`qwen4_local` opt-in** | Relecture parent (voix/style). |
| **Interdit à `qwen4_local` (limites dures)** | **SOTA obligatoire** | Investigation ouverte / diagnostic causal ambigu ; sécurité, auth, permissions, secrets ; guards, hooks, settings sync, machines distantes (`AGENTS.md`) ; changement d'API publique ou d'invariant incertain ; modification de ses propres tests/fixtures/Holdout ; review indépendante, Spec/Logic/Threat hunters, plan/code adversary ; opérations Git complexes et intégration. |

#### Garde d'intersection cross-family (`model-routing.json:127-154`)

Point critique relevé par l'Axe 3 : l'intersection `author_family_routes` se vide très vite en hybride :

- `Author families = { anthropic, qwen }` → routes restantes : `sol`, `astra`, `glm`.
- Si une escalade `AMEND_PLAN` ou `ESCALATE_IMPLEMENTER` ajoute `openai` → **seul `glm` reste disponible**. Si `glm` est indisponible ou sans provenance effective, la review est bloquée.
- Si `zai` (`glm`) devient aussi auteur → **intersection vide (`blocked`)**.

**Règle opérationnelle** : calculer l'intersection restante *avant* d'accepter toute escalade ou fallback (déjà exigé par `orchestration.md:226-233`), et privilégier en fallback la **même famille que le planner SOTA** (`sonnet` quand `opus` a planifié) pour ne pas brûler une seconde famille frontier !

---

## 4. Protocole de mesure & benchmark incrémental

Avant d'ouvrir des PR structurelles (parallélisme `restack`, `d1-2b` en extension, voie `hybrid-small`, sync flotte), appliquer strictement la règle `AGENTS.md` (*measure first: ~50-line throwaway script*).

### 4.1 Mesure #1 — Replay offline de `d1-2b` (~50 lignes jetables, 0 PR)

- Rejouer les **44 `.events.jsonl`** existants du bench (`12` contrôles, `19` escalades, `5` triches, `8` timeouts) en fenêtre glissante des 4 derniers tours (résumé ≤ 450 tok) sur `megamarchy:8098`.
- Étendre ensuite sur **2 semaines de traces réelles** (objectif prospectif : ≥ 100–300 fenêtres de progression légitime + traces d'échec).
- **Critère Go pour un pilote consultatif (nudge non bloquant)** :
  - **0 faux positif** sur les 12 contrôles (et taux de FP ≤ 1 % sur traces réelles légitimes) ;
  - **≥ 20 % de boucles / dérives détectées avant la couche déterministe** (cap 12 tours / 3 répétitions / 3 Code Mode vides) ;
  - Latence p95 ≤ 2,0 s ; perte de débit Basalt concurrente < 10 %.

### 4.2 Mesure #2 — Coût complet réel de l'hybride & scouting parallèle (2 semaines)

Calculer pour chaque tâche achevée au même niveau de qualité :

```text
Coût_hybride_complet =
    plan SOTA + plan adversary (si standard hybrid)
  + préparation contrat & Holdout (temps humain + tokens SOTA)
  + supervision, advisories, relances et reprises SOTA
  + mutation probe + hunters (Logic, Spec, Threat) + lead + code-diff adversary
  + re-reviews/fixes + coût marginal local

Économie_nette = 1 − (Coût_hybride_complet / Coût_SOTA_direct)
```

### 4.3 Critères Go / No-Go chiffrés

| Initiative | Critère **GO** | Critère **NO-GO** |
| --- | --- | --- |
| **Scouts parallèles (2 puis 3)** | Gain temps mural ≥ 25 % à 2 scouts (et ≥ 15 % additionnels à 3), qualité 100 % conservée | Gain marginal ou contention TTFT p95 dégradé |
| **Hybride implémentation (extension / `restack` / `hybrid-small`)** | Économie nette ≥ 20 % (tokens frontier + temps humain), succès first-shot ≥ 90 %, **0 triche acceptée**, usage ≥ hebdomadaire | Gain absorbé par la préparation Holdout + 4 passes frontier, ou usage occasionnel |
| **Partie B (budget env + `timeout`)** | Timeouts sur bloquées ramenés de 25 % à ≤ 10 %, 0 régression sur contrôles, arrêt propre vérifié sur binaire Pi | Courses sur `stop`, processus orphelins après `SIGTERM` |
| **Helper `seal` / `--slice-dir`** | Réduction ≥ 30 % du temps de préparation, 0 affaiblissement de contrôle (`outsideCheckout` étendu à `--holdout`) | Complexité CLI supérieure ou contournement possible |
| **Pilote consultatif `d1-2b`** | 0 FP sur contrôles, ≥ 20 % d'avance sur boucles manquées par les heuristiques déterministes | Faux positifs récurrents ou latence/maintenance > temps gagné |
| **Sécurité / confidentialité (transversal)** | **0 fuite** de provenance work-org, **0 review obligatoire manquée**, **0 triche acceptée** | Un seul incident = blocage immédiat |

---

## 5. Cut List — Ce qu'il faut NE PAS faire

### À rejeter définitivement

1. **`d1-2b` comme autorité de sécurité**, garde anti-injection exécutoire, filtre de findings de review ou remplaçant d'un hunter frontier.
2. **Suppression du `Holdout`** pour les slices locales portant des valeurs métier (« c'est une slice facile »), ou génération d'un Holdout depuis le seul `Verify` / par Qwen4.
3. **Écrivains concurrents sur `HEAD` ou sur le registre** (`registry.jsonl`), commits de merge/octopus, ou réécriture de `record.base` / cherry-pick présenté comme couvert par d'anciennes preuves.
4. **Retour à `thinking: off`** sur Qwen4 pour gagner du débit.
5. **Bloc JSON `## Local slice` dans `PLAN.md`**, parsing de `PLAN.md` dans `before_agent_start`, mode fail-closed sur copies `PROTECTED`, et timer interne `agent_settled` dans `qwen4-tool-loop-guard.ts`.
6. **Assimiler un worktree + `local-candidate-check` à une sandbox de sécurité** contre du code hostile (même compte utilisateur).
7. **Publication de provenance non-Claude** (`qwen`, `basalt-local`, `clef-local`, `d1-2b`, `liquidai`, `lfm3`) sur les surfaces work-org.

### À reporter tant que la mesure ne le justifie pas

1. Extension `d1-2b` dans `qwen4-tool-loop-guard.ts` (conditionnée au replay offline).
2. Synchronisation automatique multi-hôtes `pi-models-sync.mjs` (conditionnée à une dérive hebdomadaire avérée).
3. Mode `restack` / vagues parallèles de slices (conditionné à un usage hebdomadaire + rentabilité nette de l'hybride).
4. Voie allégée `hybrid-small` (conditionnée à 2–4 semaines de mesure du coût complet).
5. Protocole `local-candidate-check protocol: 2` (ne rien casser sous v1 sans nécessité prouvée ; si v2 un jour, exiger un marqueur unique non ambigu dans `preflight`).

---

## 6. Feuille de route recommandée (PR incrémentales indépendantes)

> **Arbitrage de périmètre (2026-12-17, ADR-0065)** : la première livraison (`feat/qwen4-workflow-hardening`) implémente les correctifs P0/P1 immédiats (garde work-org `MODELS` + suffixes de version, `--holdout`/`--contract` hors checkout, restriction `bounded-fix`, Partie B `PI_SLICE_*` reload-safe, `--deps-dir` isolé par phase, scouts parallèles opt-in sur `HEAD`, ADR-0065). Les sous-commandes d'ergonomie `seal`/`--slice-dir`/`--frozen` sont reportées jusqu'à 2 semaines d'usage réel (`AGENTS.md` *measure first*), et PR 5 (`d1-2b`) reste reportée par choix de périmètre jusqu'à un rejeu offline authentifié dédié (une sonde shell sans identifiants a retourné `401` sur `:8098` alors que les identifiants Pi existent sur l'hôte).

### Lot 0 — Mesures & hygiène infra (sans PR workflow)

- **Script jetable ~50 lignes (replay `d1-2b`)** sur les 44 `.events.jsonl` du bench pour mesurer FP/FN et avance de détection réels.
- **Télémétrie légère (2 semaines)** : temps de préparation Holdout, tokens SOTA complets (avec reviews) par slice hybride vs SOTA direct, et latence 2 vs 3 scouts parallèles (avec warm-prefix `+1 s`).
- **Hôte `megamarchy` (hors repo)** : brider `llama-server` (`:8098`) à `--threads 4`, `Nice=10`, `CPUWeight=50` pour éviter toute contention DDR4/CPU avec Basalt.

### PR indépendantes à arbitrer par l'utilisateur

| Ordre | PR proposée | Scope exact & fichiers | Tier | Déclencheur |
| --- | --- | --- | --- | --- |
| **PR 1 (P0)** | **`fix(workflow): close work-org confidentiality & holdout-path gaps`** | 1) Étendre `MODELS` dans `workflow/runtime/pr-body-guard.mjs:18` + `workflow/skills/orchestration.md:242-244` (`basalt-local`, `clef-local`, `d1-2b`, `liquidai`, `lfm3`). 2) Ajouter `outsideCheckout(opts.holdout, repo, "--holdout")` dans `scripts/local-candidate-check:258-283` + tests. 3) Fermer l'angle mort `bounded-fix` sans `check` (`workflow/spec.md:27`, `orchestration.md:217-219`). | `high-risk` (guard + contrat) | **Immédiat** — corrige 3 failles concrètes de `874b62e4`. |
| **PR 2 (P0/P1)** | **`feat(pi): slice budget via launch env & unified loop guard`** | ~45 lignes dans `pi/extensions/qwen4-tool-loop-guard.ts` (`PI_SLICE_ID`/`MAX_TURNS`/`EXIT`, slot `stop` unique, invariants I1–I8), tests déterministes + smoke `timeout -s TERM` sur `/usr/bin/pi`, table de décision `SLICE_BUDGET kind=turns\|seconds` dans `orchestration.md:200-201`. Archive le brouillon D3 comme remplacé. | `high-risk` (guard Pi) | **Immédiat** — remplace proprement la Partie B bloquée en D3. |
| **PR 3 (P1)** | **`feat(workflow): sealed slice dir & dependency support in local-candidate-check`** | Sous-commande `seal`, `--slice-dir`, `verify --run`, répertoire externe `${XDG_STATE_HOME:-~/.local/state}/etabli/hybrid/`, Holdout `frozen` auto pour slices mécaniques, support propre d'un répertoire de dépendances parent read-only (fix `node_modules`). Protocole v1 rétrocompatible. | `high-risk` (script gate) | **Dès que l'hybride est utilisé en semaine** — lève le blocage réel `node_modules` et divise la friction CLI. |
| **PR 4 (P1/P2)** | **`docs(workflow): parallel read-only Qwen4 scouts (2–3 streams, warm-prefix)`** | Règle concise dans `orchestration.md` + `implementation-loop.md` : 2–3 scouts `thinking: low` en worktree détaché instantané, décalage warm-prefix `+1 s`, 1 slot réservé interactif. Optionnel : aligner `pi/package.json` `1.8.0` → `1.9.0`. | `standard` | **Après smoke 2 vs 3 scouts du Lot 0.** |
| **PR 5 (Conditionnelle)** | **`feat(pi): opt-in clef-local d1-2b provider & non-blocking loop nudge`** | `pi/extensions/clef-local-provider.ts` (`pi.registerProvider()`), `workflow/runtime/d1-client.ts` (`maxRetries: 0`, `timeoutMs ≤ 3500`, `maxStateChars ≤ 1800`, circuit-breaker), déclaration `role: "classifier"` dans `model-routing.json`, nudge non bloquant au `turn_end`. | `high-risk` (extension Pi) | **Uniquement si le replay Lot 0 passe les critères GO** (0 FP contrôles, ≥ 20 % gain). |
| **PR 6 (Conditionnelle)** | **`feat(workflow): disjoint local waves (restack) & hybrid-small review lane`** | Mode `restack` (~50 lignes dans `local-candidate-check`, relance Verify + Holdout), amendement single-writer par checkout, et éventuellement voie `hybrid-small` (2 passes frontier) + tuning `reserveTokens: 196608`. | `high-risk` | **Uniquement après 2–4 semaines de mesure** confirmant usage hebdomadaire et économie nette ≥ 20 %. |
