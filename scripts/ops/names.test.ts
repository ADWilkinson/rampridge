import { describe, expect, it } from "vitest";
import { MemoryDb } from "../../api/_lib/memoryDb";
import { claimRequestedName } from "../../api/_lib/names";
// @ts-expect-error -- plain ESM helper without type declarations
import * as lib from "./_lib.mjs";

const nameClaims = (lib as { nameClaims: (names: Record<string, unknown>, skeletons: Record<string, unknown>, isHeldBy: (owner: unknown) => boolean) => string[] }).nameClaims;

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

  it("finds a look-alike claim left behind by an earlier removal", async () => {
    const db = new MemoryDb();
    await claimRequestedName(db, REMOVED, "Wilkinson", null);
    await db.transaction("names/wilkinson", () => null);
    const profiles: Record<string, unknown> = { "p-other": {} };
    expect(await release(db, (owner) => typeof owner !== "string" || !profiles[owner])).toEqual(["nameSkeletons/wllklnson"]);
  });
});
