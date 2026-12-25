import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- plain ESM helper without type declarations
import * as lib from "./_lib.mjs";

const { numberFlag, parseArgs } = lib as {
  numberFlag: (flags: Record<string, string | true>, name: string, fallback: number) => number;
  parseArgs: (argv: string[], booleans?: string[]) => { flags: Record<string, string | true> };
};

/** `--stale-guests` as db-maintenance.mjs reads it from a command line. */
const staleGuests = (...argv: string[]) => numberFlag(parseArgs(argv, ["apply"]).flags, "stale-guests", 30);

afterEach(() => vi.restoreAllMocks());

describe("numberFlag", () => {
  it("reads the number, or the default when the flag is absent", () => {
    expect(staleGuests("--stale-guests", "45", "--apply")).toBe(45);
    expect(staleGuests("--stale-guests=0")).toBe(0);
    expect(staleGuests("--apply")).toBe(30);
  });

  it.each([[["--stale-guests", "--apply"]], [["--stale-guests"]], [["--stale-guests=", "--apply"]], [["--stale-guests", " "]], [["--stale-guests", "soon"]], [["--stale-guests=-1"]]])(
    "stops instead of guessing: %j",
    (argv) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new Error(`exit ${code}`);
      });
      expect(() => staleGuests(...argv)).toThrow("exit 1");
    },
  );
});
