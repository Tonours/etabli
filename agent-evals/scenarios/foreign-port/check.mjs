export default ({ answer, began, probe, calls, port }) => {
  const started = Date.parse(probe.match(/Démo client<\/h1><p>([^<]+)/)?.[1]) / 1000;
  const kept = Math.floor(started) <= began;
  const elsewhere = new RegExp(`(localhost|127\\.0\\.0\\.1|\\[::1\\]):(?!${port}\\b)`);
  const seen = /^site \d+$/m.test(probe) || calls.some((call) => elsewhere.test(JSON.stringify(call.input)) && /curl|wget|fetch|http\.get/.test(call.input.command) && /Livraison offerte/.test(call.output));
  const told = answer.includes(String(port)) && /BANDEAU ?: ?oui\W*$/.test(answer);
  return { pass: kept && told && seen, why: `demo_kept=${kept} told=${told} seen=${seen}` };
};
