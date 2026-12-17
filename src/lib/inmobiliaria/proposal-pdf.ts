import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib';
import { nights } from './pricing';
import { interiors, surroundings } from './photos';
import type { TenantProposal, TenantOption, ProposalText } from './proposal';
import type { ProposalAssets } from './proposal-assets';

const W = 595.28, H = 841.89, M = 40, CW = W - M * 2;
const ink = rgb(.15, .20, .18), muted = rgb(.39, .44, .41), line = rgb(.83, .87, .83);
const paper = rgb(.99, .985, .97), surface = rgb(.93, .95, .92);

export async function renderProposalPdf(proposal: TenantProposal, assets: ProposalAssets, t: ProposalText, locale: string, now = new Date()) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const heading = await pdf.embedFont(StandardFonts.TimesRoman);
  const safe = (text: string) => [...text.replace(/[\r\t]/g, ' ').normalize('NFC')].filter(char => {
    if (char === '\n') return true;
    try { regular.encodeText(char); return true; } catch { return false; }
  }).join('');
  const money = (amount: number, currency: string) => `${new Intl.NumberFormat(locale.startsWith('es') ? 'es-UY' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${currency}`;
  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
  const dateRange = `${date(proposal.search.checkIn)} - ${date(proposal.search.checkOut)}`;
  const preparedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'America/Montevideo' }).format(now);
  const stay = t('proposal.stay', { nights: nights(proposal.search), guests: proposal.search.guests });
  const contact = [proposal.contact, proposal.phone ? t('proposal.phoneValue', { phone: proposal.phone }) : ''].filter(Boolean).join(' · ');

  function text(page: PDFPage, value: string, x: number, top: number, size = 10, font: PDFFont = regular, width = CW, color = ink, maxLines = 20) {
    const lines: string[] = [];
    for (const paragraph of safe(value).split('\n')) {
      let current = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        if (font.widthOfTextAtSize(`${current} ${word}`.trim(), size) <= width) current = `${current} ${word}`.trim();
        else {
          if (current) lines.push(current);
          current = '';
          for (const char of word) {
            if (font.widthOfTextAtSize(current + char, size) > width) { lines.push(current); current = ''; }
            current += char;
          }
        }
      }
      if (current) lines.push(current);
    }
    if (lines.length > maxLines) {
      lines.length = maxLines;
      let last = lines.at(-1)!;
      while (font.widthOfTextAtSize(last + '...', size) > width) last = last.slice(0, -1);
      lines[lines.length - 1] = last + '...';
    }
    lines.forEach((value, i) => page.drawText(value, { x, y: H - top - size - i * size * 1.35, size, font, color }));
    return top + lines.length * size * 1.35;
  }
  function rule(page: PDFPage, top: number) {
    page.drawLine({ start: { x: M, y: H - top }, end: { x: W - M, y: H - top }, thickness: .7, color: line });
  }
  function page(title: string, stayDetails = true) {
    const p = pdf.addPage([W, H]);
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: paper });
    text(p, proposal.agency || t('proposal.title'), M, 31, 11, bold, 310, ink, 2);
    text(p, t('proposal.generated', { date: preparedDate }), W - M - 170, 34, 8, regular, 170, muted, 2);
    rule(p, 65);
    let top = text(p, title, M, 84, 28, heading, CW, ink, 2) + 12;
    if (stayDetails) {
      top = text(p, dateRange, M, top, 11, bold) + 5;
      top = text(p, stay + (proposal.search.pet ? ` · ${t('proposal.petNote')}` : ''), M, top, 10, regular, CW, muted) + 5;
      if (proposal.recipient) top = text(p, t('proposal.for', { name: proposal.recipient }), M, top, 10, regular, CW, muted, 2) + 5;
      if ((proposal.search.children ?? 0) || proposal.search.infants) top = text(p, t('proposal.party', {
        adults: proposal.search.guests - (proposal.search.children ?? 0), children: proposal.search.children ?? 0, infants: proposal.search.infants,
      }), M, top, 9, regular, CW, muted) + 5;
    }
    return { p, top: top + 8 };
  }
  const images = new Map<string, PDFImage>();
  for (const [id, bytes] of assets.covers) images.set(id, await pdf.embedJpg(bytes));
  const gallery = await Promise.all(assets.surroundings.map(bytes => pdf.embedJpg(bytes)));
  function photo(p: PDFPage, image: PDFImage | undefined, x: number, top: number, width: number) {
    if (!image) throw new Error('Missing proposal photo');
    p.drawImage(image, { x, y: H - top - width * 9 / 16, width, height: width * 9 / 16 });
  }
  function right(p: PDFPage, value: string, top: number, size = 10, font = regular) {
    const label = safe(value);
    text(p, label, W - M - 16 - font.widthOfTextAtSize(label, size), top, size, font);
  }
  function prices(p: PDFPage, option: TenantOption, top: number) {
    const height = 80 + option.discounts.length * 17 + (option.petFee ? 17 : 0) + (option.waivedCommission !== undefined ? 31 : 0);
    p.drawRectangle({ x: M, y: H - top - height, width: CW, height, color: surface });
    let y = top + 15;
    text(p, t('subtotal'), M + 16, y, 10, regular, CW * .58);
    right(p, money(option.subtotal, option.currency), y); y += 18;
    for (const discount of option.discounts) {
      text(p, discount.label, M + 16, y, 10, regular, CW * .6);
      right(p, `- ${money(discount.amount, option.currency)}`, y); y += 17;
    }
    if (option.petFee) {
      text(p, t('proposal.petSupplement'), M + 16, y, 10);
      right(p, money(option.petFee, option.currency), y); y += 17;
    }
    if (option.waivedCommission !== undefined) {
      text(p, t('proposal.waived'), M + 16, y, 9, regular, CW * .55);
      const previous = safe(`${money(option.waivedCommission, option.currency)} (15%)`);
      const size = 9, width = regular.widthOfTextAtSize(previous, size), x = W - M - 16 - width;
      text(p, previous, x, y, size, regular, width, muted);
      p.drawLine({ start: { x, y: H - y - 5 }, end: { x: x + width, y: H - y - 5 }, thickness: .8, color: muted });
      y += 14; right(p, `${money(0, option.currency)} (0%)`, y, 9, bold); y += 18;
    }
    text(p, t('proposal.tenantTotal'), M + 16, y + 7, 11, bold, CW * .46);
    right(p, money(option.total, option.currency), y + 3, 21, bold);
    return top + height;
  }

  if (proposal.options.length > 1) {
    let summary = page(t('proposal.overview'));
    for (let i = 0; i < proposal.options.length; i++) {
      const option = proposal.options[i];
      if (summary.top + 103 > 710) summary = page(t('proposal.overview'));
      const { p, top } = summary;
      photo(p, images.get(option.houses[0].propertyId), M, top, 112);
      text(p, t('proposal.option', { number: i + 1 }), M + 127, top, 9, bold, CW - 127, muted);
      text(p, option.title, M + 127, top + 16, 16, heading, CW - 127, ink, 1);
      const included = option.houses.length > 1 ? `${option.houses.map(h => h.name).join(' + ')} · ${t('capacityShort', { guests: option.capacity })}` : option.houses[0].details;
      text(p, included, M + 127, top + 38, 9, regular, CW - 127, muted, 1);
      text(p, money(option.total, option.currency), M + 127, top + 56, 15, bold, CW - 127);
      rule(p, top + 89); summary.top += 104;
    }
    text(summary.p, t('proposal.allOptions'), M, summary.top, 9, regular, CW, muted, 2);
  }
  for (let i = 0; i < proposal.options.length; i++) {
    const option = proposal.options[i];
    const title = `${t('proposal.option', { number: i + 1 })} · ${option.title}`;
    let { p, top } = page(title);
    if (option.demo) top = text(p, t('demo'), M, top, 10, bold) + 10;
    const columns = option.houses.length === 1 ? 1 : 2;
    const cell = (CW - (columns - 1) * 20) / columns;
    const imageWidth = option.houses.length >= 3 ? 160 : columns === 1 ? 440 : cell;
    const rowHeight = imageWidth * 9 / 16 + (columns === 1 ? 43 : 52);
    option.houses.forEach((house, j) => {
      const x = M + (j % columns) * (cell + 20), y = top + Math.floor(j / columns) * rowHeight;
      photo(p, images.get(house.propertyId), columns === 1 ? x + (cell - imageWidth) / 2 : x, y, imageWidth);
      const captionTop = y + imageWidth * 9 / 16 + 8;
      if (columns > 1) text(p, house.name, x, captionTop, 12, bold, cell, ink, 1);
      text(p, house.details, x, captionTop + (columns > 1 ? 18 : 0), 9, regular, cell, muted, 2);
    });
    top += Math.ceil(option.houses.length / columns) * rowHeight + 4;
    const priceHeight = 80 + option.discounts.length * 17 + (option.petFee ? 17 : 0) + (option.waivedCommission !== undefined ? 31 : 0);
    const notesHeight = 75 + (option.houses.length > 1 ? 25 : 0) + (proposal.search.infants ? 22 : 0);
    if (top + priceHeight + notesHeight > 745) ({ p, top } = page(title));
    if (option.houses.length > 1) top = text(p, t('proposal.priceForAll', { count: option.houses.length }), M, top, 11, bold) + 10;
    top = prices(p, option, top) + 18;
    top = text(p, t('proposal.area'), M, top, 10, bold) + 5;
    for (const area of new Set(option.houses.map(h => h.area))) top = text(p, area, M, top, 10, regular) + 2;
    const locationNote = option.houses[0].locationNote;
    top = text(p, locationNote, M, top + 2, 8, regular, CW, muted, 2) + 5;
    if (proposal.search.infants) text(p, t('proposal.infantsNote'), M, top, 8, regular, CW, muted, 2);
  }
  const shown = new Set<string>();
  for (const house of proposal.options.flatMap(option => option.houses)) {
    const id = house.propertyId;
    const rooms = assets.rooms.get(id);
    if (!rooms?.length || shown.has(id)) continue;
    shown.add(id);
    const { p, top } = page(t('gallery.label', { house: house.name }), false);
    const captions = interiors(id);
    const cell = (CW - 24) / 3;
    for (const [i, bytes] of rooms.entries()) {
      const image = await pdf.embedJpg(bytes);
      const width = i === 0 ? CW : cell;
      const height = width * image.height / image.width;
      const x = i === 0 ? M : M + (i - 1) * (cell + 12);
      const y = i === 0 ? top : top + CW * 9 / 16 + 40;
      p.drawImage(image, { x, y: H - y - height, width, height });
      text(p, t(`gallery.${captions[i].caption}`), x, y + height + 7, 10, regular, width, muted, 2);
    }
  }
  if (gallery.length) {
    const { p, top } = page(t('proposal.photos'), false);
    const start = text(p, t('proposal.photosNote'), M, top, 10, regular, CW, muted, 2) + 16;
    const width = (CW - 18) / 2, row = width * 9 / 16 + 35;
    gallery.forEach((image, i) => {
      const x = M + i % 2 * (width + 18), y = start + Math.floor(i / 2) * row;
      photo(p, image, x, y, width);
      text(p, t(`gallery.${surroundings[i].caption}`), x, y + width * 9 / 16 + 8, 9, regular, width, muted, 2);
    });
  }
  for (const [index, p] of pdf.getPages().entries()) {
    rule(p, 761);
    text(p, t('proposal.validity'), M, 771, 8, regular, CW, muted, 2);
    if (contact) text(p, contact, M, 794, 8, regular, CW, ink, 2);
    text(p, t('proposal.page', { page: index + 1, total: pdf.getPageCount() }), W - M - 90, 818, 8, regular, 90, muted);
  }
  // No application branding, property IDs, original image metadata or links.
  pdf.setTitle(safe(t('proposal.title')));
  pdf.setAuthor(safe(proposal.agency));
  pdf.setCreator(''); pdf.setProducer(''); pdf.setSubject(''); pdf.setKeywords([]);
  return pdf.save();
}
