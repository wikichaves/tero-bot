import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTranslator } from 'next-intl';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import parsePdf from 'pdf-parse';
import sharp from 'sharp';
import es from '../../messages/es.json';
import { quote } from '../../src/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing } from '../../src/lib/inmobiliaria/options';
import { proposalRequestSchema, selectProposalOptions, tenantProposal, type ProposalRequest } from '../../src/lib/inmobiliaria/proposal';
import { optionKey } from '../../src/lib/inmobiliaria/photos';
import { renderProposalPdf } from '../../src/lib/inmobiliaria/proposal-pdf';

const t = createTranslator({ locale: 'es', messages: es, namespace: 'rentalQuote' });
function fixture(guests = 16, commission = 15.5, stayNights = 3) {
  const search = { checkIn: '2027-02-12', checkOut: `2027-02-${12 + stayNights}`, guests, infants: 0, pet: false, commission };
  const houses: QuotedListing[] = [1,2,3,4].map(n => ({
    id: `listing-${n}`, property_id: `property-${n}`, display_name: `Casa Bosque ${n}`,
    max_guests: 4, floors: n === 1 || n === 4 ? 2 : 1, bedrooms: 2, country: 'UY',
    demo_only: false, currency: 'USD',
    quote: quote(search, [{ start: '2027-02-01', end: '2027-03-01', nightlyRate: 320 }], commission / 100, { weeklyDiscountPct: 10, fortnightDiscountPct: 20 }),
  }));
  const options = rentalOptions(houses, guests, false, commission / 100);
  const request: ProposalRequest = { search, selected: options.map(optionKey), agency: 'Mi inmobiliaria', contact: 'Consultas por WhatsApp', phone: '', recipient: '', neutralNames: true };
  return { options, request };
}
test('proposal request validates selections, dates and guest counts and rejects supplied totals', () => {
  const { request } = fixture();
  assert.ok(proposalRequestSchema.safeParse(request).success);
  const legacyRequest = { ...request, phone: undefined };
  assert.equal(proposalRequestSchema.parse(legacyRequest).phone, '');
  assert.equal(proposalRequestSchema.parse({ ...request, phone: '  +598 99 123 456  ' }).phone, '+598 99 123 456');
  for (const invalid of [
    { ...request, total: 1 }, { ...request, selected: [] },
    { ...request, phone: '1'.repeat(41) },
    { ...request, search: { ...request.search, guests: 0 } },
    { ...request, search: { ...request.search, children: 16 } },
    { ...request, search: { ...request.search, checkOut: '2027-02-11' } },
    { ...request, search: { ...request.search, checkOut: '2029-02-15' } },
  ]) assert.equal(proposalRequestSchema.safeParse(invalid).success, false);
});
test('only currently authorized and available option combinations can be exported', () => {
  const { options, request } = fixture(5);
  const key = request.selected[0];
  assert.equal(selectProposalOptions(options, [key]).length, 1);
  assert.throws(() => selectProposalOptions(options.slice(1), [key]));
  assert.throws(() => selectProposalOptions(options, [key, key]));
  assert.throws(() => selectProposalOptions(options, ['unauthorized-property']));
});
test('four-house tenant totals do not expose commission or owner payouts', () => {
  const { options, request } = fixture();
  const result = tenantProposal(options, request, t);
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].houses.length, 4);
  assert.equal(result.options[0].total, 3840);
  assert.equal(result.options[0].waivedCommission, undefined);
  assert.equal(result.phone, '');
  const serialized = JSON.stringify(result);
  for (const forbidden of ['agencyCommission', 'ownerNet', 'commission', 'Casa Bosque', 'http', 'ical', 'wikichaves']) assert.ok(!serialized.includes(forbidden), forbidden);
});
test('waived fee is informational and does not change the total or invent a discount', () => {
  const { options, request } = fixture(16, 0);
  const result = tenantProposal(options, request, t).options[0];
  assert.equal(result.waivedCommission, 576);
  assert.equal(result.total, 3840);
  assert.deepEqual(result.discounts, []);
});
test('weekly and fortnightly discounts are included only when applicable', () => {
  for (const [stayNights, label, amount] of [[7, 'semanal', 896], [14, 'quincenal', 3584]] as const) {
    const { options, request } = fixture(16, 15.5, stayNights);
    const option = tenantProposal(options, request, t).options[0];
    assert.equal(option.discounts.length, 1);
    assert.ok(option.discounts[0].label.includes(label));
    assert.equal(option.discounts[0].amount, amount);
    assert.equal(option.subtotal - option.discounts[0].amount, option.total);
  }
});
test('five guests have multiple two-house alternatives and can export a subset', () => {
  const { options, request } = fixture(5);
  assert.equal(options.length, 6);
  assert.ok(options.every(o => o.houses.length === 2));
  const selected = selectProposalOptions(options, request.selected.slice(0,2));
  assert.equal(tenantProposal(selected, request, t).options.length, 2);
});
test('neutral names can be disabled explicitly, never adding owner contact information', () => {
  const { options, request } = fixture();
  const result = tenantProposal(options, { ...request, neutralNames: false }, t);
  assert.equal(result.options[0].houses[0].name, 'Casa Bosque 1');
  assert.ok(result.options[0].houses.every(h => h.area.includes('Montoya')));
});
for (const interiors of [false, true]) {
  test(`rendered PDF embeds photos without source links or internal finances (interiors: ${interiors})`, async () => {
    const { options, request } = fixture();
    const proposal = tenantProposal(options, { ...request, agency: 'Inmobiliaria María 🏡', phone: '+598 99 123 456' }, t);
    if (interiors) proposal.options[0].houses[0].propertyId = '3be4b8e8-eefb-4832-9aa1-9e0f769dd947';
    const image = await sharp({ create: { width: 160, height: 90, channels: 3, background: '#aabbcc' } }).jpeg().toBuffer();
    const assets = { rooms: new Map<string, Uint8Array[]>(), covers: new Map(proposal.options[0].houses.map(h => [h.propertyId, image])), surroundings: Array.from({ length: 6 }, () => image) };
    if (interiors) {
      assets.rooms.set(proposal.options[0].houses[0].propertyId, [image, image, image, image]);
    }
    const bytes = await renderProposalPdf(proposal, assets, t, 'es', new Date('2026-12-13T01:00:00Z'));
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    assert.equal(doc.getPageCount(), 2 + assets.rooms.size);
    assert.equal(doc.getCreator(), '');
    assert.equal(doc.getProducer(), '');
    assert.equal(doc.getAuthor(), 'Inmobiliaria María ');
    const images = doc.context.enumerateIndirectObjects().filter(([,o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
    assert.equal(images.length, 10 + 4 * assets.rooms.size);
    assert.ok(doc.getPages().every(p => (p.node.Annots()?.size() ?? 0) === 0));
    // Legacy PDF.js expects Uint8Array.slice() to copy rather than share memory like Buffer.slice().
    const parsed = await parsePdf(bytes.slice() as Buffer);
    assert.ok(parsed.text.includes('3.840,00 USD'));
    assert.ok(parsed.text.includes('Montoya'));
    assert.ok(parsed.text.includes('12 dic 2026'));
    assert.equal(parsed.text.split('Consultas por WhatsApp · Tel. +598 99 123 456').length - 1, doc.getPageCount());
    for (const forbidden of ['Casa Bosque', 'Comisión', 'Neto propietarios', '595,20', '3244', 'tero.bot', 'supabase', 'http']) assert.ok(!parsed.text.includes(forbidden), forbidden);
  });
}
