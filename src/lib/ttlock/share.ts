import type { Code } from "./codes";

export function gateRecipient(
  code: Pick<Code, "status" | "keyboardPwdType" | "startDate" | "endDate">,
  phone: string | null | undefined,
  now: number,
) {
  if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone)) return;
  if (code.status != null && code.status !== 1) return;
  if (code.keyboardPwdType === 2) return { phone, until: null };
  if (code.keyboardPwdType === 3 && code.startDate && code.startDate > 0 &&
      code.endDate && code.startDate <= now && now < code.endDate) {
    return { phone, until: code.endDate };
  }
}

// Never include access codes or message text in browser history.
export function whatsappChat(phone: string) {
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw Error("Invalid contact");
  return "https://wa.me/" + phone.slice(1);
}

export function confirmedRecipient(
  target: string,
  results: Array<{ side: string; recipient: ReturnType<typeof gateRecipient> }>,
) {
  const expected = target === "both" ? ["Adentro", "Afuera"] : [target];
  const first = results[0]?.recipient;
  if (!first || results.length !== expected.length ||
      !expected.every(side => results.some(item => item.side === side)) ||
      !results.every(item => item.recipient?.phone === first.phone &&
        item.recipient.until === first.until)) return;
  return first;
}

// A prior verified creation (including a now revoked PIN) rules out automatic delivery.
export function firstCreation(ids: string[], history: {id: string}[]) {
  return ids.length > 0 && ids.length === history.length &&
    new Set(ids).size === ids.length && ids.every(id => history.some(row => row.id === id));
}
