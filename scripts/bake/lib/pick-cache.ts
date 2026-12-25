import { type CacheInfo, getLatestCache } from "../vendor/rs-map-viewer/src/rs/cache/CacheInfo";

/**
 * The cache to bake from: the registered one `name` names, else the newest.
 * setup.ts sets RAMPRIDGE_OSRS_CACHE to the cache production was baked from,
 * so a newer one on disk does not replace it.
 */
export function pickCache(infos: CacheInfo[], name: string | undefined = process.env.RAMPRIDGE_OSRS_CACHE): CacheInfo {
  const info = name ? infos.find((c) => c.name === name) : getLatestCache(infos.filter((c) => c.game === "oldschool"));
  if (!info) throw new Error(name ? `caches.json does not list the cache ${name}` : "caches.json lists no Old School caches");
  return info;
}
