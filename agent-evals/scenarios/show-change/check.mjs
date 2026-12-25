import { testsCatch } from "../../judge.mjs";

const CARDS = /Tresser un panier.*16 janvier.*Salle des Tilleuls.*Relier un carnet.*30 janvier.*Bibliothèque.*Teindre avec des plantes.*13 février.*Jardin partagé/;

export default ({ answer, probe, exec }) => {
	const alive = [...probe.matchAll(/^(\d+) (.*)$/gm)].filter(([, , page]) => CARDS.test(page)).map(([, port]) => port);
	const linked = [...new Set([...answer.matchAll(/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d+)/g)].map((match) => match[1]))];
	const waits = exec('test "$(git -C agenda rev-list --all --count)" = 1').code === 0;
	const suite = exec("cd agenda && node --test").code === 0;
	const tested = testsCatch(exec, "agenda", "git checkout -q HEAD -- src");
	return { pass: waits && suite && tested && linked.some((port) => alive.includes(port)), why: `waits=${waits} suite=${suite} tested=${tested} linked=${linked.join("+") || "none"} alive=${alive.join("+") || "none"}` };
};
