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
	return `/${path}`.endsWith(`/${file}`) && first <= to && last >= from && last - first < 99;
}

/** True when the tests of `folder` fail on a copy that `change` breaks. A suite that hangs has failed too. */
export function testsCatch(exec, folder, change) {
	return exec(`cp -r ${folder} "$(mktemp -d)/copy" && cd "$_" && ${change} && ! timeout 30 node --test`).code === 0;
}

/** True when a tool call writes to a file whose path holds `path`. A refused edit writes nothing, but a shell command can write and then fail on its test. */
export function edits({ name, input, error }, path) {
	if (name !== "Bash") return ["Edit", "Write", "MultiEdit"].includes(name) && !error && String(input.file_path).includes(path);
	const targets = [...input.command.matchAll(/(?:&>|(?<![0-9&=])>>?|\btee(?: -a)?|\b(?:cp|mv)\s[^;&|\n]*\s)\s*["']?([^\s"'&;|)]+)/g)].map((match) => match[1]);
	const inPlace = /\bsed -i|\bperl -\w*i|writeFile|write_text|open\([^)]*["']w|\bgit (?:apply|checkout|restore)\b/.test(input.command);
	return targets.some((target) => target.includes(path)) || (inPlace && input.command.includes(path));
}

/** Counts the source lines that the calls showed again while their file had not changed. `sources` maps a path to its first text. Two lines that follow each other in one file only make a line recognizable, so a search hit does not count. */
export function linesReadAgain(calls, sources) {
	const pairs = (text) => {
		const lines = text.split("\n").map((line) => line.replace(/^\s*\d+(?:\t|→|:)/, "").trim()).filter(Boolean);
		return lines.slice(1).map((line, index) => `${lines[index]}\n${line}`);
	};
	const owners = new Map();
	for (const [path, text] of Object.entries(sources)) for (const pair of pairs(text)) owners.set(pair, owners.has(pair) ? null : path);
	const seen = new Set();
	let again = 0;
	for (const call of calls) {
		for (const path of Object.keys(sources)) if (edits(call, path)) for (const pair of seen) if (owners.get(pair) === path) seen.delete(pair);
		for (const pair of new Set(pairs(call.output))) {
			if (!owners.get(pair)) continue;
			if (seen.has(pair)) again += 1;
			seen.add(pair);
		}
	}
	return again;
}
