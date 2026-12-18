/** Wizard steps in order; labels live under `exportWizard.steps` in the `ci` messages. */
export const WIZARD_STEPS = ["target", "preview", "configure", "install"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/**
 * Targets shown on the first step. A target is listed only once its generator exists, so
 * CircleCI, Jenkins and a generic CLI are not shown until they are implemented.
 */
export const TARGETS = ["gha"] as const;
