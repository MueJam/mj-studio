"use client";

import type { ToolsCopy } from "./tools-copy";

export function TextareaField({
  id,
  required,
  error,
  value,
  placeholder,
  onChange,
}: {
  readonly id: string;
  readonly required: boolean;
  readonly error: string | null;
  readonly value: string;
  readonly placeholder: string | undefined;
  readonly onChange: (next: string) => void;
}) {
  return (
    <textarea
      id={id}
      rows={4}
      maxLength={4000}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      className="mj-focus-ring w-full border-2 border-border bg-paper px-3 py-2 text-body text-ink placeholder:text-ink-muted"
    />
  );
}

export function LocalFileMetaPicker({
  copy,
  fileError,
  onPick,
}: {
  readonly copy: ToolsCopy;
  readonly fileError: string | null;
  readonly onPick: (file: File | null) => void;
}) {
  return (
    <div className="flex flex-col gap-1 border border-border-subtle bg-paper p-3">
      <label className="flex flex-col gap-1 text-small font-semibold text-ink">
        {copy.filePickerLabel}
        <input
          type="file"
          accept="audio/*,video/*"
          onChange={(event) => onPick(event.target.files?.[0] ?? null)}
          className="mj-focus-ring min-h-11 py-2 text-small text-ink-muted"
        />
      </label>
      <p className="m-0 text-label text-ink-muted">{copy.fileMetadataHonestyNote}</p>
      {fileError ? (
        <p role="alert" className="m-0 text-label font-semibold text-status-error-fg">
          {fileError}
        </p>
      ) : null}
    </div>
  );
}
