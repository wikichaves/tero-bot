"use client";
import { useMemo, useState } from "react";
import { quoteStay, type SeasonalRates } from "@/lib/inmobiliaria/pricing";
type Property = { id: string; name: string; country: string };
type Props = { properties: Property[]; rates: SeasonalRates; initialCheckIn?: string; initialCheckOut?: string; initialGuests?: string; initialCommission?: string };
// Until capacity is modeled in the properties table, these are the currently operated homes' real capacities.
const CAPACITY_PER_HOME = 8;
export function InmobiliariaQuote({ properties, rates, initialCheckIn = "", initialCheckOut = "", initialGuests = "1", initialCommission = "15.5" }: Props) {
 const [checkIn,setCheckIn]=useState(initialCheckIn); const [checkOut,setCheckOut]=useState(initialCheckOut); const [guests,setGuests]=useState(initialGuests); const [commission,setCommission]=useState(initialCommission);
 const sync=(ci:string,co:string,g:string)=>{ const p=new URLSearchParams(); if(ci)p.set("arrival",ci); if(co)p.set("departure",co); if(g)p.set("guests",g); if(commission)p.set("commission",commission); window.history.replaceState(null,"",`${window.location.pathname}${p.toString()?`?${p}`:""}`); };
 const update=(ci:string,co:string,g:string,c=commission)=>{setCheckIn(ci);setCheckOut(co);setGuests(g);setCommission(c);sync(ci,co,g,c)};
 const quote=useMemo(()=>{if(!checkIn||!checkOut)return null;try{return quoteStay(checkIn,checkOut,rates,Math.min(100,Math.max(0,Number(commission)||15.5))/100)}catch{return null}},[checkIn,checkOut,rates]);
 const count=Math.max(1,Math.ceil(Number(guests)/CAPACITY_PER_HOME)); const money=(n:number)=>new Intl.NumberFormat("es-UY",{style:"currency",currency:"USD"}).format(n);
 return <section className="max-w-xl space-y-5 rounded-xl border p-5"><div className="flex items-end gap-3"><label className="block flex-1 text-sm">Check-in<input className="mt-1 h-10 w-full rounded-md border bg-background px-3" type="date" value={checkIn} onChange={e=>update(e.target.value,checkOut,guests)} /></label><label className="block flex-1 text-sm">Check-out<input className="mt-1 h-10 w-full rounded-md border bg-background px-3" type="date" value={checkOut} onChange={e=>update(checkIn,e.target.value,guests)} /></label><button type="button" className="h-10 rounded-md border px-3 text-sm" onClick={()=>update("","",guests)}>Limpiar fechas</button></div>
 <label className="block text-sm">Comisión (%)<input className="mt-1 h-10 w-full rounded-md border bg-background px-3" type="number" min="0" max="100" step="0.1" value={commission} onChange={e=>update(checkIn,checkOut,guests,e.target.value)} /></label>
 <label className="block text-sm">Adultos<select className="mt-1 h-10 w-full rounded-md border bg-background px-3" value={guests} onChange={e=>update(checkIn,checkOut,e.target.value)}>{Array.from({length:32},(_,i)=>i+1).map(n=><option key={n}>{n}</option>)}</select></label>
 <div className="rounded-lg border p-3 text-sm"><p className="font-medium">{Number(guests)<=CAPACITY_PER_HOME?"Opción para una casa":"Requerimiento de múltiples casas"}</p><p>Capacidad por casa: {CAPACITY_PER_HOME} adultos · {count} casa(s)</p><p>1 planta: más amplia, ideal para familias con hijos pequeños.</p><p>2 plantas: mejores vistas.</p></div>
 {quote&&<div className="space-y-2 rounded-lg bg-muted p-4 text-sm"><p>{quote.nights} noches · {guests} adulto(s)</p><p className="text-lg font-semibold">Total final (comisión incluida): {money(quote.guestTotal)}</p><p>Comisión agencia (15,5%): {money(quote.agencyCommission)}</p><p>Propietarios (84,5%): {money(quote.ownerNet)}</p></div>}</section>
}
