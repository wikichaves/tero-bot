import { getLocale, getTranslations } from 'next-intl/server';
import { availabilityViewer } from '@/lib/availability/data';
import { getActiveCountry } from '@/lib/country';
import { proposalRequestSchema, selectProposalOptions, tenantProposal } from '@/lib/inmobiliaria/proposal';
import { loadProposalAssets } from '@/lib/inmobiliaria/proposal-assets';
import { renderProposalPdf } from '@/lib/inmobiliaria/proposal-pdf';
import { loadQuoteOptions } from '../../inmobiliaria/quote-data';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  // Route handlers do not inherit the page layout's authorization.
  const viewer = await availabilityViewer();
  const [t, locale] = await Promise.all([getTranslations('rentalQuote'), getLocale()]);
  const fail = (key: string, status: number) => Response.json({ error: t(key) }, { status, headers: { 'Cache-Control': 'private, no-store' } });
  const origin = request.headers.get('origin');
  try {
    const host = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || request.headers.get('host') || new URL(request.url).host;
    if (origin && new URL(origin).host !== host) return fail('proposal.invalid', 403);
  } catch { return fail('proposal.invalid', 403); }
  if (Number(request.headers.get('content-length')) > 20_000) return fail('proposal.invalid', 413);
  let input: unknown;
  try {
    const body = await request.text();
    if (body.length > 20_000) return fail('proposal.invalid', 413);
    input = JSON.parse(body);
  } catch { return fail('proposal.invalid', 400); }
  const parsed = proposalRequestSchema.safeParse(input);
  if (!parsed.success) return fail('proposal.invalid', 400);
  const data = parsed.data;
  const country = await getActiveCountry(viewer.ids);
  let options;
  try {
    const current = await loadQuoteOptions(data.search, viewer.ids, country);
    // Accept only complete, currently authorized options, never client prices.
    options = selectProposalOptions(current.options, data.selected);
  } catch { return fail('proposal.stale', 409); }
  const proposal = tenantProposal(options, data, t);
  let assets;
  try { assets = await loadProposalAssets(proposal); }
  catch { return fail('proposal.photosError', 503); }
  try {
    const bytes = await renderProposalPdf(proposal, assets, t, locale);
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="propuesta-${data.search.checkIn}.pdf"`,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch { return fail('proposal.error', 500); }
}
