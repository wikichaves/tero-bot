type SyncState = {
  last_success_at: string | null;
  source_hash: string | null;
  failed: boolean;
};

// Match the six-hour freshness contract used by the operational calendar.
// The route hashes private feed URLs; neither URLs nor hashes reach the client.
export function availabilityConfirmed(
  expectedHash: string | null,
  hasUnsupportedFeed: boolean,
  state: SyncState | undefined,
  now = Date.now(),
): boolean {
  if (!expectedHash || hasUnsupportedFeed || !state || state.failed ||
      state.source_hash !== expectedHash || !state.last_success_at) return false;
  const age = now - Date.parse(state.last_success_at);
  return Number.isFinite(age) && age >= 0 && age < 6 * 60 * 60 * 1000;
}

export function occupiedPropertyIds(
  reservations: { property_id: string }[],
  blocks: { property_id: string }[],
  imports: { property_id: string }[],
): Set<string> {
  return new Set([...reservations, ...blocks, ...imports].map(row => row.property_id));
}
