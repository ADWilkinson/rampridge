import { describe, expect, it } from "vitest";
import { coinsSpriteFor } from "./sprites";

describe("coinsSpriteFor", () => {
  it("picks the coins pile the client draws for a stack", () => {
    expect(coinsSpriteFor(1)).toBe("itemCoins1");
    expect(coinsSpriteFor(4)).toBe("itemCoins4");
    expect(coinsSpriteFor(24)).toBe("itemCoins5");
    expect(coinsSpriteFor(25)).toBe("itemCoins25");
    expect(coinsSpriteFor(999)).toBe("itemCoins250");
    expect(coinsSpriteFor(9_999)).toBe("itemCoins1000");
    expect(coinsSpriteFor(1_000_000)).toBe("itemCoins10000");
    expect(coinsSpriteFor(0)).toBe("itemCoins1");
  });
});
