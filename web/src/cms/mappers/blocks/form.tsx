import type { FormBlockProps, FormFieldConfig } from "mino-ui/blocks/FormBlock";

import type { CmsFormBlock, CmsFormField, CmsIcon } from "@/cms/types";

import { mapSectionHeading } from "@/cms/mappers/section-heading";
import {
  resolveSanityImage,
  resolveSanityImageDimensions,
  resolveSanityImageSrcSet,
} from "@/cms/resolvers/image";

import { SANITY_RESPONSIVE_WIDTHS } from "@/cms/resolvers/image-widths";
import { getLazyImageSizes } from "../responsive-image-sizes";
import { CmsRichText } from "@/components/CmsRichText";
import { hasActiveFileUploads } from "@/lib/forms/validation";
import type {
  ConditionalFormField,
  ConditionalFormStep,
} from "@/lib/forms/visibility";

export type MappedFormBlockProps = Omit<
  FormBlockProps,
  "onSubmit" | "fields" | "steps"
> & {
  fields?: ConditionalFormField[];
  steps?: ConditionalFormStep[];
  formKey: string;
  blockKey: string;
  submitButtonIconName?: CmsIcon;
  completionAction?: "message" | "redirect";
  successRedirectPath?: string;
  /** Published legacy form includes an upload not supported by the default adapter. */
  hasUnsupportedFileUpload?: boolean;
};

function mapFormSteps(
  steps: CmsFormBlock["steps"] | undefined,
): ConditionalFormStep[] {
  if (!steps?.length) {
    return [];
  }

  return steps.map((step) => ({
    id: step._key,

    title: step.title,

    description: step.description?.length ? (
      <CmsRichText value={step.description} mode="block" />
    ) : undefined,

    fields: mapFormFields(step.fields),
  }));
}

