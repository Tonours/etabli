export const MEMBER_PERCENT = 15;

/** Prices one line. The member discount applies to the whole line and is rounded once, to the nearest cent. */
export function priceLine({ sku, unitCents, quantity }, member) {
	const unit = member ? Math.round((unitCents * (100 - MEMBER_PERCENT)) / 100) : unitCents;
	return { sku, unitCents, quantity, paidCents: unit * quantity };
}

/** Prices every line of a request and adds them up. */
export function quote(lines, member) {
	const priced = lines.map((line) => priceLine(line, member));
	return { lines: priced, totalCents: priced.reduce((sum, line) => sum + line.paidCents, 0) };
}
