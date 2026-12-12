type GroupHouse = {
  id: string; maxGuests: number; currency: string; demo: boolean;
  petAllowed: boolean; nights?: number;
};

// Recommend the fewest compatible houses that fit the party (up to four).
export function accommodationGroups<T extends GroupHouse>(houses: T[], guests: number, pet = false): T[][] {
  if (!Number.isInteger(guests) || guests < 1 || guests > 16) return [];
  for (let size = 1; size <= Math.min(4, houses.length); size++) {
    const groups: T[][] = [];
    function visit(start: number, chosen: T[], capacity: number) {
      if (chosen.length === size) {
        if (capacity >= guests && (!pet || chosen.some(h => h.petAllowed))) groups.push([...chosen]);
        return;
      }
      for (let i = start; i <= houses.length - (size - chosen.length); i++) {
        const house = houses[i], first = chosen[0];
        if (chosen.some(h => h.id === house.id) || (first &&
          (first.currency !== house.currency || first.demo !== house.demo || first.nights !== house.nights))) continue;
        chosen.push(house);
        visit(i + 1, chosen, capacity + house.maxGuests);
        chosen.pop();
      }
    }
    visit(0, [], 0);
    if (groups.length) return groups;
  }
  return [];
}
