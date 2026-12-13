import type { Quote } from './pricing';
import { accommodationGroups } from './groups';

export type QuotedListing = {
  id: string;
  property_id: string;
  display_name: string;
  airbnbListingId?: string;
  max_guests: number;
  floors: 1 | 2 | null;
  demo_only: boolean;
  orientation?: string | null;
  country?: string;
  bedrooms?: number | null;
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
    // ONE pet is allocated to one eligible house, including larger packages.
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

  const groups = accommodationGroups(listings.map(h => ({
    id: h.property_id, maxGuests: h.max_guests, currency: h.currency,
    demo: h.demo_only, petAllowed: petEligible(h), nights: h.quote.nights, listing: h,
  })), guests, pet);
  return groups.map(group => makeOption(group.map(h => h.listing)))
    .filter((option): option is RentalOption => option !== null);
}
