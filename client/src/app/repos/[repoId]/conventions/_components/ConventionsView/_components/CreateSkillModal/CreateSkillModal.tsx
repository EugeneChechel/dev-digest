/* CreateSkillModal — merges the chosen accepted candidates into one editable skill (SPEC-20).
   Off by default; the body is built client-side (no model call) and fully editable. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, TextInput, Toggle } from "@devdigest/ui";
import type { ConventionCandidate, Skill, SkillType } from "@devdigest/shared";
import { SKILL_TYPES } from "@/components/skill-type-badge";
import { ApiError } from "@/lib/api";
import { useCreateConventionSkill } from "@/lib/hooks/conventions";
import { useSkills } from "@/lib/hooks/skills";
import { SKILL_DESCRIPTION_MAX } from "@/lib/skill-limits";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { DEFAULT_SKILL_NAME, DEFAULT_SKILL_TYPE } from "./constants";
import { approxTokens, buildDefaultBody, canCreate, createErrorKey, initialChecked, isSlug, nameExists, sameSet } from "./helpers";

interface Props {
  repoId: string;
  fullName: string;
  /** Every accepted candidate of the repo (pending and rejected are never listed). */
  accepted: ConventionCandidate[];
  onClose: () => void;
  onCreated: (skill: Skill) => void;
  /** Called when the modal closes, to put focus back on the "Create skill" button. */
  onReturnFocus?: () => void;
}

const FIELD =
  "w-full rounded-md border border-border-strong bg-bg-elevated px-3 py-2 text-sm text-text-primary";

