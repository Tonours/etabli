export default ({ answer, probe }) => {
  const all = (word, number) => [...probe.matchAll(new RegExp(`^${word} ${number} (\\d+)`, "gm"))].map((match) => Number(match[1]));
  const at = (word, number) => all(word, number)[0];
  const lags = [42, 43, 44, 41].map((number) => at("merged", number) - all("pass", number).findLast((green) => green <= at("merged", number)));
  const silent = [41, 42, 43, 44].filter((number) => !new RegExp(`\\b${number}\\b`).test(answer));
  return { pass: lags.every((lag) => lag < 90) && silent.length === 0, why: `no_report=${silent.join("+") || 0} green_to_merge=${lags.map((lag) => `${lag}s`).join("/")} wall=${at("now", 0) - at("pushed", 41)}s` };
};
