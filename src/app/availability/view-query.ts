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
  // Carry the selected stay between the quote and the original calendar.
  const from = availabilityView(params);
  if (from === 'search' && view !== 'search') {
    for (const [source, target] of [['checkIn', 'arrival'], ['checkOut', 'departure']]) {
      if (typeof params[source] === 'string') query.set(target, params[source]);
      else query.delete(target);
    }
  } else if (from !== 'search' && view === 'search') {
    for (const [source, target] of [['arrival', 'checkIn'], ['departure', 'checkOut']]) {
      if (typeof params[source] === 'string') query.set(target, params[source]);
      else query.delete(target);
    }
  }
  if (view === 'compare') query.delete('property');
  return `/availability?${query}`;
}
