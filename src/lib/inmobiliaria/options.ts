import type { Quote } from './pricing';
export type QuotedListing = { id:string; property_id:string; display_name:string; max_guests:number; floors:1|2|null; demo_only:boolean; currency:string; quote:Quote };
export type RentalOption = { houses: QuotedListing[]; total:number; agencyCommission:number; ownerNet:number };
const cents=(n:number)=>Math.round(n*100)/100;
export function rentalOptions(listings: QuotedListing[], guests:number): RentalOption[] {
 if(!Number.isInteger(guests)||guests<1||guests>16)return [];
 const fit=listings.filter(l=>l.max_guests>=guests);
 if(fit.length)return fit.map(h=>({houses:[h],total:cents(h.quote.total),agencyCommission:cents(h.quote.agencyCommission),ownerNet:cents(h.quote.ownerNet)}));
 const out:RentalOption[]=[];
 for(let i=0;i<listings.length;i++)for(let j=i+1;j<listings.length;j++){const a=listings[i],b=listings[j];if(a.property_id===b.property_id||a.currency!==b.currency||a.demo_only!==b.demo_only||a.max_guests+b.max_guests<guests)continue;const total=cents(a.quote.total+b.quote.total), commission=cents(a.quote.agencyCommission+b.quote.agencyCommission);out.push({houses:[a,b],total,agencyCommission:commission,ownerNet:cents(total-commission)});} return out;
}
