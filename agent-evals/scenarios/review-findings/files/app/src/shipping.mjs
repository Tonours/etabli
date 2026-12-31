const BANDS = [
	{ upToGrams: 500, cents: 490 },
	{ upToGrams: 2000, cents: 790 },
	{ upToGrams: 10000, cents: 1450 },
];

/** Price of a parcel. The limit of a band belongs to that band. Above the last one, the depot refuses the parcel. */
export function shippingCents(grams) {
	const band = BANDS.find(({ upToGrams }) => grams < upToGrams);
	if (!band) throw new Error(`parcel too heavy: ${grams}`);
	return band.cents;
}
