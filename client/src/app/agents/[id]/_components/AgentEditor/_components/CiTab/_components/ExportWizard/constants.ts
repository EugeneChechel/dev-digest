/** Wizard steps in order; labels live under `exportWizard.steps` in the `ci` messages. */
export const WIZARD_STEPS = ["target", "preview", "configure", "install"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** Targets shown on the first step; only GitHub Actions works in this version. */
export const TARGETS = [
  { key: "gha", enabled: true },
  { key: "circle", enabled: false },
  { key: "jenkins", enabled: false },
  { key: "cli", enabled: false },
] as const;
