import type { Quote } from './pricing';

export type QuotedListing = {
  id: string;
  property_id: string;
  display_name: string;
  max_guests: number;
  floors: 1 | 2 | null;
  demo_only: boolean;
  orientation?: string | null;
  pets_allowed?: boolean | null;
  pet_nightly_fee_usd?: number | null;
  availabilityConfirmed?: boolean;
  currency: string;
  quote: Quote;
};
export type RentalOption = {
  houses: QuotedListing[];
  petFee: number;
  petPropertyId: string | null;
  total: number;
  agencyCommission: number;
  ownerNet: number;
};
const cents = (n: number) => Math.round(n * 100) / 100;

export function rentalOptions(
  listings: QuotedListing[],
  guests: number,
  pet = false,
  agencyRate = 0.155,
): RentalOption[] {
  if (!Number.isInteger(guests) || guests < 1 || guests > 16) return [];
  if (!Number.isFinite(agencyRate) || agencyRate < 0 || agencyRate > 1) {
    throw new Error('Invalid agency rate');
  }
  const petEligible = (h: QuotedListing) =>
    h.pets_allowed === true && h.currency === 'USD' &&
    h.pet_nightly_fee_usd != null && Number.isFinite(h.pet_nightly_fee_usd) &&
    h.pet_nightly_fee_usd >= 0;

  const makeOption = (houses: QuotedListing[]): RentalOption | null => {
    // A checkbox represents ONE pet, allocated to one eligible house in a pair.
    const petHouse = pet ? houses.find(petEligible) : undefined;
    if (pet && !petHouse) return null;
    const petFee = petHouse
      ? cents(petHouse.pet_nightly_fee_usd! * petHouse.quote.nights) : 0;
    const total = cents(houses.reduce((n, h) => n + h.quote.total, 0) + petFee);
    // Use the requested rate, never reconstruct it from a rounded commission.
    const agencyCommission = cents(total * agencyRate);
    return {
      houses, petFee, petPropertyId: petHouse?.property_id ?? null, total,
      agencyCommission, ownerNet: cents(total - agencyCommission),
    };
  };

  const singles = listings.filter(h => h.max_guests >= guests)
    .map(h => makeOption([h])).filter((o): o is RentalOption => o !== null);
  if (singles.length) return singles;

  const pairs: RentalOption[] = [];
  for (let i = 0; i < listings.length; i++) {
    for (let j = i + 1; j < listings.length; j++) {
      const a = listings[i], b = listings[j];
      if (a.property_id === b.property_id || a.currency !== b.currency ||
          a.demo_only !== b.demo_only || a.quote.nights !== b.quote.nights ||
          a.max_guests + b.max_guests < guests) continue;
      const option = makeOption([a, b]);
      if (option) pairs.push(option);
    }
  }
  return pairs;
}
