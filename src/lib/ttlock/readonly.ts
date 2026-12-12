/**
 * Internal, dependency-injected core. Application code imports ./index (server-only).
 * There is deliberately no generic request method, refresh, actuator or passcode API.
 */
import { API_ORIGIN, isCasaBosqueLock } from "./config";

export const READ_PATHS = Object.freeze([
  "/v3/key/list", "/v3/lock/detail", "/v3/gateway/listByLock",
] as const);
type ReadPath = typeof READ_PATHS[number];
type Scalar = string | number;
type SafeRow = Record<string, Scalar>;
type ErrorCode = "CONFIG" | "SCOPE" | "HTTP" | "API" | "NETWORK" | "TIMEOUT" | "RESPONSE" | "PAGINATION";

export class TTLockReadError extends Error {
  readonly code: ErrorCode;
  readonly providerCode?: number;
  constructor(code: ErrorCode, providerCode?: number) {
    super("TTLock read failed: " + code);
    this.name = "TTLockReadError";
    this.code = code;
    this.providerCode = providerCode;
  }
}
type Options = {
  clientId: string;
  accessToken: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TTLockReadError("RESPONSE");
  return value as Record<string, unknown>;
}
function integer(value: unknown, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) throw new TTLockReadError("RESPONSE");
  return value;
}
function select(row: Record<string, unknown>, strings: readonly string[], numbers: readonly string[], codes: readonly string[] = []): SafeRow {
  const result: SafeRow = {};
  for (const key of strings) {
    if (row[key] === undefined) continue;
    if (typeof row[key] !== "string" || row[key].length > 200) throw new TTLockReadError("RESPONSE");
    result[key] = row[key];
  }
  for (const key of numbers) {
    if (row[key] === undefined) continue;
    result[key] = integer(row[key], -Number.MAX_SAFE_INTEGER);
  }
  for (const key of codes) {
    if (row[key] === undefined) continue;
    const value = row[key];
    if (typeof value === "number") result[key] = integer(value);
    else if (typeof value === "string" && /^\d{1,9}$/.test(value)) result[key] = value;
    else throw new TTLockReadError("RESPONSE");
  }
  return result;
}
function list(payload: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(payload.list) || payload.list.length > 10000) throw new TTLockReadError("RESPONSE");
  return payload.list.map(object);
}
const keyProjection = (row: Record<string, unknown>) => select(row,
  ["lockAlias"], ["lockId", "electricQuantity", "keyRight", "remoteEnable", "keyboardPwdVersion"], ["userType", "keyStatus"]);

export function createReadonlyClient(options: Options) {
  if (typeof window !== "undefined") throw new TTLockReadError("CONFIG");
  if (typeof options.clientId !== "string" || !options.clientId.trim() ||
      typeof options.accessToken !== "string" || !options.accessToken.trim()) throw new TTLockReadError("CONFIG");
  const { clientId, accessToken } = options;
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 8000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new TTLockReadError("CONFIG");

  async function request(path: ReadPath, params: Record<string, number>): Promise<Record<string, unknown>> {
    if (!(READ_PATHS as readonly string[]).includes(path)) throw new TTLockReadError("SCOPE");
    const timestamp = now();
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new TTLockReadError("CONFIG");
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) body.set(key, String(value));
    // Credentials are never caller-overridable and never appear in the URL.
    body.set("clientId", clientId);
    body.set("accessToken", accessToken);
    body.set("date", String(timestamp));
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new TTLockReadError("TIMEOUT")); }, timeoutMs);
    });
    try {
      const operation = (async () => {
        const response = await fetcher(API_ORIGIN + path, {
          method: "POST", body, redirect: "error", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        });
        if (response.status !== 200) throw new TTLockReadError("HTTP");
        let decoded: unknown;
        try { decoded = await response.json(); } catch { throw new TTLockReadError("RESPONSE"); }
        const payload = object(decoded);
        if (payload.errcode !== undefined) {
          const code = integer(payload.errcode, -Number.MAX_SAFE_INTEGER);
          if (code !== 0) throw new TTLockReadError("API", code);
        }
        return payload;
      })();
      return await Promise.race([operation, deadline]);
    } catch (error) {
      if (error instanceof TTLockReadError) throw error;
      if (controller.signal.aborted) throw new TTLockReadError("TIMEOUT");
      throw new TTLockReadError("NETWORK");
    } finally { clearTimeout(timer); }
  }

  return Object.freeze({
    async listAuthorizedLocks() {
      const locks = new Map<number, SafeRow>();
      const pageSize = 100;
      let expectedTotal: number | undefined;
      let consumed = 0;
      for (let pageNo = 1; pageNo <= 100; pageNo++) {
        const payload = await request("/v3/key/list", { pageNo, pageSize });
        const rows = list(payload);
        const total = integer(payload.total);
        if (rows.length > pageSize || (expectedTotal !== undefined && total !== expectedTotal)) throw new TTLockReadError("PAGINATION");
        expectedTotal = total;
        if (payload.pageNo !== undefined && integer(payload.pageNo, 1) !== pageNo) throw new TTLockReadError("PAGINATION");
        for (const row of rows) {
          const id = integer(row.lockId, 1);
          if (!isCasaBosqueLock(id)) continue;
          if (locks.has(id)) throw new TTLockReadError("PAGINATION");
          locks.set(id, keyProjection(row));
        }
        consumed += rows.length;
        if (consumed > total || (rows.length === 0 && consumed < total)) throw new TTLockReadError("PAGINATION");
        if (consumed === total) return { mode: "read_only" as const, physicalConnectivityVerified: false as const, locks: [...locks.values()] };
      }
      throw new TTLockReadError("PAGINATION");
    },
    async lockDetail(lockId: number) {
      if (!isCasaBosqueLock(lockId)) throw new TTLockReadError("SCOPE");
      const payload = await request("/v3/lock/detail", { lockId });
      if (payload.lockId !== lockId) throw new TTLockReadError("RESPONSE");
      return select(payload, ["lockAlias", "modelNum", "hardwareRevision", "firmwareRevision"],
        ["lockId", "keyboardPwdVersion", "electricQuantity", "timezoneRawOffset"]);
    },
    async gatewaysByLock(lockId: number) {
      if (!isCasaBosqueLock(lockId)) throw new TTLockReadError("SCOPE");
      const payload = await request("/v3/gateway/listByLock", { lockId });
      const gateways = list(payload).map(row => {
        integer(row.gatewayId, 1);
        return select(row, [], ["gatewayId", "rssi", "rssiUpdateDate"]);
      });
      return { lockId, count: gateways.length, gateways, physicalConnectivityVerified: false as const };
    },
  });
}
