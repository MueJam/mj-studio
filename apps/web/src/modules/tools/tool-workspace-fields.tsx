"use client";

import { useState } from "react";
import { Field, Input, Select } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { LocalFileMetaPicker, TextareaField } from "./local-file-meta-picker";
import { type ToolFieldSpec, validateLocalMediaFile } from "./tool-schemas";
import type { ToolsCopy } from "./tools-copy";

function ToolFieldControl({
  id,
  field,
  value,
  error,
  placeholder,
  isAr,
  onChange,
}: {
  readonly id: string;
  readonly field: ToolFieldSpec;
  readonly value: string;
  readonly error: string | null;
  readonly placeholder: string | undefined;
  readonly isAr: boolean;
  readonly onChange: (next: string) => void;
}) {
  if (field.kind === "textarea") {
    return (
      <TextareaField
        id={id}
        required={field.required === true}
        error={error}
        value={value}
        placeholder={placeholder}
        onChange={onChange}
      />
    );
  }
  if (field.kind === "select") {
    return (
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {(field.options ?? []).map((opt) => (
          <option key={opt.value} value={opt.value}>
            {isAr ? opt.labelAr : opt.labelEn}
          </option>
        ))}
      </Select>
    );
  }
  const isNum = field.kind === "number";
  return (
    <Input
      id={id}
      type={isNum ? "number" : "text"}
      min={isNum ? 1 : undefined}
      max={isNum ? 600 : undefined}
      maxLength={isNum ? undefined : 500}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ToolWorkspaceFields({
  fields,
  values,
  errors,
  locale,
  copy,
  onChange,
}: {
  readonly fields: readonly ToolFieldSpec[];
  readonly values: Readonly<Record<string, string>>;
  readonly errors: Readonly<Record<string, string>>;
  readonly locale: Locale;
  readonly copy: ToolsCopy;
  readonly onChange: (name: string, next: string) => void;
}) {
  const [fileError, setFileError] = useState<string | null>(null);
  const isAr = locale === "ar";

  function handleFilePick(fieldName: string, file: File | null) {
    if (!file) return;
    const checked = validateLocalMediaFile(file);
    if (!checked.ok) return setFileError(copy.fileRejectedError);
    setFileError(null);
    onChange(fieldName, checked.reference);
  }

  return (
    <div className="flex flex-col gap-4">
      {fields.map((field) => {
        const fieldId = `tool-field-${field.name}`;
        const fieldError = errors[field.name] ?? null;
        return (
          <div key={field.name} className="flex flex-col gap-2">
            <Field
              id={fieldId}
              label={isAr ? field.labelAr : field.labelEn}
              required={field.required === true}
              error={fieldError}
            >
              <ToolFieldControl
                id={fieldId}
                field={field}
                value={values[field.name] ?? ""}
                error={fieldError}
                placeholder={isAr ? field.placeholderAr : field.placeholderEn}
                isAr={isAr}
                onChange={(next) => onChange(field.name, next)}
              />
            </Field>
            {field.supportsLocalFileRef ? (
              <LocalFileMetaPicker
                copy={copy}
                fileError={fileError}
                onPick={(file) => handleFilePick(field.name, file)}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
