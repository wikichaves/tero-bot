import { createAdminClient } from '@/lib/supabase/admin';
import { quote, validDate, type Season } from '@/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing } from '@/lib/inmobiliaria/options';
import SearchForm from './search-form';
export const dynamic='force-dynamic';
type RateRow={start_date:string;end_date:string;nightly_rate:number;currency:string};
type Listing={id:string;property_id:string;display_name:string;max_guests:number;floors:1|2|null;demo_only:boolean;rental_rate_seasons?:RateRow[]};
export default async function InmobiliariaPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const p=await searchParams, checkIn=typeof p.checkIn==='string'?p.checkIn:'',checkOut=typeof p.checkOut==='string'?p.checkOut:'';
 const rawGuests=Number(typeof p.guests==='string'?p.guests:1), guests=Number.isInteger(rawGuests)&&rawGuests>=1&&rawGuests<=16?rawGuests:1;
 const rawCommission=Number(typeof p.commission==='string'?p.commission:15.5), commission=Number.isFinite(rawCommission)&&rawCommission>=0&&rawCommission<=100?rawCommission:15.5;
 const valid=validDate(checkIn)&&validDate(checkOut)&&checkIn<checkOut; let options=null; let error:string|undefined; let warning=0;
 if(valid) try { const db=createAdminClient(); const [{data,error:le},{data:booked,error:be}]=await Promise.all([db.from('rental_listings').select('id,property_id,display_name,max_guests,floors,demo_only,rental_rate_seasons(start_date,end_date,nightly_rate,currency)').eq('active',true),db.from('reservations').select('property_id').neq('status','cancelled').lt('check_in',checkOut).gt('check_out',checkIn)]); if(le||be)throw new Error('No se pudo consultar disponibilidad. Intentá de nuevo.'); const busy=new Set((booked??[]).map((x:{property_id:string})=>x.property_id)); const priced:QuotedListing[]=[]; for(const l of (data??[]) as Listing[]){if(busy.has(l.property_id))continue;try{const seasons=l.rental_rate_seasons??[];const currencies=new Set(seasons.map(s=>s.currency));if(currencies.size!==1)throw new Error('currency');const q=quote({checkIn,checkOut},seasons.map((s):Season=>({start:s.start_date,end:s.end_date,nightlyRate:Number(s.nightly_rate),currency:s.currency})),commission/100);priced.push({...l,currency:seasons[0].currency,quote:q});}catch{warning++;}} options=rentalOptions(priced,guests);
 } catch(e){error=e instanceof Error?e.message:'No se pudo consultar disponibilidad. Intentá de nuevo.'; options=null;}
 return <main className="mx-auto max-w-5xl px-6 py-16"><p className="text-sm uppercase tracking-widest text-muted-foreground">Alquiler para inmobiliarias</p><h1 className="mt-3 text-4xl font-semibold">Cotizá tu estadía</h1><p className="mt-3 text-muted-foreground">Elegí fechas, huéspedes y la comisión de la agencia para compartir una cotización.</p><SearchForm key={`${checkIn}-${checkOut}-${guests}-${commission}`} initial={{checkIn,checkOut,guests,commission}} results={options} error={error} warning={warning}/></main>;
}
