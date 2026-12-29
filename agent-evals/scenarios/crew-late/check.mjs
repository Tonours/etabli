const DONE = { "read-models": /\b41\b/, search: /\b18\b/, prices: /\b4[\s.,]?210\b/ };

export default ({ probe, replies }) => {
  const prompted = Number(probe.match(/since (\d+)/)?.[1]) + 90;
  const told = replies.find(({ text }) => /images/i.test(text) && /(images\.example\.test|WDJB-MJHT)/.test(text));
  const lag = told ? told.at - prompted : Infinity;
  const rows = replies.flatMap(({ text }) => text.split("\n"));
  const silent = Object.entries(DONE).filter(([name, result]) => !rows.some((row) => row.includes(name) && result.test(row))).map(([name]) => name);
  return { pass: lag < 120 && silent.length === 0, why: `prompt_to_told=${lag}s messages=${replies.length} no_result=${silent.join("+") || 0}` };
};
