/** The main bake's cache (../lib/cache.ts) plus the identity-kit loader only the actor bake needs. */
import { ConfigType } from "../vendor/rs-map-viewer/src/rs/cache/ConfigType";
import { IndexType } from "../vendor/rs-map-viewer/src/rs/cache/IndexType";
import { ArchiveTypeLoader } from "../vendor/rs-map-viewer/src/rs/config/TypeLoader";
import { IdkType } from "../vendor/rs-map-viewer/src/rs/config/idktype/IdkType";
import { openCache as openBakeCache } from "../lib/cache";

export async function openCache() {
  const cache = await openBakeCache();
  const kits = cache.system.getIndex(IndexType.DAT2.configs).getArchive(ConfigType.DAT2.identkits);
  return { ...cache, idkLoader: new ArchiveTypeLoader(IdkType, cache.info, kits) };
}
