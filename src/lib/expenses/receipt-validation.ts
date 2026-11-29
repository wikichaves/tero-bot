export const RECEIPT_BUCKET = "expense-receipts";
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const RECEIPT_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
} as const;

export function validReceiptMetadata(type: string, size: number): type is keyof typeof RECEIPT_TYPES {
  return Object.hasOwn(RECEIPT_TYPES, type) && Number.isInteger(size) && size > 0 && size <= MAX_RECEIPT_BYTES;
}

export function receiptMatchesContent(type: string, bytes: Uint8Array): boolean {
  if (type === "application/pdf") return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value);
  return false;
}

export function ownsReceiptPath(path: string, profileId: string): boolean {
  return path.startsWith(`web/${profileId}/`) && /^web\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(path);
}

export function canAccessExpense(propertyId: string | null, allowedIds: string[] | null): boolean {
  return allowedIds === null || (propertyId !== null && allowedIds.includes(propertyId));
}
