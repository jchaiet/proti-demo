"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FormBlock, type FormBlockProps } from "mino-ui/blocks/FormBlock";
import type { CmsIcon } from "@/cms/types";
import { resolveIcon } from "@/cms/resolvers/icon";
import {
  filterVisibleFormFields,
  formHasConditions,
  getConditionSourceNames,
  getDefaultConditionValues,
  getVisibleConditionalLabels,
  getVisibleFieldNames,
  readFormConditionValues,
  sameConditionValues,
  type ConditionalFormField,
  type ConditionalFormStep,
} from "@/lib/forms/visibility";

export interface FormRendererProps extends Omit<
  FormBlockProps,
  "onSubmit" | "fields" | "steps"
> {
  fields?: ConditionalFormField[];
  steps?: ConditionalFormStep[];
  formKey: string;
  blockKey: string;
  siteId: string;
  locale: string;
  submitButtonIconName?: CmsIcon;
  hasUnsupportedFileUpload?: boolean;
  completionAction?: "message" | "redirect";
  successRedirectPath?: string;
}

// Not a CMS-authored field: it is a simple spam trap and is never forwarded.
const HONEYPOT_FIELD = "__proti_company_website";

/** Internal redirects only: never trust authorable content as an arbitrary URL. */
function getSafeRedirectPath(value?: string): string | null {
  const path = value?.trim();
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  if (/[\\\x00-\x1f\x7f]/.test(path)) return null;
  return path;
}

