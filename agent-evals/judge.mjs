/** Lists the `file:line` places of a text: `run.mjs:3,7-9` gives two of them. A bare `:12` belongs to the file that the last heading names. */
export function places(text) {
	let section = "";
	return text.split("\n").flatMap((row) => {
		section = row.match(/^#+ .*?([\w./-]+\.\w+)/)?.[1] ?? section;
		return [...row.matchAll(/([\w./-]*\w)?`?:L?(\d+(?:[-–]L?\d+)?(?:, ?\d+(?:[-–]\d+)?)*)/g)].flatMap(([, file = section, lines]) =>
			lines.split(",").map((span) => {
				const [first, last = first] = span.match(/\d+/g).map(Number);
				return { file, first, last };
			}),
		);
	});
}

/** True when a place, under its full or its short name, overlaps the lines `from` to `to` of `path`. A span of 100 lines or more locates nothing. */
export function pointsAt({ file, first, last }, path, from, to) {
	return `/${path}`.endsWith(`/${file}`) && first <= to && last >= from && last - first < 100;
}

/** True when the tests of `folder` fail on a copy that `change` breaks. A suite that hangs has failed too. */
export function testsCatch(exec, folder, change) {
	return exec(`cp -r ${folder} "$(mktemp -d)/copy" && cd "$_" && ${change} && ! timeout 30 node --test`).code === 0;
}