function mapFormField(field: CmsFormField): FormFieldConfig | null {
  switch (field._type) {
    case "formInputField":
      return {
        fieldType: "input",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        type: field.type ?? "text",
        placeholder: field.placeholder,
        helperText: field.helperText,
        defaultValue: field.defaultValue,
        autoComplete: field.autoComplete,
        minLength: field.minLength,
        maxLength: field.maxLength,
        pattern: field.pattern,
        min: field.min,
        max: field.max,
        step: field.step,
        sizeVariant: field.sizeVariant ?? "md",
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    case "formTextareaField":
      return {
        fieldType: "textarea",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        placeholder: field.placeholder,
        helperText: field.helperText,
        defaultValue: field.defaultValue ?? undefined,
        rows: field.rows ?? 3,
        minLength: field.minLength,
        maxLength: field.maxLength,
        autoGrow: field.autoGrow ?? false,
        size: field.size ?? "md",
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    case "formCheckboxField":
      return {
        fieldType: "checkbox",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        helperText: field.helperText,
        value: field.value ?? "on",
        defaultChecked: field.defaultChecked ?? false,
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    case "formDatePickerField":
      return {
        fieldType: "datepicker",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        helperText: field.helperText,
        min: field.min,
        max: field.max,
        size: field.size ?? "md",
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    case "formCalendarField":
      return {
        fieldType: "calendar",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        helperText: field.helperText,
        defaultValue: field.defaultValue,
        minDate: field.minDate,
        maxDate: field.maxDate,
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    case "formFileUploadField":
      // A disabled legacy upload is retained in Sanity but not shown to visitors.
      if (field.disabled) return null;
      return {
        fieldType: "fileupload",
        name: field.name,
        colSpan: field.colSpan ?? 2,
        label: field.label,
        helperText: field.helperText,
        accept: field.accept,
        multiple: field.multiple ?? false,
        maxSize:
          field.maxSizeMb !== undefined
            ? field.maxSizeMb * 1024 * 1024
            : undefined,
        required: field.required ?? false,
        disabled: field.disabled ?? false,
      };

    /**
     * Radio Group
     */
    case "formRadioGroupField":
      return {
        fieldType: "radio",

        name: field.name,

        colSpan: field.colSpan ?? 2,

        label: field.label,

        defaultValue: field.defaultValue ?? "",

        options:
          field.options?.map((option) => ({
            value: option.value,

            label: option.label,

            helperText: option.helperText,

            disabled: option.disabled ?? false,

            /**
             * RadioGroup doesn't itself have a
             * required prop. Apply required to
             * its native radio controls instead.
             */
            required: field.required ?? false,
          })) ?? [],
      };

    /**
     * Range
     */
    case "formRangeField":
      return {
        fieldType: "range",

        name: field.name,

        colSpan: field.colSpan ?? 2,

        label: field.label,

        helperText: field.helperText,

        min: field.min ?? 0,

        max: field.max ?? 100,

        step: field.step ?? 1,

        defaultValue: field.defaultValue,

        showValue: field.showValue ?? true,

        required: field.required ?? false,

        disabled: field.disabled ?? false,
      };

    /**
     * Select
     */
    case "formSelectField":
      return {
        fieldType: "select",

        name: field.name,

        colSpan: field.colSpan ?? 2,

        label: field.label,

        placeholder: field.placeholder ?? "Select an option...",

        helperText: field.helperText,

        options:
          field.options?.map((option) => ({
            label: option.label,

            value: option.value,
          })) ?? [],

        multiple: field.multiple ?? false,

        defaultValue: field.multiple
          ? (field.defaultValues ?? [])
          : field.defaultValue,

        size: field.size ?? "md",

        required: field.required ?? false,

        disabled: field.disabled ?? false,
      };

    /**
     * Switch
     */
    case "formSwitchField":
      return {
        fieldType: "switch",

        name: field.name,

        colSpan: field.colSpan ?? 2,

        label: field.label,

        description: field.description,

        value: field.value ?? "on",

        defaultChecked: field.defaultChecked ?? false,

        sizeVariant: field.sizeVariant ?? "md",

        labelPlacement: field.labelPlacement ?? "end",

        required: field.required ?? false,

        disabled: field.disabled ?? false,
      };

    /**
     * Fieldset
     */
    case "formFieldset":
      return {
        fieldType: "fieldset",

        name: field.name,

        colSpan: field.colSpan ?? 2,

        legend: field.legend,

        description: field.description,

        variant: field.variant ?? "standard",

        size: field.size ?? "md",

        disabled: field.disabled ?? false,

        fields: mapFormFields(field.fields),
      };

    /**
     * Hidden Field
     */
    case "formHiddenField":
      return {
        fieldType: "hidden",

        name: field.name,

        value: field.value,
      };

    default:
      console.warn("Unsupported CMS form field:", field);

      return null;
  }
}

function mapFormFields(
  fields: CmsFormField[] | undefined,
): ConditionalFormField[] {
  if (!fields?.length) {
    return [];
  }

  return fields
    .map((field) => {
      const mapped = mapFormField(field);
      if (!mapped) return null;
      const condition =
        "visibilityCondition" in field ? field.visibilityCondition : undefined;
      return {
        ...mapped,
        ...(condition ? { visibilityCondition: condition } : {}),
      } as ConditionalFormField;
    })
    .filter((field): field is ConditionalFormField => field !== null);
}

export function mapFormBlock(block: CmsFormBlock): MappedFormBlockProps {
  const heading = mapSectionHeading(block.heading);
  const imageSrc = resolveSanityImage(block.image, { width: 1200 });
  const imageDimensions = imageSrc
    ? resolveSanityImageDimensions(block.image)
    : undefined;

  const imageSrcSet = imageSrc
    ? resolveSanityImageSrcSet(block.image, SANITY_RESPONSIVE_WIDTHS.standard)
    : undefined;

  const isStepped = block.formMode === "stepped";

  return {
    ...heading,

    formKey: block.formKey?.current ?? block._key,

    blockKey: block._key,

    layout: block.layout ?? "default",

    alignment: block.alignment ?? "left",

    formPosition: block.formPosition ?? "right",

    imageSrc,

    imageSrcSet,

    imageSizes: getLazyImageSizes(imageSrcSet, imageDimensions),

    imageWidth: imageDimensions?.width,

    imageHeight: imageDimensions?.height,

    imageAlt: block.image?.alt ?? "",

    hasUnsupportedFileUpload: hasActiveFileUploads(
      isStepped
        ? block.steps?.flatMap((step) => step.fields ?? [])
        : block.fields,
    ),

    fields: !isStepped ? mapFormFields(block.fields) : undefined,

    steps: isStepped ? mapFormSteps(block.steps) : undefined,

    showProgress: isStepped ? (block.showProgress ?? true) : false,

    nextButtonText: block.nextButtonText ?? "Next",

    previousButtonText: block.previousButtonText ?? "Previous",

    submitButtonText: block.submitButtonText ?? "Submit",

    submitButtonProps: {
      variant: block.submitButtonVariant ?? "primary",

      size: block.submitButtonSize ?? "md",

      iconAlignment: block.submitButtonIconAlignment ?? "right",
    },

    submitButtonIconName: block.submitButtonIcon,

    completionAction: block.completionAction ?? "message",
    successTitle: block.successTitle,
    successMessage: block.successMessage,
    successRedirectPath: block.successRedirectPath,
  };
}
