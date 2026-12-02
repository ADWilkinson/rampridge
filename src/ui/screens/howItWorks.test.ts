import { describe, expect, it } from "vitest";
import { BUY_STEP_TEXT } from "@/ui/interfaces/info/steps";
import { HOW_IT_WORKS_STEPS } from "./howItWorksText";

const text = HOW_IT_WORKS_STEPS.map((s) => `${s.title} ${s.body}`).join(" ");

describe("title screen How it works", () => {
  it("says proving a buy needs the Peer extension on a computer within 6 hours, as the in-game guide does", () => {
    const inGame = BUY_STEP_TEXT.find((s) => s.lead === "Prove it privately.");
    expect(inGame).toBeDefined();
    expect(HOW_IT_WORKS_STEPS[2]!.body).toBe(inGame!.body);
    expect(text).toMatch(/Chrome or Brave on a computer/);
    expect(text).toMatch(/within 6 hours/);
  });

  it("explains where buyers see the quote’s fees and net amount", () => {
    expect(text).toContain("Before you reserve an offer, the Exchange shows its fees and the USDC you’ll receive.");
    expect(BUY_STEP_TEXT.map((s) => s.body).join(" ")).toContain("Before you reserve an offer, the Exchange shows its fees and the USDC you’ll receive.");
  });
});
