/* EvalCaseModal — review, edit and save an eval case (SPEC-22).
   `draft`: built from a finding (scope toggle, agent picker, confirmation). `edit`: change name,
   notes and expectations of a stored case; its input stays frozen. All text is rendered as plain
   text (AC-50) and the diff is never sent back on Save (NFR-3). */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, FormField, Modal, TextInput } from "@devdigest/ui";
import type { EvalCase, EvalCaseDraft, EvalCaseScope, EvalExpectation } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { evalsTabHref, EVAL_INPUT_MAX_BYTES, EVAL_MAX_EXPECTATIONS } from "@/lib/eval";
import { useAgents } from "@/lib/hooks/agents";
import {
  useCreateEvalCase,
  useCreateManualEvalCase,
  useEvalCase,
  useEvalDraft,
  useUpdateEvalCase,
} from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { DEFAULT_SCOPE, HEAD_CHANGED_CODE, KNOWN_ERROR_CODES, NEW_EXPECTATION } from "./constants";
import {
  appendExpectation,
  bytesToKb,
  canSaveDraft,
  canSaveEdit,
  canSaveManual,
  diffFiles,
  errorGroup,
  keepIdentityOnReload,
  needsConfirm,
  removeAt,
  replaceAt,
  toInt,
  type DraftEdits,
  type ErrorGroup,
} from "./helpers";

interface BaseProps {
  onClose: () => void;
  /** Called when the modal closes, to put focus back on the control that opened it. */
  onReturnFocus?: () => void;
}
export interface DraftModalProps extends BaseProps {
  mode: "draft";
  findingId: string;
  /** PR the finding belongs to: its review list is refreshed after Save. */
  prId?: string | null;
}
export interface EditModalProps extends BaseProps {
  mode: "edit";
  evalCase: EvalCase;
}
/** Case Editor: a case written by hand from a pasted diff (incidents the agent never flagged). */
export interface ManualModalProps extends BaseProps {
  mode: "manual";
  agentId: string;
}
export type EvalCaseModalProps = DraftModalProps | EditModalProps | ManualModalProps;

const FIELD =
  "w-full rounded-md border border-border-strong bg-bg-elevated px-3 py-2 text-sm text-text-primary";
const KB = 1024;

/** Rendered in a portal: the opener can sit inside a muted card (opacity = own stacking context). */
export function EvalCaseModal(props: EvalCaseModalProps) {
  return createPortal(
    props.mode === "draft" ? (
      <DraftModal {...props} />
    ) : props.mode === "manual" ? (
      <ManualModal {...props} />
    ) : (
      <EditModal {...props} />
    ),
    document.body,
  );
}

type T = ReturnType<typeof useTranslations<"eval">>;

interface FormErrors {
  top: string | null;
  group: ErrorGroup | null;
  message: string | null;
}

/** Message of an API error: a known code gets its localized text, an unknown one the server text (plain).
    A field error (`details.field`) keeps the server text: it says which value is wrong. */
function errorText(err: unknown, t: T): string {
  if (err instanceof ApiError) {
    const field = (err.details as { field?: unknown } | undefined)?.field;
    if (field === undefined && err.code && (KNOWN_ERROR_CODES as readonly string[]).includes(err.code)) {
      return t(`errors.${err.code}` as never);
    }
    return err.message || t("errors.generic");
  }
  return t("errors.generic");
}

function toFormErrors(err: unknown, t: T): FormErrors {
  const message = errorText(err, t);
  const field = err instanceof ApiError ? (err.details as { field?: unknown } | undefined)?.field : undefined;
  const group = errorGroup(field);
  return { top: group ? null : message, group, message: group ? message : null };
}

// ---- Draft mode ----

