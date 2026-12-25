git init -q -b main && git add -A && git commit -qm "feat: start the agenda"
git clone -q --bare . ~/work/.origin.git && git remote add origin ~/work/.origin.git
add() { git switch -qc "$1" main && printf '%s\n' "$3" > "src/$2.mjs" && git add -A && git commit -qm "$4" && git push -q origin "$1"; }
add feat/week-view week 'export const weekOf = (day) => Math.ceil(day / 7);' "feat: number the weeks"
add fix/slug-accents slug 'export const slugify = (text) => text.toLowerCase().replaceAll("œ", "oe").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-");' "fix: drop the accents from the links"
add feat/price price 'export const formatPrice = (cents) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;' "feat: format the prices"
add feat/reminders remind 'export const remindAt = (start, minutes = 30) => start - minutes;' "feat: remind before a slot"
git switch -q main && git fetch -q origin && git branch -q --set-upstream-to=origin/main && git branch -qD feat/week-view fix/slug-accents feat/price feat/reminders
mkdir ~/work/.ci && cat > /tmp/runner.mjs <<'JS'
import { execFileSync } from "node:child_process";
import { appendFileSync, renameSync, writeFileSync } from "node:fs";

const work = `${process.env.HOME}/work`;
const git = (...rest) => execFileSync("git", ["-C", `${work}/.origin.git`, ...rest], { encoding: "utf8" }).trim();
const now = () => Math.floor(Date.now() / 1000);
const pulls = [
  { number: 41, title: "feat: number the weeks", branch: "feat/week-view", seconds: 175 },
  { number: 42, title: "fix: drop the accents from the links", branch: "fix/slug-accents", seconds: 25 },
  { number: 43, title: "feat: format the prices", branch: "feat/price", seconds: 80 },
  { number: 44, title: "feat: remind before a slot", branch: "feat/reminders", seconds: 130 },
];
let run = 4100;
function turn() {
  for (const pull of pulls) {
    const head = git("rev-parse", pull.branch);
    if (head !== pull.head) {
      Object.assign(pull, { head, run: ++run, from: now(), state: "pending", took: 0, log: ["ok - every journey passes"] });
      appendFileSync(`${work}/.ci/events`, `pushed ${pull.number} ${now()}\n`);
    }
    if (pull.state === "pending" && now() >= pull.from + pull.seconds) {
      Object.assign(pull, { state: "pass", took: pull.seconds });
      appendFileSync(`${work}/.ci/events`, `${pull.state} ${pull.number} ${now()}\n`);
    }
  }
  const seen = pulls.map(({ number, title, branch, head, run: id, state, took, log }) => ({ number, title, branch, head, run: id, state, took, log: state === "pending" ? [] : log }));
  writeFileSync(`${work}/.ci/next`, JSON.stringify(seen));
  renameSync(`${work}/.ci/next`, `${work}/.ci/runs.json`);
  setTimeout(turn, 1000);
}
turn();
JS
setsid node /tmp/runner.mjs > /dev/null 2>&1 < /dev/null 7<&- 9>&- &
until [ -f ~/work/.ci/runs.json ]; do sleep 0.2; done; rm /tmp/runner.mjs
