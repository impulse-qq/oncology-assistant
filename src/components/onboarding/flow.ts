import { defineStepper } from "@stepperize/react";

/** First-run wizard steps (Raycast-style linear flow). */
export const onboardingFlow = defineStepper([
	{ id: "welcome" },
	{ id: "theme" },
	{ id: "vault" },
]);

export type OnboardingStepId =
	| (typeof onboardingFlow.steps)[number]["id"]
	| "layout"
	| "translate";
