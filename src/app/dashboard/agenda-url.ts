export function agendaUrl(kind: string, term: string, count?: number) {
  const params = new URLSearchParams();
  if (kind !== "all") params.set("kind", kind);
  if (term) params.set("q", term);
  if (count) params.set("movements", String(count));
  return params.size ? "/dashboard?" + params : "/dashboard";
}