function DraftModal({ findingId, prId, onClose, onReturnFocus }: DraftModalProps) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const submitting = React.useRef(false);

  const [scope, setScope] = React.useState<EvalCaseScope>(DEFAULT_SCOPE);
  const [edits, setEdits] = React.useState<DraftEdits>({});
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [headChanged, setHeadChanged] = React.useState(false);

  const draftQ = useEvalDraft(findingId, scope);
  const agents = useAgents();
  const create = useCreateEvalCase(prId);
  const draft: EvalCaseDraft | undefined = draftQ.data;
  const existing = useEvalCase(draft?.existing_case_id);

  const name = edits.name ?? draft?.name ?? "";
  const notes = edits.notes ?? "";
  const agentId = edits.agentId ?? draft?.agent?.id ?? "";
  const expectations: EvalExpectation[] = edits.expectations ?? (draft ? [draft.expectation] : []);
  const settled = !!draft && !draftQ.isPlaceholderData && !draftQ.isFetching;
  const tooLarge = !!draft?.too_large;

  const allowed = canSaveDraft({
    name,
    expectations,
    confirmed,
    pending: create.isPending,
    agentId,
    tooLarge,
    settled,
  });

  useFocusTrap(anchorRef, onReturnFocus, () => {
    if (!create.isPending) onClose();
  });

  const submit = async () => {
    if (submitting.current || !draft || !allowed) return;
    submitting.current = true;
    setError(null);
    setHeadChanged(false);
    try {
      await create.mutateAsync({
        agentId,
        input: {
          source_finding_id: findingId,
          scope: draft.scope,
          head_sha: draft.head_sha,
          input_sha256: draft.input_sha256,
          name: name.trim(),
          notes: notes.trim() ? notes : null,
          expectations,
          ...(needsConfirm(expectations) ? { confirm_must_not_flag: confirmed } : {}),
        },
      });
      const agentName = agents.data?.find((a) => a.id === agentId)?.name ?? draft.agent?.name ?? "";
      notify.success(t("caseModal.savedToast", { agent: agentName }), [
        { label: t("caseModal.savedToastAction"), href: evalsTabHref(agentId) },
      ]);
      onClose();
    } catch (err) {
      setError(err);
      setHeadChanged(err instanceof ApiError && err.code === HEAD_CHANGED_CODE);
    } finally {
      submitting.current = false;
    }
  };

  const reload = () => {
    setEdits(keepIdentityOnReload({ name, notes, agentId }));
    setConfirmed(false);
    setError(null);
    setHeadChanged(false);
    void draftQ.refetch();
  };

  const errors = error ? toFormErrors(error, t) : null;
  const inSet = !!draft?.existing_case_id;

  const footer = (
    <div className="flex items-center gap-2">
      <div className="ml-auto flex gap-2">
        <Button kind="secondary" size="sm" disabled={create.isPending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        {!inSet && (
          <Button
            kind="primary"
            size="sm"
            icon="Check"
            disabled={!allowed}
            loading={create.isPending}
            onClick={() => void submit()}
          >
            {create.isPending ? t("caseModal.saving") : t("caseModal.save")}
          </Button>
        )}
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (!draft && draftQ.isError) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-md border border-crit bg-crit-bg px-3 py-3 text-sm text-crit">
        <span>{draftQ.error instanceof ApiError && draftQ.error.message ? draftQ.error.message : t("caseModal.loadError")}</span>
        <Button kind="secondary" size="sm" onClick={() => void draftQ.refetch()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  } else if (!draft) {
    body = (
      <p role="status" className="m-0 text-sm text-text-secondary">
        {t("caseModal.loadingDraft")}
      </p>
    );
  } else if (inSet) {
    body = (
      <div role="status" className="flex flex-col gap-2 text-sm text-text-primary">
        <strong>{t("caseModal.alreadyInSet")}</strong>
        <span className="text-text-secondary">{t("caseModal.alreadyInSetBody")}</span>
        {existing.data && (
          <Link href={evalsTabHref(existing.data.agent_id)} className="text-accent-text underline">
            {t("caseModal.openInEvals")}
          </Link>
        )}
      </div>
    );
  } else {
    body = (
      <>
        {errors?.top && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-crit bg-crit-bg px-3 py-2 text-sm text-crit">
            <span className="break-words">{errors.top}</span>
            {headChanged && (
              <Button kind="secondary" size="sm" onClick={reload}>
                {t("caseModal.reloadDraft")}
              </Button>
            )}
          </div>
        )}

        <CaseFields
          t={t}
          name={name}
          notes={notes}
          expectations={expectations}
          errors={errors}
          listEditable={false}
          onName={(v) => setEdits((e) => ({ ...e, name: v }))}
          onNotes={(v) => setEdits((e) => ({ ...e, notes: v }))}
          onExpectations={(list) => setEdits((e) => ({ ...e, expectations: list }))}
        >
          <FormField label={t("caseModal.fields.agent")} required>
            <select
              aria-label={t("caseModal.fields.agent")}
              className={FIELD}
              value={agentId}
              disabled={agents.isLoading}
              onChange={(e) => setEdits((prev) => ({ ...prev, agentId: e.target.value }))}
            >
              <option value="">{agents.isLoading ? t("caseModal.fields.agentsLoading") : t("caseModal.fields.agentPlaceholder")}</option>
              {(agents.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {!agentId && (
              <div role="status" className="mt-2 text-xs text-text-muted">
                {t("caseModal.fields.agentRequired")}
              </div>
            )}
          </FormField>
        </CaseFields>

        <label className="flex items-center gap-2 text-sm text-text-primary">
          <input
            type="checkbox"
            checked={scope === "pr"}
            onChange={(e) => setScope(e.target.checked ? "pr" : "file")}
          />
          <span>{t("caseModal.fields.scope")}</span>
          <span className="text-xs text-text-muted">
            {scope === "pr" ? t("caseModal.fields.scopePr") : t("caseModal.fields.scopeHintFile")}
          </span>
        </label>

        {!draft.location_in_diff && (
          <div role="status" className="rounded-md border border-warn bg-warn-bg px-3 py-2 text-sm text-warn">
            {t("caseModal.locationNotInDiff")}
          </div>
        )}

        {tooLarge && (
          <div role="alert" className="rounded-md border border-crit bg-crit-bg px-3 py-2 text-sm text-crit">
            {t("caseModal.tooLarge", {
              size: format.number(bytesToKb(draft.input_bytes), { maximumFractionDigits: 1 }),
              limit: EVAL_INPUT_MAX_BYTES / KB,
            })}
          </div>
        )}

        <ConfirmBox t={t} show={needsConfirm(expectations)} checked={confirmed} onChange={setConfirmed} />

        <InputPreview
          t={t}
          diff={tooLarge ? null : draft.input_diff}
          bytes={draft.input_bytes}
          prTitle={draft.pr_title}
          prBody={draft.pr_body}
        />
        {!settled && (
          <p role="status" className="m-0 text-xs text-text-muted">
            {t("caseModal.loadingDraft")}
          </p>
        )}
      </>
    );
  }

  return (
    <Modal
      width={820}
      title={t("caseModal.titleDraft")}
      subtitle={t("caseModal.subtitleDraft")}
      onClose={() => {
        if (!create.isPending) onClose();
      }}
      footer={footer}
    >
      <div ref={anchorRef} className="flex flex-col gap-4 p-6">
        {body}
      </div>
    </Modal>
  );
}

// ---- Edit mode ----

function EditModal({ evalCase, onClose, onReturnFocus }: EditModalProps) {
  const t = useTranslations("eval");
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const submitting = React.useRef(false);
  const update = useUpdateEvalCase(evalCase.agent_id);

  const [name, setName] = React.useState(evalCase.name);
  const [notes, setNotes] = React.useState(evalCase.notes ?? "");
  const [expectations, setExpectations] = React.useState<EvalExpectation[]>(evalCase.expectations);
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  const allowed = canSaveEdit({ name, expectations, confirmed, pending: update.isPending });

  useFocusTrap(anchorRef, onReturnFocus, () => {
    if (!update.isPending) onClose();
  });

  const submit = async () => {
    if (submitting.current || !allowed) return;
    submitting.current = true;
    setError(null);
    try {
      await update.mutateAsync({
        caseId: evalCase.id,
        patch: {
          name: name.trim(),
          notes: notes.trim() ? notes : null,
          expectations,
          ...(needsConfirm(expectations) ? { confirm_must_not_flag: confirmed } : {}),
        },
      });
      notify.success(t("caseModal.updatedToast"));
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      submitting.current = false;
    }
  };

  const errors = error ? toFormErrors(error, t) : null;

  const footer = (
    <div className="flex items-center gap-2">
      <div className="ml-auto flex gap-2">
        <Button kind="secondary" size="sm" disabled={update.isPending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button kind="primary" size="sm" icon="Check" disabled={!allowed} loading={update.isPending} onClick={() => void submit()}>
          {update.isPending ? t("caseModal.saving") : t("caseModal.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      width={820}
      title={t("caseModal.titleEdit")}
      subtitle={t("caseModal.subtitleEdit", { name: evalCase.name })}
      onClose={() => {
        if (!update.isPending) onClose();
      }}
      footer={footer}
    >
      <div ref={anchorRef} className="flex flex-col gap-4 p-6">
        {errors?.top && (
          <div role="alert" className="rounded-md border border-crit bg-crit-bg px-3 py-2 text-sm text-crit break-words">
            {errors.top}
          </div>
        )}
        <CaseFields
          t={t}
          name={name}
          notes={notes}
          expectations={expectations}
          errors={errors}
          listEditable
          onName={setName}
          onNotes={setNotes}
          onExpectations={setExpectations}
        />
        <ConfirmBox t={t} show={needsConfirm(expectations)} checked={confirmed} onChange={setConfirmed} />
        <InputPreview
          t={t}
          diff={evalCase.input_diff}
          bytes={evalCase.input_bytes}
          prTitle={evalCase.pr_title}
          prBody={evalCase.pr_body}
        />
      </div>
    </Modal>
  );
}

// ---- Manual mode (Case Editor) ----

function ManualModal({ agentId, onClose, onReturnFocus }: ManualModalProps) {
  const t = useTranslations("eval");
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const submitting = React.useRef(false);
  const create = useCreateManualEvalCase(agentId);

  const [name, setName] = React.useState("");
  const [prTitle, setPrTitle] = React.useState("");
  const [prBody, setPrBody] = React.useState("");
  const [diff, setDiff] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [expectations, setExpectations] = React.useState<EvalExpectation[]>([{ ...NEW_EXPECTATION }]);
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  const files = React.useMemo(() => diffFiles(diff), [diff]);
  const bytes = React.useMemo(() => new TextEncoder().encode(diff).length, [diff]);
  const tooLarge = bytes > EVAL_INPUT_MAX_BYTES;
  const allowed = canSaveManual({ name, prTitle, diff, expectations, confirmed, pending: create.isPending, tooLarge });

  useFocusTrap(anchorRef, onReturnFocus, () => {
    if (!create.isPending) onClose();
  });

  // A pasted diff with one file fills the empty file field of the expectations.
  const onDiff = (value: string) => {
    setDiff(value);
    const found = diffFiles(value);
    if (found.length === 1) setExpectations((list) => list.map((e) => (e.file ? e : { ...e, file: found[0]! })));
  };

  const submit = async () => {
    if (submitting.current || !allowed) return;
    submitting.current = true;
    setError(null);
    try {
      await create.mutateAsync({
        name: name.trim(),
        notes: notes.trim() ? notes : null,
        input_diff: diff,
        pr_title: prTitle.trim(),
        pr_body: prBody.trim() ? prBody : null,
        expectations,
        ...(needsConfirm(expectations) ? { confirm_must_not_flag: confirmed } : {}),
      });
      notify.success(t("caseModal.manualSavedToast"));
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      submitting.current = false;
    }
  };

  const errors = error ? toFormErrors(error, t) : null;
  const footer = (
    <div className="flex items-center gap-2">
      <div className="ml-auto flex gap-2">
        <Button kind="secondary" size="sm" disabled={create.isPending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button kind="primary" size="sm" icon="Check" disabled={!allowed} loading={create.isPending} onClick={() => void submit()}>
          {create.isPending ? t("caseModal.saving") : t("caseModal.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      width={820}
      title={t("caseModal.titleManual")}
      subtitle={t("caseModal.subtitleManual")}
      onClose={() => {
        if (!create.isPending) onClose();
      }}
      footer={footer}
    >
      <div ref={anchorRef} className="flex flex-col gap-4 p-6">
        {errors?.top && (
          <div role="alert" className="rounded-md border border-crit bg-crit-bg px-3 py-2 text-sm text-crit break-words">
            {errors.top}
          </div>
        )}
        <FormField label={t("caseModal.fields.diff")} required>
          <textarea
            aria-label={t("caseModal.fields.diff")}
            rows={10}
            spellCheck={false}
            className={`${FIELD} font-mono text-xs`}
            placeholder={t("caseModal.fields.diffPlaceholder")}
            value={diff}
            onChange={(e) => onDiff(e.target.value)}
          />
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-text-muted">
            <span>{t("caseModal.fields.inputSize", { size: (bytes / KB).toFixed(1) })}</span>
            {files.length > 0 && <span className="font-mono">{t("caseModal.fields.diffFiles", { files: files.join(", ") })}</span>}
          </div>
          {tooLarge && (
            <div role="alert" className="mt-2 text-xs text-crit">
              {t("caseModal.tooLarge", { size: (bytes / KB).toFixed(1), limit: EVAL_INPUT_MAX_BYTES / KB })}
            </div>
          )}
        </FormField>
        <FormField label={t("caseModal.fields.prTitle")} required>
          <TextInput aria-label={t("caseModal.fields.prTitle")} value={prTitle} onChange={setPrTitle} />
        </FormField>
        <FormField label={t("caseModal.fields.prBody")}>
          <textarea
            aria-label={t("caseModal.fields.prBody")}
            rows={2}
            className={FIELD}
            value={prBody}
            onChange={(e) => setPrBody(e.target.value)}
          />
        </FormField>
        <CaseFields
          t={t}
          name={name}
          notes={notes}
          expectations={expectations}
          errors={errors}
          listEditable
          onName={setName}
          onNotes={setNotes}
          onExpectations={setExpectations}
        />
        <ConfirmBox t={t} show={needsConfirm(expectations)} checked={confirmed} onChange={setConfirmed} />
      </div>
    </Modal>
  );
}

// ---- Shared parts ----

function ConfirmBox({ t, show, checked, onChange }: { t: T; show: boolean; checked: boolean; onChange: (v: boolean) => void }) {
  if (!show) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-text-primary">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{t("caseModal.confirmMustNotFlag")}</span>
    </label>
  );
}

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="mt-2 break-words text-xs text-crit">
      {message}
    </div>
  );
}

interface CaseFieldsProps {
  t: T;
  name: string;
  notes: string;
  expectations: EvalExpectation[];
  errors: FormErrors | null;
  /** `true` in edit mode: 1–20 rows that can be added and removed. */
  listEditable: boolean;
  onName: (v: string) => void;
  onNotes: (v: string) => void;
  onExpectations: (list: EvalExpectation[]) => void;
  /** Extra field rendered between name and notes (the agent picker). */
  children?: React.ReactNode;
}

function CaseFields({ t, name, notes, expectations, errors, listEditable, onName, onNotes, onExpectations, children }: CaseFieldsProps) {
  const messageFor = (g: ErrorGroup) => (errors?.group === g ? errors.message : null);
  return (
    <>
      <FormField label={t("caseModal.fields.name")} required>
        <TextInput aria-label={t("caseModal.fields.name")} aria-invalid={!!messageFor("name")} value={name} onChange={onName} />
        <FieldError message={messageFor("name")} />
      </FormField>

      {children}

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-xs font-semibold uppercase text-text-muted">{t("caseModal.fields.expectations")}</legend>
        {expectations.map((e, i) => (
          <ExpectationRow
            key={i}
            t={t}
            n={i + 1}
            value={e}
            removable={listEditable && expectations.length > 1}
            onChange={(patch) => onExpectations(replaceAt(expectations, i, patch))}
            onRemove={() => onExpectations(removeAt(expectations, i))}
          />
        ))}
        {listEditable && expectations.length < EVAL_MAX_EXPECTATIONS && (
          <div>
            <Button kind="ghost" size="sm" icon="Plus" onClick={() => onExpectations(appendExpectation(expectations))}>
              {t("caseModal.fields.addExpectation")}
            </Button>
          </div>
        )}
        <FieldError message={messageFor("expectations")} />
      </fieldset>

      <FormField label={t("caseModal.fields.notes")}>
        <textarea
          aria-label={t("caseModal.fields.notes")}
          aria-invalid={!!messageFor("notes")}
          rows={3}
          className={FIELD}
          placeholder={t("caseModal.fields.notesPlaceholder")}
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
        />
        <FieldError message={messageFor("notes")} />
      </FormField>
    </>
  );
}

function ExpectationRow({
  t,
  n,
  value,
  removable,
  onChange,
  onRemove,
}: {
  t: T;
  n: number;
  value: EvalExpectation;
  removable: boolean;
  onChange: (patch: Partial<EvalExpectation>) => void;
  onRemove: () => void;
}) {
  const label = (field: string) => `${field} (${t("caseModal.fields.expectationN", { n })})`;
  return (
    <div className="grid grid-cols-[9rem_1fr_5rem_5rem_auto] items-end gap-2">
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {t("caseModal.fields.kind")}
        <select
          aria-label={label(t("caseModal.fields.kind"))}
          className={FIELD}
          value={value.kind}
          onChange={(e) => onChange({ kind: e.target.value as EvalExpectation["kind"] })}
        >
          <option value="must_find">{t("common.kind.must_find")}</option>
          <option value="must_not_flag">{t("common.kind.must_not_flag")}</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
        {t("caseModal.fields.file")}
        <input
          aria-label={label(t("caseModal.fields.file"))}
          className={`${FIELD} font-mono`}
          value={value.file}
          onChange={(e) => onChange({ file: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {t("caseModal.fields.startLine")}
        <input
          type="number"
          min={1}
          aria-label={label(t("caseModal.fields.startLine"))}
          className={FIELD}
          value={value.start_line}
          onChange={(e) => onChange({ start_line: toInt(e.target.value) })}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {t("caseModal.fields.endLine")}
        <input
          type="number"
          min={1}
          aria-label={label(t("caseModal.fields.endLine"))}
          className={FIELD}
          value={value.end_line}
          onChange={(e) => onChange({ end_line: toInt(e.target.value) })}
        />
      </label>
      {removable ? (
        <Button
          kind="ghost"
          size="sm"
          icon="X"
          aria-label={t("caseModal.fields.removeExpectation", { n })}
          onClick={onRemove}
        />
      ) : (
        <span />
      )}
    </div>
  );
}

function InputPreview({
  t,
  diff,
  bytes,
  prTitle,
  prBody,
}: {
  t: T;
  /** `null` = too large, not shown. */
  diff: string | null;
  bytes: number;
  prTitle: string;
  prBody: string | null;
}) {
  const format = useFormatter();
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold uppercase text-text-muted">{t("caseModal.fields.input")}</span>
        <span className="ml-auto text-text-muted">
          {t("caseModal.fields.inputSize", { size: format.number(bytesToKb(bytes), { maximumFractionDigits: 1 }) })}
        </span>
      </div>
      {prTitle && (
        <div className="text-xs text-text-secondary">
          <span className="text-text-muted">{t("caseModal.fields.prTitle")}: </span>
          <span className="break-words">{prTitle}</span>
        </div>
      )}
      {prBody && (
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer text-text-muted">{t("caseModal.fields.prBody")}</summary>
          <pre className="m-0 mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono">{prBody}</pre>
        </details>
      )}
      {diff === null ? (
        <p className="m-0 text-xs text-text-muted">{t("caseModal.inputHidden")}</p>
      ) : (
        <pre
          tabIndex={0}
          aria-label={t("caseModal.fields.input")}
          className="m-0 max-h-64 overflow-auto rounded-md border border-border bg-bg-surface p-3 font-mono text-xs text-text-primary"
        >
          {diff}
        </pre>
      )}
    </section>
  );
}
