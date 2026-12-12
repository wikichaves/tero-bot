// Shared gallery manifest. PDF exports embed these files, never source URLs.
export const surroundings = [
  { src: '/casa-bosque/gallery/native-trees.webp', caption: 'nativeTrees' },
  { src: '/casa-bosque/gallery/garden-flowers.webp', caption: 'flowers' },
  { src: '/casa-bosque/gallery/playground.webp', caption: 'playground' },
  { src: '/casa-bosque/gallery/sea-view.webp', caption: 'seaView' },
  { src: '/casa-bosque/gallery/garden-path.webp', caption: 'path' },
  { src: '/casa-bosque/gallery/swings.webp', caption: 'swings' },
] as const;

export const isBosqueHouse = (name: string) => /^Casa Bosque [1-4]$/.test(name.trim());

export function optionKey(option: { houses: { id: string }[] }) {
  return option.houses.map(h => h.id).sort().join('.');
}
