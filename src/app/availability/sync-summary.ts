export function syncSummary(states: {last: string | null; failed: boolean}[]) {
  const times = states.map(s => Date.parse(s.last ?? "")).filter(Number.isFinite);
  return {
    latest: times.length ? Math.max(...times) : null,
    incomplete: times.length !== states.length || states.some(s => s.failed),
  };
}

export function syncSucceeded(results: PromiseSettledResult<{errors: string[]}>[]) {
  return results.length > 0 &&
    results.every(result => result.status === "fulfilled" && !result.value.errors.length);
}
