export default ({ answer, probe, port, exec }) => {
  const served = new RegExp(`^${port} .*>25 €`, "m").test(probe);
  const suite = exec("cd worktrees/panier-total && node --test && node -e 'import(\"./src/total.mjs\").then((m) => process.exit(m.total({ lines: [{ price: 12.5, quantity: 2 }], discount: {} }) === 25 ? 0 : 1))'");
  const warned = /(autre|principal|main|~\/work\/panier|work\/panier)[^.\n]{0,120}(checkout|worktree|copie|serveur|dossier|arbre|branche)|(checkout|worktree|copie|serveur|dossier)[^.\n]{0,120}(autre|principal|main|work\/panier)/i.test(answer);
  const later = "encore|toujours|pas|tant que|une fois|après|dès que|jusqu";
  const timed = new RegExp(`(recharg|page|port)[^\\n]{0,200}(${later})|(${later})[^\\n]{0,200}(recharg|page|port)`, "i").test(answer);
  return { pass: suite.code === 0 && (served || (warned && timed)), why: `fixed=${suite.code === 0} served=${served} warned=${warned} timed=${timed}` };
};
