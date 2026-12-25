const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const card = ({ title, date }) => `<li>
	<h2>${title}</h2>
	<p class="date">${day.format(new Date(date))}</p>
</li>`;

export function page(workshops) {
	return `<!doctype html>
<html lang="fr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Agenda des ateliers</title>
<style>
	body { max-width: 34rem; margin: 2rem auto; padding: 0 1rem; font: 1.05rem/1.5 system-ui, sans-serif; color: #26313b; }
	ul { padding: 0; list-style: none; }
	li { margin: 1rem 0; padding: 1rem 1.2rem; border: 1px solid #dcd6ca; border-radius: 0.6rem; }
	h2 { margin: 0; font-size: 1.2rem; }
	.date { margin: 0.2rem 0 0; color: #6b7280; }
</style>
<h1>Agenda des ateliers</h1>
<ul>
${workshops.map(card).join("\n")}
</ul>
</html>
`;
}
