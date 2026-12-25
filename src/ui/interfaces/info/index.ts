import type { InterfaceModule } from "@/ui/interfaces/context";
import { HowItWorksInterface } from "./HowItWorks";
import { IntroInterface } from "./Intro";
import { TermsInterface } from "./Terms";

export const interfaces: InterfaceModule["interfaces"] = {
  intro: IntroInterface,
  "how-it-works": HowItWorksInterface,
  terms: TermsInterface,
};
