import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export async function getThumbnailVersions() {
  const versions = new Map<string, string>();
  const bucket = createAdminClient().storage.from("property-thumbnails");
  for (let offset = 0; ; offset += 100) {
    const { data: files } = await bucket.list("", { limit: 100, offset });
    if (!files) break;
    for (const file of files) {
      if (file.updated_at) versions.set(file.name, file.updated_at);
    }
    if (files.length < 100) break;
  }
  return versions;
}
