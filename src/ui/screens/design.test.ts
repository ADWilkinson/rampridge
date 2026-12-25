import { describe, expect, it } from "vitest";
import type { Appearance } from "@shared/protocol";
import { OsrsCharacterFactory, provideActors } from "@/game/osrs/factory";
import { loadBakedActors } from "@/game/osrs/testing";
import type { DesignerCatalog } from "@/game/osrs/types";
import { JAW_SLOT, cycleOption, kitSlotEditable, switchBody } from "./design";

// The catalog comes from the baked actors.bin, which is not committed (it is Jagex's data): the
// tests that use it skip until `bun run setup:assets` has baked it.
const baked = await loadBakedActors();
const data = baked!;
const factory = new OsrsCharacterFactory();
if (baked) factory.attach(provideActors(baked));
const catalog = baked ? factory.designer() : null!;

/** Cache id of the kit behind a designer option. */
const kitId = (body: 0 | 1, slot: number, option: number) => data.kits[data.designer[body][slot]![option]!]!.id;
const CLEAN_FEMALE_JAW = 296;

describe.skipIf(!baked)("switchBody", () => {
  it("gives body B the clean-shaven chin and looks the designer offers", () => {
    const bearded: Appearance = { body: 0, kits: [5, 7, 3, 2, 1, 4, 1], colors: [3, 9, 2, 4, 1] };
    const female = switchBody(bearded, catalog, 1);
    expect(kitId(1, JAW_SLOT, female.kits[JAW_SLOT])).toBe(CLEAN_FEMALE_JAW);
    expect(factory.isValidAppearance(female)).toBe(true);

    expect(factory.isValidAppearance(switchBody(female, catalog, 0))).toBe(true);
  });

  it("returns the same appearance when the body does not change", () => {
    const a: Appearance = { body: 1, kits: [2, 0, 1, 1, 0, 3, 0], colors: [0, 0, 0, 0, 0] };
    expect(switchBody(a, catalog, 1)).toBe(a);
  });
});

describe("switchBody kits", () => {
  it("resets every kit to the new body's first option and keeps the colours, like the 2007 designer", () => {
    const small: DesignerCatalog = {
      kits: { 0: [[{ index: 0 }, { index: 1 }]], 1: [[{ index: 4 }, { index: 5 }]] } as unknown as DesignerCatalog["kits"],
      colors: [],
    };
    const a = switchBody({ body: 0, kits: [1, 0, 0, 0, 0, 0, 0], colors: [3, 9, 2, 4, 1] }, small, 1);
    expect(a).toEqual({ body: 1, kits: [4], colors: [3, 9, 2, 4, 1] });
  });
});

describe.skipIf(!baked)("kitSlotEditable", () => {
  it("locks body B's jaw (the 2007 designer had none) and leaves every other slot editable", () => {
    for (let slot = 0; slot < 7; slot++) {
      expect(kitSlotEditable(catalog, 0, slot)).toBe(true);
      expect(kitSlotEditable(catalog, 1, slot)).toBe(slot !== JAW_SLOT);
    }
  });
});

describe("cycleOption", () => {
  const opts = [{ index: 0 }, { index: 1 }, { index: 2 }];
  it("wraps both ways and recovers from an unknown index", () => {
    expect(cycleOption(opts, 2, 1)).toBe(0);
    expect(cycleOption(opts, 0, -1)).toBe(2);
    expect(cycleOption(opts, 9, 1)).toBe(0);
    expect(cycleOption(opts, 9, -1)).toBe(2);
    expect(cycleOption([], 4, 1)).toBe(4);
  });
});
