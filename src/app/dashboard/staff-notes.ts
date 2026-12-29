// Filter before both search and rendering. Financial fields are never queried.
const money = /\p{Sc}|\b(?:usd|uyu|ars|eur|brl|d[oó]lares?|pesos?|euros?|tarifas?|precios?|montos?|importes?|ganancias?|ingresos? netos?|comisi[oó]n|comisiones|seña|saldo|pago[s]?|pag[oó]|pagar|cobrar|cobr[oó]|factura|payout|earnings|revenue|payment|paid|price|fee|deposit)\b/iu;
const airbnbReference = /airbnb reservation:\s*H[A-Z0-9]{6,12}\b/i;

export function staffNotes(notes: string | null) {
  if (!notes) return "";
  return notes.split(/\r?\n/).map(line => line.split(/(?<=[.!?;])\s+/)
    .filter(part => !money.test(part) && !airbnbReference.test(part))
    .join(" ").trim()).filter(Boolean).join("\n");
}
