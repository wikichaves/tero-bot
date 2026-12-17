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
