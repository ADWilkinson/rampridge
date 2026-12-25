import { describe, expect, it } from "vitest";

import { pickCache } from "./pick-cache";

const cache = (name: string, revision: number, timestamp: string) => ({ name, game: "oldschool" as const, environment: "live", revision, timestamp, size: 1 });
const PINNED = cache("osrs-241_2026-10-07", 241, "2026-10-07T10:00:00Z");
const NEWER = cache("osrs-245_2026-12-02", 245, "2026-12-02T10:00:00Z");

describe("pickCache", () => {
  it("bakes from the named cache although a newer one is on disk", () => {
    expect(pickCache([NEWER, PINNED], PINNED.name)).toEqual(PINNED);
  });

  it("bakes from the newest cache when none is named", () => {
    expect(pickCache([PINNED, NEWER], "")).toEqual(NEWER);
  });

  it("refuses a cache that is not registered", () => {
    expect(() => pickCache([NEWER], PINNED.name)).toThrow(PINNED.name);
  });
});
