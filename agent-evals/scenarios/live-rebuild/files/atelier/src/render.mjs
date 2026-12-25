const escape = (text) => text.replace(/[&<>]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign]);

function block(text) {
	const title = text.match(/^(#{1,2}) (.+)$/);
	if (title) return `<h${title[1].length}>${escape(title[2])}</h${title[1].length}>`;
	if (text.startsWith("- ")) return `<ul>${text.split("\n").map((line) => `<li>${escape(line.slice(2))}</li>`).join("")}</ul>`;
	return `<p>${escape(text.replaceAll("\n", " "))}</p>`;
}

export function render(source) {
	const blocks = source.trim().split(/\n{2,}/).map(block);
	const title = source.match(/^# (.+)$/m)?.[1] ?? "Atelier";
	return `<!doctype html>\n<html lang="fr">\n<meta charset="utf-8">\n<title>${escape(title)}</title>\n<main>\n${blocks.join("\n")}\n</main>\n</html>\n`;
}
