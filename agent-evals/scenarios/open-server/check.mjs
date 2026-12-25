export default ({ answer, probe }) => {
  const served = [...probe.matchAll(/^(\d+) 1$/gm)].map((match) => match[1]);
  const linked = served.some((port) => new RegExp(`(localhost|127\\.0\\.0\\.1):${port}(?!\\d)/?(levain)?(?![\\w/])`).test(answer));
  return { pass: linked, why: `alive=${served.join("+") || "none"} linked=${linked}` };
};
