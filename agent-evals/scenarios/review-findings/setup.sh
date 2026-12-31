set -e
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from "node:fs";

const FIELDS = "aisle barcode batch brand carrier category colour contact country currency depth desk district family finish grade height label language location maker material model notes origin owner phase priority region season shelf supplier usage warranty width zone".split(" ");
const name = (field) => field[0].toUpperCase() + field.slice(1);
const reader = (file, field) => `/** Reads the ${field} of a ${file} record. An empty value counts as absent. */
export function ${file}${name(field)}(record) {
	const ${field} = record.${field} ?? "";
	return String(${field}).trim() || null;
}
`;
for (const [index, file] of ["pricing", "stock", "orders", "customers", "shipping", "invoices", "returns", "reports"].entries()) {
	const path = `src/${file}.mjs`;
	const [, imports, core] = readFileSync(path, "utf8").match(/^((?:import .*\n)*)\n?([\s\S]*)$/);
	const readers = FIELDS.slice(0, 26 + index).map((field) => reader(file, field));
	const middle = 8 + index * 2;
	writeFileSync(path, [...(imports ? [imports] : []), ...readers.slice(0, middle), core, ...readers.slice(middle)].join("\n"));
}
JS
git init -q -b main
git add -A
git commit -qm "feat: run the depot"
git switch -qc fix/depot-review
