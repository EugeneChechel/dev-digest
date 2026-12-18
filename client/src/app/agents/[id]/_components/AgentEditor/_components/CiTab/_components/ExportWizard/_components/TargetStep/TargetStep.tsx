/* TargetStep — pick the repository and the CI target (only GitHub Actions is available). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { TARGETS } from "../../constants";

interface Props {
  repos: string[];
  repo: string;
  onRepo: (repo: string) => void;
}

export function TargetStep({ repos, repo, onRepo }: Props) {
  const t = useTranslations("ci");
  return (
    <div className="flex flex-col gap-5">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium text-text-primary">{t("exportWizard.target.repoLabel")}</legend>
        <p className="m-0 text-xs text-text-secondary">{t("exportWizard.target.repoHint")}</p>
        {repos.length === 0 ? (
          <p className="m-0 text-sm text-text-secondary">
            {t("exportWizard.target.noRepos")}{" "}
            <Link href="/" className="text-accent-text hover:underline">
              {t("exportWizard.target.addRepo")}
            </Link>
          </p>
        ) : (
          repos.map((name) => (
            <label key={name} className="flex cursor-pointer items-center gap-2 text-sm text-text-primary">
              <input type="radio" name="ci-repo" value={name} checked={repo === name} onChange={() => onRepo(name)} />
              <span className="font-mono">{name}</span>
            </label>
          ))
        )}
      </fieldset>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium text-text-primary">{t("exportWizard.target.targetLabel")}</legend>
        {TARGETS.map((target) => (
          <label
            key={target.key}
            className={`flex items-start gap-2 rounded-lg border border-border p-3 text-sm ${
              target.enabled ? "cursor-pointer bg-bg-elevated" : "cursor-not-allowed opacity-60"
            }`}
          >
            <input type="radio" name="ci-target" value={target.key} checked={target.enabled} disabled={!target.enabled} readOnly />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-text-primary">
                {t(`exportWizard.target.${target.key}`)}
                {target.enabled ? (
                  <span className="ml-2 text-xs font-normal text-ok">{t("exportWizard.target.recommended")}</span>
                ) : (
                  <span className="ml-2 text-xs font-normal text-text-muted">{t("exportWizard.target.comingSoon")}</span>
                )}
              </span>
              <span className="text-xs text-text-secondary">{t(`exportWizard.target.${target.key}Desc`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
