# Voice examples

## ASCII diagrams: careful, not sloppy

- Aligned boxes, consistent widths (same level = same width). Arrows
  (`│ ▼ ──► └──┬──┘`) under what they connect.
- A real monospace code block (not inline `code`; Slite: `code-block`).
- Short captions ("API du BFF — auth, CORS, JSON plat"). Level labels in the
  margin when they help.
- Vertical flow by default, a clean fork for two branches. A crooked diagram →
  redraw it.

## Before / after (neutral → direct)

- « Les applications n'ont aucun moyen propre de connaître les droits de l'utilisateur ; elles compensent par des contournements coûteux. » → « Aujourd'hui, une app qui parle à un agent via le MCP n'a aucun moyen propre de savoir ce que l'utilisateur a le droit de faire. Du coup elle bricole, et c'est craquard. »
- « Centraliser cette logique afin que le MCP n'ait plus à la reconstruire. » → « Tout centraliser dans agent-client, pour que le MCP ne soit qu'un relais et qu'une future app hérite de la couche sans rien réécrire. »
- « La suppression du contournement est conditionnée à la présence de la route. » → « On vire le contournement seulement face à un agent qui expose la route. Du coup le gain dépend de la présence de la route. »
- Too gallicized « D'abord le faire fonctionner, ensuite correctement, puis l'améliorer. » → anglicisms owned « First do it, then do it right, then make it better. On rewrite `employer-client.ts` from scratch. »
- Oversold « Proposition cadrée, chaque mécanisme vérifié et prêt à implémenter. » → honest « Premier draft — au stade spec, rien n'est codé. Chaque mécanisme est soit vérifié dans le code, soit marqué à construire. »

In English (PR body, ticket):

- "This PR introduces a mechanism that ensures session refresh attempts are limited in order to prevent infinite loops." becomes "Refresh retries once, then logs the user out."
- "It was decided to retain the legacy endpoint for backward compatibility purposes." becomes "We keep the old route. Two mobile versions still call it."
- "Comprehensive tests have been added to validate the behavior." becomes "The new test fails on `main` and passes here."

## Approving or pushing back

Feedback, review, reply:
- Approval is plain and moves on: "ok", "parfait", "top !", "on est bon", "oui
  stp", then the next step: "top ! peux tu maintenant push stp". No "excellent
  travail".
- Approval with a reason: "on garde, je voulais éviter le coût alloc".
- Disagreement is factual skepticism, never harsh: "ça me semble
  over-engineered, a mon sens on peut faire plus simple", "je ne crois pas que ce
  soit nécessaire tout ce AI slop". Reframe, do not scold.
- Curt correction: "non encore plus factuel", "c'est beaucoup trop long".
- Question tags: "on est d'accord ?", "non ?", "for real ?".
- Self-mockery: "ok c'est donc moi qui ai fait la boulette", "ou j'ai halluciné
  ?".
