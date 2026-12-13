// Shared gallery manifest. PDF exports embed these files, never source URLs.
const houseNumbers = new Map([
  ['f0b44a3d-f305-4245-b3fb-d0f51a27d626', 1],
  ['34fce1d1-77d9-4d56-855c-5974ae850e6d', 2],
  ['6ce9b39c-e971-43f0-890c-73c64968b074', 3],
  ['3be4b8e8-eefb-4832-9aa1-9e0f769dd947', 4],
]);

export function bosqueCover(propertyId: string) {
  const number = houseNumbers.get(propertyId);
  return number ? `/casa-bosque/gallery/house-${number}-cover.webp` : null;
}

export function interiors(propertyId: string) {
  const number = houseNumbers.get(propertyId);
  if (!number) return [];
  return (['living', 'mainBedroom', 'twinBedroom', 'bathroom'] as const).map(caption => ({
    src: `/casa-bosque/gallery/house-${number}-${caption}.webp`, caption,
  }));
}

export const surroundings = (['nativeTrees', 'grounds', 'courtyard', 'path', 'playground', 'seaView'] as const)
  .map(caption => ({ src: `/casa-bosque/gallery/shared-${caption}.webp`, caption }));

export const isBosqueHouse = (name: string) => /^Casa Bosque [1-4]$/.test(name.trim());

export function optionKey(option: { houses: { id: string }[] }) {
  return option.houses.map(h => h.id).sort().join('.');
}

const galleries = new Map([
  ['5386f1fc-7440-45b0-a418-74086fb5f2f9', { folder: 'merced', captions: ['lounge', 'kitchen', 'mainBedroom', 'twinBedroom', 'patio', 'pool'] as const }],
  ['9a5b6978-bd41-4058-96fd-dfd954230eff', { folder: 'julio', captions: ['lounge', 'kitchen', 'mainBedroom', 'kidsRoom', 'terrace', 'grill'] as const }],
]);

export const hasPrivateGallery = (id: string) => galleries.has(id);

export function gallerySlides(id: string, name: string) {
  const gallery = galleries.get(id);
  if (gallery) return gallery.captions.map(caption => ({
    src: `/rentals/${gallery.folder}/${caption}.webp`, caption,
  }));
  return isBosqueHouse(name) || bosqueCover(id) ? [...interiors(id), ...surroundings] : [];
}
