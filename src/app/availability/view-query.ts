export type AvailabilityParams = Record<string, string | string[] | undefined>;
export type AvailabilityView = 'search' | 'compare' | 'calendar';

export function availabilityView(params: AvailabilityParams): AvailabilityView {
  return params.view === 'compare' || params.view === 'calendar' ? params.view : 'search';
}

export function availabilityViewUrl(params: AvailabilityParams, view: AvailabilityView) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.set(key, value);
  }
  query.set('view', view);
  // The operational views keep their viewport, never the quote's filters.
  const from = availabilityView(params);
  if (view !== 'search' || from !== 'search') {
    for (const key of ['checkIn', 'checkOut', 'arrival', 'departure', 'guests', 'children', 'infants', 'pet', 'commission']) {
      query.delete(key);
    }
  }
  if (view !== 'calendar' || from === 'search') query.delete('property');
  return `/availability?${query}`;
}
