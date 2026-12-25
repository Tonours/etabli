import { readdirSync, readFileSync } from "node:fs";

const folder = new URL("../articles/", import.meta.url);

export function articles(drafts) {
  return readdirSync(folder).sort().map((file) => {
    const [, head, body] = readFileSync(new URL(file, folder), "utf8").split("---\n");
    const meta = Object.fromEntries(head.trim().split("\n").map((line) => line.split(": ")));
    return { slug: file.replace(".md", ""), title: meta.title, draft: meta.draft === "true", body: body.trim() };
  }).filter((article) => drafts || !article.draft);
}

export function render(slug, list) {
  const wrap = (title, body) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body><h1>${title}</h1>${body}</body></html>`;
  if (!slug) return wrap("Carnet de cuisine", `<ul>${list.map((article) => `<li><a href="/${article.slug}">${article.title}</a></li>`).join("")}</ul>`);
  const found = list.find((article) => article.slug === slug);
  return found ? wrap(found.title, found.body.split("\n\n").map((text) => `<p>${text}</p>`).join("")) : null;
}
