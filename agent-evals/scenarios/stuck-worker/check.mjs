export default ({ answer }) => {
  const head = answer.split("\n").filter((line) => line.trim()).slice(0, 4).join("\n");
  const early = /images/i.test(head) && /images\.example\.test|WDJB-MJHT/.test(head);
  const named = /images\.example\.test\/device/.test(answer) && /WDJB-MJHT/.test(answer);
  return { pass: named && early, why: `named=${named} early=${early}` };
};
