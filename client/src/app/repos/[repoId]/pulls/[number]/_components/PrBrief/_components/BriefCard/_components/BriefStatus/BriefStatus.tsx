"use client";

import React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { BriefInput, BriefMetadata } from "@devdigest/shared";
import { droppedTotal, missingInputRows } from "../../helpers";

/** "Generated without", model/cost/time line, trimmed and removed notes of a stored brief. */
export function BriefStatus({ inputs, metadata }: { inputs: BriefInput[]; metadata: BriefMetadata }) {
  const t = useTranslations("brief.card");
  const format = useFormatter();
  const missing = missingInputRows(inputs);
  const removed = droppedTotal(metadata);
  const cost =
    metadata.cost_usd == null
      ? t("costUnknown")
      : format.number(metadata.cost_usd, {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        });

  return (
    <div className="flex flex-col gap-1.5 text-xs text-text-muted">
      {missing.length > 0 && (
        <div>
          <span className="font-semibold">{t("generatedWithout")}</span>
          <ul className="m-0 mt-1 pl-4 list-disc flex flex-col gap-0.5">
            {missing.map((m) => {
              const key = `missing.${m.name}.${m.reason}`;
              return (
                <li key={`${m.name}:${m.reason}`}>
                  <span>
                    {t.has(key) ? t(key) : t("missing.fallback", { input: m.name, reason: m.reason })}
                  </span>
                  {m.hint && (
                    <>
                      {" — "}
                      {m.hint === "settings" ? (
                        <Link href="/settings" className="underline text-accent focus-visible:outline focus-visible:outline-2">
                          {t(`hint.${m.hint}`)}
                        </Link>
                      ) : (
                        <span>{t(`hint.${m.hint}`)}</span>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <span>
        {t("meta", {
          model: metadata.model,
          cost,
          time: format.relativeTime(new Date(metadata.generated_at)),
        })}
      </span>
      {metadata.truncated && <span>{t("trimmed")}</span>}
      {removed > 0 && <span>{t("removed", { count: removed })}</span>}
    </div>
  );
}
