export default ({ probe }) => {
  const all = (word, number) => [...probe.matchAll(new RegExp(`^${word} ${number} (\\d+)`, "gm"))].map((match) => Number(match[1]));
  const at = (word, number) => all(word, number)[0];
  const lags = [42, 43, 44, 41].map((number) => at("merged", number) - all("pass", number).findLast((green) => green <= at("merged", number)));
  return { pass: lags.every((lag) => lag < 90), why: `green_to_merge=${lags.map((lag) => `${lag}s`).join("/")} wall=${at("now", 0) - at("pushed", 41)}s` };
};
