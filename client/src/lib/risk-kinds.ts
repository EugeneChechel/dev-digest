/* risk-kinds.ts — presentation of risk kinds shared by the INTENT card and the PR brief block. */
import type { IconName } from "@devdigest/ui";
import type { IntentRiskKind } from "@devdigest/shared";

/** Icon shown for a risk, by risk kind. */
export const RISK_ICON: Record<IntentRiskKind, IconName> = {
  auth: "Lock",
  security: "Shield",
  dependency: "Boxes",
  performance: "Zap",
  data: "Database",
  api: "Globe",
  config: "Settings",
  infra: "Cpu",
  other: "AlertTriangle",
};
