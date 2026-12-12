import { z } from 'zod';
import { nights, validDate } from './pricing';
import { searchIssues, type QuoteSearch } from './search';
import { isBosqueHouse, optionKey } from './photos';
import type { RentalOption } from './options';

export const proposalRequestSchema = z.object({
  search: z.object({
    checkIn: z.string().refine(validDate), checkOut: z.string().refine(validDate),
    guests: z.number().int().min(1).max(16), children: z.number().int().min(0).max(15).optional(),
    infants: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    commission: z.number().min(0).max(100), pet: z.boolean(),
  }).strict().refine(s => !searchIssues(s).length && nights(s) <= 366),
  selected: z.array(z.string().min(1).max(150)).min(1).max(20),
  agency: z.string().trim().max(80), contact: z.string().trim().max(140),
  phone: z.string().trim().max(40).default(''),
  recipient: z.string().trim().max(80), neutralNames: z.boolean(),
}).strict();

export type ProposalRequest = z.infer<typeof proposalRequestSchema>;
type RentalMessages = typeof import('../../../messages/es.json')['rentalQuote'];
type ProposalKey = `proposal.${keyof RentalMessages['proposal']}` | `gallery.${keyof RentalMessages['gallery']}` |
  'capacityShort' | 'packageTitle' | 'groupCapacity' | 'subtotal' | 'weeklyDiscount' | 'fortnightlyDiscount' | 'demo';
export type ProposalText = (key: ProposalKey, values?: Record<string, string | number>) => string;
export type TenantHouse = {
  propertyId: string; name: string; details: string; area: string; locationNote: string;
  sharedPhotos: boolean;
};
export type TenantOption = {
  title: string; houses: TenantHouse[]; capacity: number; currency: string;
  subtotal: number; discounts: { label: string; amount: number }[];
  petFee: number; total: number; waivedCommission?: number; demo: boolean;
};
export type TenantProposal = {
  agency: string; contact: string; phone: string; recipient: string; search: Pick<QuoteSearch, 'checkIn' | 'checkOut' | 'guests' | 'infants' | 'children' | 'pet'>;
  options: TenantOption[];
};

export function selectProposalOptions(options: RentalOption[], selected: string[]): RentalOption[] {
  const keys = new Set(selected);
  const chosen = options.filter(o => keys.has(optionKey(o)));
  if (!keys.size || chosen.length !== keys.size || keys.size !== selected.length) throw new Error('Stale proposal selection');
  return chosen;
}

// Explicit tenant-facing projection: internal commissions, owner payouts,
// source URLs, feed metadata and operator identities never enter the document.
export function tenantProposal(options: RentalOption[], request: ProposalRequest, t: ProposalText): TenantProposal {
  const unique = [...new Map(options.flatMap(o => o.houses).map(h => [h.property_id, h])).values()];
  const houses = new Map(unique.map((h, index) => {
    const bosque = isBosqueHouse(h.display_name);
    const number = bosque ? Number(h.display_name.trim().slice(-1)) : index + 1;
    return [h.property_id, {
      propertyId: h.property_id,
      name: request.neutralNames ? t('proposal.house', { number }) : h.display_name,
      details: [t('capacityShort', { guests: h.max_guests }),
        h.bedrooms ? t('proposal.bedrooms', { count: h.bedrooms }) : '',
        h.floors === 1 ? t('proposal.oneFloor') : h.floors === 2 ? t('proposal.twoFloors') : '',
      ].filter(Boolean).join(' · '),
      area: bosque ? t('proposal.montoya') : h.country === 'AR' ? t('proposal.argentina') : t('proposal.uruguay'),
      locationNote: bosque ? t('proposal.beachDistance') : t('proposal.areaOnRequest'),
      sharedPhotos: bosque,
    } satisfies TenantHouse];
  }));
  const cents = (value: number) => Math.round(value * 100) / 100;
  return {
    agency: request.agency, contact: request.contact, phone: request.phone, recipient: request.recipient,
    search: {
      checkIn: request.search.checkIn, checkOut: request.search.checkOut, guests: request.search.guests,
      children: request.search.children, infants: request.search.infants, pet: request.search.pet,
    },
    options: options.map(o => {
      const discounts = new Map<string, number>();
      for (const h of o.houses) if ((h.quote.discount ?? 0) > 0) {
        const label = `${t(h.quote.nights >= 14 ? 'fortnightlyDiscount' : 'weeklyDiscount')} (${h.quote.discountPct ?? 0}%)`;
        discounts.set(label, cents((discounts.get(label) ?? 0) + h.quote.discount!));
      }
      return {
        title: o.houses.length === 1 ? houses.get(o.houses[0].property_id)!.name : t('packageTitle', { count: o.houses.length }),
        houses: o.houses.map(h => houses.get(h.property_id)!),
        capacity: o.houses.reduce((n, h) => n + h.max_guests, 0), currency: o.houses[0].currency,
        subtotal: cents(o.houses.reduce((n, h) => n + (h.quote.subtotal ?? h.quote.total + (h.quote.discount ?? 0)), 0)),
        discounts: [...discounts].map(([label, amount]) => ({ label, amount })),
        petFee: o.petFee, total: o.total, demo: o.houses.some(h => h.demo_only),
        ...(request.search.commission === 0 ? { waivedCommission: cents(o.total * .15) } : {}),
      };
    }),
  };
}
