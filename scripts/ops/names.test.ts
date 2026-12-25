import { describe, expect, it } from "vitest";
import { MemoryDb } from "../../api/_lib/memoryDb";
import { claimRequestedName } from "../../api/_lib/names";
// @ts-expect-error -- plain ESM helper without type declarations
import * as lib from "./_lib.mjs";

type Claims = Record<string, unknown>;
type Look = { names: Claims; skeletons: Claims; profiles: Claims };
const { nameClaims, orphanClaims } = lib as {
  nameClaims: (names: Claims, skeletons: Claims, isHeldBy: (owner: unknown) => boolean) => string[];
  orphanClaims: (before: Look, after: Look) => string[];
};

const REMOVED = "p-removed";

/** Deletes the claims `isHeldBy` picks, as db-maintenance.mjs does. */
async function release(db: MemoryDb, isHeldBy: (owner: unknown) => boolean) {
  const claims = async (node: string) => (await db.get<Record<string, unknown>>(node)) ?? {};
  const paths = nameClaims(await claims("names"), await claims("nameSkeletons"), isHeldBy);
  for (const path of paths) await db.transaction(path, () => null);
  return paths;
}

describe("removing a player", () => {
  it("frees their name and every name that looks like it, and nobody else's", async () => {
    const db = new MemoryDb();
    await claimRequestedName(db, REMOVED, "Wilkinson", null);
    await claimRequestedName(db, "p-other", "Zezima", null);

    expect(await release(db, (owner) => owner === REMOVED)).toHaveLength(2);
    await expect(claimRequestedName(db, "p-new", "WiIkinson", null)).resolves.toMatchObject({ name: "WiIkinson" });
    await expect(claimRequestedName(db, "p-new", "Zezlma", null)).rejects.toThrow("looks too much like");
  });

  const look = async (db: MemoryDb, profiles: Claims): Promise<Look> => ({
    names: (await db.get<Claims>("names")) ?? {},
    skeletons: (await db.get<Claims>("nameSkeletons")) ?? {},
    profiles,
  });

  it("finds a look-alike claim left behind by an earlier removal, and leaves a player's own", async () => {
    const db = new MemoryDb();
    await claimRequestedName(db, REMOVED, "Wilkinson", null);
    await claimRequestedName(db, "p-other", "Zezima", null);
    await db.transaction("names/wilkinson", () => null);
    const now = await look(db, { "p-other": {} });
    expect(orphanClaims(now, now)).toEqual(["nameSkeletons/wllklnson"]);
  });

  it("leaves the claims of somebody who was signing up at the first look", async () => {
    const db = new MemoryDb();
    await claimRequestedName(db, "p-new", "Zezima", null);
    const before = await look(db, {});
    expect(orphanClaims(before, await look(db, { "p-new": {} }))).toEqual([]);
    // Nor any claim first seen at the second look: its profile may still be on the way.
    await claimRequestedName(db, "p-newer", "Lynx", null);
    expect(orphanClaims(before, await look(db, { "p-new": {} }))).toEqual([]);
  });
});
