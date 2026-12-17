import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { propertyThumbnailUrl } from '@/lib/properties/thumbnails';
import { bosqueCover, interiors, surroundings } from './photos';
import type { TenantProposal } from './proposal';

export type ProposalAssets = { rooms: Map<string, Uint8Array[]>; covers: Map<string, Uint8Array>; surroundings: Uint8Array[] };

async function boundedImage(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error', cache: 'no-store' });
  if (!response.ok || Number(response.headers.get('content-length')) > 8_000_000 || !response.body) throw new Error('Photo unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8_000_000) throw new Error('Photo too large');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}

// JPEG re-encoding strips EXIF/GPS and source metadata, and keeps the PDF small.
async function jpeg(bytes: Uint8Array) {
  return sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
    .resize(1280, 720, { fit: 'cover' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
}

export async function loadProposalAssets(proposal: TenantProposal): Promise<ProposalAssets> {
  const houses = [...new Map(proposal.options.flatMap(o => o.houses).map(h => [h.propertyId, h])).values()];
  const covers = new Map<string, Uint8Array>();
  // Bound concurrency so multiple large photos do not inflate function memory.
  for (let i = 0; i < houses.length; i += 2) {
    await Promise.all(houses.slice(i, i + 2).map(async house => {
      const cover = bosqueCover(house.propertyId);
      if (cover) {
        covers.set(house.propertyId, await jpeg(await readFile(path.join(process.cwd(), 'public', cover))));
        return;
      }
      const url = propertyThumbnailUrl(house.propertyId);
      if (!url) throw new Error('Photos not configured');
      covers.set(house.propertyId, await jpeg(await boundedImage(url)));
    }));
  }
  const rooms = new Map<string, Uint8Array[]>();
  for (const house of houses) {
    const photos = interiors(house.propertyId);
    if (!photos.length) continue;
    const images: Uint8Array[] = [];
    for (const { src } of photos) {
      const bytes = await readFile(path.join(process.cwd(), 'public', src));
      images.push(images.length === 0 ? await jpeg(bytes) : await sharp(bytes)
        .rotate().resize(600, 660, { fit: 'cover' }).jpeg({ quality: 82 }).toBuffer());
    }
    rooms.set(house.propertyId, images);
  }
  const gallery: Uint8Array[] = [];
  if (houses.some(h => h.sharedPhotos)) {
    for (const photo of surroundings) {
      gallery.push(await jpeg(await readFile(path.join(process.cwd(), 'public', photo.src))));
    }
  }
  return { covers, rooms, surroundings: gallery };
}