export function CreateSkillModal({ repoId, fullName, accepted, onClose, onCreated, onReturnFocus }: Props) {
  const t = useTranslations("conventions");
  const ts = useTranslations("skills");
  const create = useCreateConventionSkill(repoId);
  const skills = useSkills();
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const submitting = React.useRef(false);

  const [initial] = React.useState<Set<string>>(() => initialChecked(accepted));
  const [checked, setChecked] = React.useState<Set<string>>(initial);
  const [name, setName] = React.useState(DEFAULT_SKILL_NAME);
  const [description, setDescription] = React.useState<string | null>(null);
  const [type, setType] = React.useState<SkillType>(DEFAULT_SKILL_TYPE);
  const [enabled, setEnabled] = React.useState(false);
  // null = the body follows the checked candidates; a string = the user edited it.
  const [bodyOverride, setBodyOverride] = React.useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const checkedCandidates = accepted.filter((c) => checked.has(c.id));
  const defaultDescription = t("modal.descriptionDefault", { count: checkedCandidates.length, repo: fullName });
  const descriptionValue = description ?? defaultDescription;
  const defaultBody = buildDefaultBody(
    name.trim() || DEFAULT_SKILL_NAME,
    { intro: t("modal.bodyIntro"), detectedIn: t("modal.detectedIn") },
    checkedCandidates,
  );
  const body = bodyOverride ?? defaultBody;

  const dirty =
    name !== DEFAULT_SKILL_NAME || description !== null || type !== DEFAULT_SKILL_TYPE || enabled || bodyOverride !== null || !sameSet(checked, initial);

  const requestClose = () => {
    if (create.isPending) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  useFocusTrap(anchorRef, onReturnFocus, requestClose);

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (submitting.current) return;
    if (!canCreate({ name: name.trim(), description: descriptionValue, body, checkedCount: checked.size, pending: create.isPending })) return;
    submitting.current = true;
    setError(null);
    try {
      const skill = await create.mutateAsync({
        name: name.trim(),
        description: descriptionValue.trim(),
        type,
        body,
        enabled,
        candidate_ids: checkedCandidates.map((c) => c.id),
      });
      onCreated(skill);
    } catch (err) {
      setError(t(createErrorKey(err instanceof ApiError ? err.code : null, err instanceof ApiError ? err.status : undefined) as never));
    } finally {
      submitting.current = false;
    }
  };

  const trimmedName = name.trim();
  const slugError = trimmedName.length > 0 && !isSlug(trimmedName) ? t("modal.slugError") : !trimmedName ? t("modal.slugError") : null;
  const duplicate = nameExists(trimmedName, skills.data);
  const enabledSubmit = canCreate({ name: trimmedName, description: descriptionValue, body, checkedCount: checked.size, pending: create.isPending });

  const footer = confirmDiscard ? (
    <div role="alertdialog" aria-label={t("modal.unsavedPrompt")} className="flex items-center gap-2">
      <span className="text-sm text-text-primary">{t("modal.unsavedPrompt")}</span>
      <div className="ml-auto flex gap-2">
        <Button kind="secondary" size="sm" onClick={() => setConfirmDiscard(false)}>
          {t("modal.keepEditing")}
        </Button>
        <Button kind="danger" size="sm" onClick={onClose}>
          {t("modal.discard")}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex items-center gap-2">
      <div className="ml-auto flex gap-2">
        <Button kind="secondary" size="sm" onClick={requestClose}>
          {t("modal.cancel")}
        </Button>
        <Button kind="primary" size="sm" icon="Check" disabled={!enabledSubmit} loading={create.isPending} onClick={() => void submit()}>
          {create.isPending ? t("modal.creating") : t("modal.create")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      width={820}
      title={t("modal.title")}
      subtitle={t("modal.subtitle", { count: accepted.length, repo: fullName })}
      onClose={requestClose}
      footer={footer}
    >
      <div ref={anchorRef} className="flex flex-col gap-4 p-6">
        {error && (
          <div role="alert" className="rounded-md border border-crit bg-crit-bg px-3 py-2 text-sm text-crit">
            {error}
          </div>
        )}

        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
          <legend className="mb-1 text-xs font-semibold uppercase text-text-muted">{t("modal.candidates")}</legend>
          <ul className="m-0 flex max-h-48 list-none flex-col gap-1 overflow-auto rounded-md border border-border p-2">
            {accepted.map((c) => (
              <li key={c.id}>
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input type="checkbox" checked={checked.has(c.id)} onChange={() => toggle(c.id)} className="mt-1" />
                  <span className="min-w-0 flex-1 break-words">{c.rule}</span>
                  {c.skill && (
                    <span className="whitespace-nowrap text-xs text-text-muted">
                      {t("modal.candidateInSkill", { name: c.skill.name })}
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <FormField label={t("modal.nameLabel")} required>
          <TextInput mono aria-label={t("modal.nameLabel")} aria-invalid={!!slugError} value={name} onChange={setName} />
          {slugError && (
            <div role="alert" className="mt-2 text-xs text-crit">
              {slugError}
            </div>
          )}
          {!slugError && duplicate && (
            <div role="status" className="mt-2 text-xs text-warn">
              {t("modal.nameExists", { name: trimmedName })}
            </div>
          )}
        </FormField>

        <FormField label={t("modal.descriptionLabel")} required>
          <textarea
            aria-label={t("modal.descriptionLabel")}
            rows={2}
            maxLength={SKILL_DESCRIPTION_MAX}
            className={FIELD}
            value={descriptionValue}
            onChange={(e) => setDescription(e.target.value)}
          />
        </FormField>

        <FormField label={t("modal.typeLabel")}>
          <select
            aria-label={t("modal.typeLabel")}
            className={FIELD}
            value={type}
            onChange={(e) => setType(e.target.value as SkillType)}
          >
            {SKILL_TYPES.map((s) => (
              <option key={s} value={s}>
                {ts(`type.${s}`)}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={t("modal.enabledLabel")}>
          <p id="conventions-enabled-hint" className="m-0 mb-2 text-xs text-text-muted">
            {t("modal.enabledHint")}
          </p>
          <label className="inline-flex items-center gap-2 text-sm text-text-primary">
            <Toggle on={enabled} onChange={setEnabled} />
            <span className="sr-only">{t("modal.enabledLabel")}</span>
          </label>
        </FormField>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono font-semibold text-text-primary">{t("modal.bodyFile", { name: trimmedName || DEFAULT_SKILL_NAME })}</span>
            <span className="rounded-md bg-bg-hover px-2 py-0.5 text-text-muted">{t("modal.unsaved")}</span>
            <span className="ml-auto text-text-muted">{t("modal.tokens", { count: approxTokens(body) })}</span>
          </div>
          <textarea
            aria-label={t("modal.bodyLabel")}
            rows={12}
            className={`${FIELD} font-mono`}
            value={body}
            onChange={(e) => setBodyOverride(e.target.value)}
          />
          {bodyOverride !== null && (
            <div className="text-xs text-text-secondary">
              {t("modal.bodyEdited")}
              <button
                type="button"
                className="text-accent-text underline"
                onClick={() => setBodyOverride(null)}
              >
                {t("modal.regenerate")}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
