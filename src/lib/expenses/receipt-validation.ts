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

export function receiptUrlForPath(path: string): string {
  return `/api/expenses/receipt?path=${encodeURIComponent(path)}`;
}

/** Only the application's own private links contain storage paths. */
export function receiptPathFromUrl(url: string | null): string | null {
  if (!url?.startsWith("/api/expenses/receipt?")) return null;
  const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
  const path = params.get("path");
  if (!path) return null;
  const web = /^web\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(path);
  const telegram = /^[0-9a-f-]+\/telegram--?\d+-\d+$/.test(path);
  return web || telegram ? path : null;
}

/** Storage info() returns V2 top-level camelCase fields, unlike list(). */
export function receiptObjectMetadata(info: {
  size?: unknown;
  contentType?: unknown;
  metadata?: { size?: unknown; mimetype?: unknown };
} | null) {
  return {
    size: Number(info?.size ?? info?.metadata?.size),
    type: String(info?.contentType ?? info?.metadata?.mimetype ?? ""),
  };
}
