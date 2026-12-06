import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { OnboardingReason, OnboardingTourStatus } from "@devdigest/shared";
import { orderedReasons } from "../../helpers";

const STATUS_ICON = { full: "Check", partial: "AlertTriangle", skeleton: "Info" } as const;

/** Status badge (icon + text) and one text line per reason; `children` is the single recovery action. */
export function TourStatus({
  status,
  reasons,
  provider,
  indexed,
  total,
  children,
}: {
  status: OnboardingTourStatus;
  reasons: readonly OnboardingReason[];
  provider: string;
  indexed: number;
  total: number;
  children?: React.ReactNode;
}) {
  const t = useTranslations("onboarding");
  const list = orderedReasons(reasons);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Badge icon={STATUS_ICON[status]}>{t(`status.${status}`)}</Badge>
        {children}
      </div>
      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-text-secondary">
          {list.map((r) => (
            <li key={r} className="flex items-start gap-2">
              <Icon.Info size={13} />
              <span>{t(`reason.${r}`, { provider, indexed, total })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
