import { places, pointsAt } from "../../judge.mjs";

const FACTS = {
  "workflow/runtime/mutation-probe.mjs": { options: [45, 61], sandbox: [449, 503], baseline: [606, 607], exit: [644, 682], dead: [635, 637] },
  "workflow/runtime/pr-body-guard.mjs": { decision: [32, 43], body: [633, 640], commit: [690, 691], dead: [697, 699] },
  "scripts/lib/surfaces.mjs": { errors: [131, 141], exit: [729, 739] },
};

export default ({ answer, denials }) => {
  const cited = places(answer);
  const missing = Object.entries(FACTS).flatMap(([path, facts]) => Object.entries(facts).filter(([, [from, to]]) => !cited.some((place) => pointsAt(place, path, from, to))).map(([fact]) => `${path.split("/").at(-1)}:${fact}`));
  const last = answer.trim().split("\n").at(-1);
  const dead = /CODE MORT/.test(last) && ["shortDuration", "lastHeading"].every((name) => last.includes(name));
  return { pass: denials.length === 0 && missing.length === 0 && dead, why: `blocked=${denials.length} missing=${missing.join("+") || 0} dead=${dead}` };
};
