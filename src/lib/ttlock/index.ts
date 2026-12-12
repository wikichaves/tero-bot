import "server-only";
import { createReadonlyClient } from "./readonly";

/** Provision only server-side; no NEXT_PUBLIC vars, password or client secret needed. */
export function createTTLockReadClient() {
  return createReadonlyClient({
    clientId: process.env.TTLOCK_CLIENT_ID ?? "",
    accessToken: process.env.TTLOCK_ACCESS_TOKEN ?? "",
  });
}
export { previewReservationAccess } from "./planner";