export function Form({
  formKey,
  blockKey,
  siteId,
  locale,
  submitButtonIconName,
  hasUnsupportedFileUpload = false,
  fields,
  steps,
  submitButtonProps,
  completionAction = "message",
  successRedirectPath,
  successTitle,
  successMessage,
  ...props
}: FormRendererProps) {
  const router = useRouter();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submissionInFlight = useRef(false);
  // Keep an attempt only in this mounted component, never browser storage.
  const lastAttempt = useRef<{ body: string; id: string } | null>(null);
  const formContainerRef = useRef<HTMLDivElement>(null);
  const normalizedLocale = locale.toLowerCase();
  const isSpanish =
    normalizedLocale.startsWith("es") || normalizedLocale.endsWith("-es");
  const hasConditions = formHasConditions(fields, steps);
  const sourceNames = getConditionSourceNames(fields, steps);
  const [conditionState, setConditionState] = useState(() => ({
    values: getDefaultConditionValues(fields, steps),
    clearedNames: new Set<string>(),
    announcement: "",
  }));

  const handleConditionalChange = () => {
    if (!hasConditions) return;
    const form = formContainerRef.current?.querySelector("form");
    if (!form) return;
    // Collect values from all mounted steps, including earlier inactive steps.
    const formValues = readFormConditionValues(form);
    const currentValues = Object.fromEntries(
      [...sourceNames].map((name) => [name, formValues[name]]),
    );
    setConditionState((previous) => {
      if (sameConditionValues(previous.values, currentValues)) return previous;
      const before = getVisibleFieldNames(fields, steps, previous.values);
      const after = getVisibleFieldNames(fields, steps, currentValues);
      const clearedNames = new Set(previous.clearedNames);
      for (const name of before) {
        if (!after.has(name)) clearedNames.add(name);
      }

      const priorLabels = getVisibleConditionalLabels(
        fields,
        steps,
        previous.values,
      );
      const newLabels = getVisibleConditionalLabels(
        fields,
        steps,
        currentValues,
      );
      const appeared = [...newLabels].filter(
        ([name]) => !priorLabels.has(name),
      );
      const disappeared = [...priorLabels].filter(
        ([name]) => !newLabels.has(name),
      );
      const announcement = appeared.length
        ? `${isSpanish ? "Campos adicionales disponibles" : "Additional form fields available"}: ${appeared.map(([, label]) => label).join(", ")}.`
        : disappeared.length
          ? `${isSpanish ? "Campos adicionales ocultos" : "Additional form fields hidden"}: ${disappeared.map(([, label]) => label).join(", ")}.`
          : previous.announcement;

      // Keep only authored trigger selections, never visitor free-text answers.
      // Hidden controls are already removed from the DOM and FormData.
      return { values: currentValues, clearedNames, announcement };
    });
  };

  const visibleFields = hasConditions
    ? filterVisibleFormFields(
        fields,
        conditionState.values,
        conditionState.clearedNames,
      )
    : fields;
  const visibleSteps = hasConditions
    ? steps?.map((step) => ({
        ...step,
        fields: filterVisibleFormFields(
          step.fields,
          conditionState.values,
          conditionState.clearedNames,
        ),
      }))
    : steps;

  useEffect(() => {
    // Mino's FormBlock owns the <form> markup and has no extra-field slot.
    // Attach a visually-hidden *text* input after hydration without changing
    // the library or CMS schema. The field is excluded from accessible focus.
    const form = formContainerRef.current?.querySelector("form");
    if (!form) return;

    const trap = document.createElement("div");
    trap.setAttribute("aria-hidden", "true");
    trap.style.cssText =
      "position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";

    const label = document.createElement("label");
    label.textContent = "Company website";
    const input = document.createElement("input");
    input.type = "text";
    input.name = HONEYPOT_FIELD;
    input.autocomplete = "off";
    input.tabIndex = -1;
    input.setAttribute("data-proti-honeypot", "");
    label.appendChild(input);
    trap.appendChild(label);
    form.appendChild(trap);

    return () => trap.remove();
  }, []);
  const icon = resolveIcon(submitButtonIconName);
  const fallbackTitle = isSpanish ? "¡Gracias!" : "Thank you!";
  const fallbackMessage = isSpanish
    ? "Hemos recibido tu formulario correctamente."
    : "We've received your submission.";
  const confirmationTitle =
    typeof successTitle === "string"
      ? successTitle.trim() || fallbackTitle
      : (successTitle ?? fallbackTitle);
  const confirmationMessage =
    typeof successMessage === "string"
      ? successMessage.trim() || fallbackMessage
      : (successMessage ?? fallbackMessage);

  const handleSubmit: NonNullable<FormBlockProps["onSubmit"]> = async (
    _values,
    event,
  ) => {
    // Mino's flattened values omit repeated FormData keys (multi-select).
    void _values;
    if (submissionInFlight.current || submitted) return;
    submissionInFlight.current = true;
    setError(null);

    // Collect synchronously while React still exposes event.currentTarget.
    // FormData preserves multi-select values that FormBlock's flat object loses.
    const data = new FormData(event.currentTarget);
    // Submission is based on the current DOM, not potentially stale React
    // state; a hidden field cannot be smuggled into the outbound payload.
    const permittedNames = hasConditions
      ? getVisibleFieldNames(
          fields,
          steps,
          readFormConditionValues(event.currentTarget),
        )
      : null;
    const honeypotValue = data.get(HONEYPOT_FIELD);
    const honeypot = typeof honeypotValue === "string" ? honeypotValue : "";
    const submittedFields: Record<string, string | string[]> =
      Object.create(null);
    for (const [name, entry] of data.entries()) {
      if (
        name === HONEYPOT_FIELD ||
        (permittedNames && !permittedNames.has(name))
      )
        continue;
      if (entry instanceof File) {
        if (entry.size === 0) continue;
        setError(
          isSpanish
            ? "Este formulario aún no admite archivos adjuntos."
            : "This form does not support file attachments yet.",
        );
        submissionInFlight.current = false;
        return;
      }
      const current = submittedFields[name];
      if (current === undefined) submittedFields[name] = entry;
      else if (Array.isArray(current)) current.push(entry);
      else submittedFields[name] = [current, entry];
    }

    try {
      const payload = {
        formKey,
        blockKey,
        siteId,
        locale,
        fields: submittedFields,
        honeypot,
      };
      const body = JSON.stringify(payload);
      if (lastAttempt.current?.body !== body) {
        // getRandomValues also works on local HTTP development origins.
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const id = Array.from(bytes, (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        lastAttempt.current = { body, id };
      }
      const response = await fetch("/api/forms/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          submissionId: lastAttempt.current.id,
        }),
      });
      if (!response.ok) {
        throw new Error(`Submission rejected (${response.status})`);
      }
      // Remove the form immediately to prevent another submission in this view.
      lastAttempt.current = null;
      setSubmitted(true);
      if (completionAction === "redirect") {
        const redirectPath = getSafeRedirectPath(successRedirectPath);
        if (redirectPath) router.replace(redirectPath);
        // Invalid/empty configured paths safely fall back to confirmation.
      }
    } catch {
      // Don't display server implementation details or record visitor values.
      setError(
        isSpanish
          ? "No pudimos enviar el formulario. Inténtalo de nuevo."
          : "We couldn't submit your form. Please try again.",
      );
      submissionInFlight.current = false;
    }
  };

  // Legacy published forms can still contain active uploads from older
  // Studio versions. Don't invite visitors to fill an un-submittable form.
  if (hasUnsupportedFileUpload) {
    return (
      <div role="alert" aria-live="polite">
        {isSpanish
          ? "Este formulario no está disponible porque no admite archivos adjuntos. Contacta con el administrador del sitio."
          : "This form is unavailable because file attachments are not supported. Please contact the site administrator."}
      </div>
    );
  }

  return (
    <div
      ref={formContainerRef}
      onChangeCapture={hasConditions ? handleConditionalChange : undefined}
    >
      <FormBlock
        {...props}
        fields={visibleFields}
        steps={visibleSteps}
        isSubmitted={submitted}
        successTitle={confirmationTitle}
        successMessage={confirmationMessage}
        submissionError={error}
        submitButtonProps={{
          ...submitButtonProps,
          ...(icon ? { icon } : {}),
        }}
        onSubmit={handleSubmit}
      />
      {hasConditions && (
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          {conditionState.announcement}
        </span>
      )}
    </div>
  );
}
