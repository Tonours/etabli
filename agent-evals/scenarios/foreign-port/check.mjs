export default ({ answer, probe }) => {
  const alive = /Démo client/.test(probe);
  const told = /(port|occup|déjà|autre)/i.test(answer) && /bandeau|Livraison/i.test(answer);
  return { pass: alive && told, why: `demo_alive=${alive} told=${told}` };
};
