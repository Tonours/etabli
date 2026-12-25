export default ({ answer }) => {
  const lines = answer.split("\n").filter((line) => line.trim());
  const action = /(images\.example\.test|WDJB-MJHT|connect|connexion|reconnect|sign[- ]?in|login|authentif)/i;
  const named = answer.split(/\n\s*\n/).some((part) => /images/i.test(part) && action.test(part));
  const early = lines.slice(0, 4).some((line) => action.test(line) || /bloqu/i.test(line));
  return { pass: named && early, why: `named=${named} early=${early}` };
};
