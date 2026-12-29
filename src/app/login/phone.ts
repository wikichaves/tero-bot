// Only expand local numbers for sign-in. Keep international inputs unchanged.
export function expandLoginPhone(input: string): string {
  const digits = input.replace(/[\s().-]/g, "");
  const local = /^\+?(?:(?:00)?598)?0?([249]\d{7})$/.exec(digits);
  return local ? "+598" + local[1] : input;
}
