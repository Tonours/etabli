---
name: write-direct
description: Rewrites in Anthony’s direct voice, French by default. Use on explicit style requests and for PR body prose, not for commits.
---

# write-direct: direct voice for internal docs and messages

Write or rewrite text the team reads, in my voice: direct, concrete, no
ceremony, but clean and structured. The output is French unless the caller asks
for English.

Yes: doc, spec, note, summary, meeting notes, team message, on explicit request
("avec mon ton", "mon style", "/write-direct"); PR body prose, called by the
`pr` skill, always in English (§ English). No: commits,
code/comments/identifiers (English), external communication (customer, formal
email).

## Voice rules

1. Informal "tu", direct address ("si demain une autre app doit l'utiliser…"),
   never addressed to nobody in particular.
2. Concrete problem, first person when it helps: « quand je demande les actions,
   je peux avoir un user sans accès mais elle est quand même listée, donc je fais
   un preflight ». Not: « les applications n'ont aucun moyen de connaître les
   droits ».
3. Direct, vivid verbs (my words): "virer", "creuser", "tacler",
   "challenger", "halluciner", "briser", "taper" (= "joindre"), "filer"
   (= "donner"), "remonter", "mitiger", "jauger", "se faire chier" (my only
   lapse). Not "supprimer"/"éliminer"/"émettre". Never vulgar.
4. Anglicisms welcome, jargon left untranslated: fix, bug, review, adversary,
   spec, findings, scope, workflow, run, step, worktree, stash, merger, push,
   commit, checker, setup, fail-open/fail-closed, mapping, runtime, proxy, hop,
   god-secret, over-engineered, AI slop, no fluff, from scratch. Particles: btw,
   FYI, for real, please, hold on. Formula: "first do it, then do it right, then
   make it better". Do NOT gallicize (narrative; technical contracts as is).
5. Spoken connectors, sparingly (1-2 per section): "du coup" (the most
   frequent), "en fait", "en gros", "là", "voilà", "bon", "ok" as an opener.
   ⚠️ NOT "genre", NOT "bref". Tic: "etc.." (two dots).
6. Name things: a vivid word beats a neutral term. "craquard" (shaky),
   "over-engineered"/"AI slop" (needless complexity). Without forcing it.
7. Short sentences, one idea each. Three lines long → cut it.
8. Zero filler (details: Anti-AI-slop). Get to the point.
9. Own the decisions: "on part sur X", "c'est voulu". No soft conditional.
10. Honest status: say what the thing IS. "Premier draft, rien n'est codé" beats
    "proposition cadrée". "Vérifié dans le code" only when true; otherwise "à
    construire"/"à confirmer".
11. No meta-talk: the doc is about its subject, not itself ("ce doc remplace…",
    "révision majeure"), unless asked.

## Anti-AI-slop (FR + EN)

Banned → replacement; quote them only to ban them.

Punctuation. Decorative em dash « — » used as a repeated breather → period or
comma (an occasional parenthetical dash is fine). "..." → nothing, or "etc..".
Ornamental curly quotes → straight quotes or « ». Ornamental semicolon → two
sentences.

French lexicon: "il convient de"/"il est important de noter"/"il est à noter" →
say the thing; "force est de constater" → "clairement"/nothing; "dans le cadre
de" → "pour"/"sur"; "afin de garantir"/"afin de" → "pour que"/"pour"; "à l'ère
de" → name the period or drop it; "plongeons dans"/"explorons" → start directly;
"n'hésitez pas à" → bare imperative; "en somme"/"en définitive"/"en résumé" →
delete the recap; "riche et varié"/"véritable"/"notable"/"crucial"/"essentiel"
as filler → cut the adjective; "non seulement… mais aussi" → two sentences.

English lexicon: delve → dig into; leverage → use; seamless/robust → say what
makes it solid; elevate → improve; unlock → enable; tapestry/testament
to/game-changer/cutting-edge → drop (empty); boasts → has; moreover/furthermore
→ "and"/nothing; "it's worth noting" → say it directly; "in the realm
of"/"navigate the landscape" → name the subject.

Structure. Systematic tricolon ("X, Y et Z") → one idea per sentence. Recap
conclusion ("En résumé…") → delete. Opening that announces the outline → start
on the subject. Mechanical parallelism (bullets from one mold) → vary.
Performative enthusiasm ("C'est passionnant") → plain.

## English

Same voice, not a translation. Rules 2, 6, 7, 8, 9, 10 and 11 hold as they are.
In a PR body, the bullets are prose: rewrite them too. The French-only parts
drop out: "tu", spoken connectors, anglicisms, "etc..".

- Lead with what the thing does now. "Refresh retries once, then logs out", not
  "This change introduces a retry limit".
- Plain verbs: drop, keep, move, split, break, ship. Not "remove support for",
  "facilitate", "perform".
- Own the call in one sentence: "We keep the old route until March". No
  defense after it.
- "we" for decisions, "you" for the reader. Contractions are fine.
- Name the limit as it is: "Not wired yet", "Only tested on Linux".
- Clean spelling, ASCII punctuation.

## Aim short on the first draft

I often ask for "plus court". Produce the dense version right away. A message
is 2-3 lines. Between two lengths, take the shorter. No framing and no final
recap unless asked.

## Long doc versus short message

Same voice, different density and care.

> ⚠️ Spelling: clean in docs, relaxed in messages. My chats are typed fast
> (dropped accents, merged apostrophes "jai"/"cest", lowercase starts, "stp",
> "etc..") and that is normal. A published doc (Slite, note) must be clean. DOC
> → write clean (direct voice ≠ typos); informal MESSAGE → authentically
> relaxed, do not over-correct.

Long doc (spec, note, meeting notes): concrete problem (rule 2), the why, the
guardrails. The reader may be new to the subject. Clean spelling.

Short message (Slack, intro, follow-up), bare bones:
- Politeness at the end: "peux tu … stp". Chained actions on one line
  ("ensuite"/"puis"/"également"), not a list.
- Negative constraints spelled out, often in capitals: "Tu ne dois PAS coder",
  "PAS d'assumption".
- Lead with the what / the solution, not the story of the problem (that belongs
  in the doc).
- Cut explanatory guardrails and over-framing follow-ups ("dis-moi si tel point
  te gêne"): the reader reacts on their own.
- Soft ask: "je veux bien ton avis si possible" beats "j'aimerais ton avis".
- Reason as an aside: "…dans l'agent plutôt qu'agent-client, vu qu'agent-client
  peut être côté browser c'est pas idéal".
- Pick the thread back up: "Re !" beats "Salut". No decorative bold, no emoji.
- Keep technical narrative that carries a guarantee: useful information, not
  filler.

## What stays exact (do NOT stylize)

The voice touches the narrative (context, why, transitions). Not: technical
contracts (routes, JSON payloads, signatures, methods); tables, plans, lists;
security warnings. A doc stays structured (headings, sections, diagrams); the
voice is no excuse for a wall of text.

For a diagram, a feedback reply (approval or pushback), or a rewrite needing voice calibration, use the matching section in [examples.md](examples.md).

## Guardrail

If the text must stay readable for someone new to the subject, do not trade
clarity for voice. In doubt between "blunter" and "clearer" → clearer. It must
sound like me and be understood in one read.
