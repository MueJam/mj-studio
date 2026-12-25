"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Field, IconButton, Input } from "../../components/ui";

export interface PasswordFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly autoComplete: "current-password" | "new-password";
  readonly placeholder?: string;
  readonly description?: string;
  readonly error?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly showLabel: string;
  readonly hideLabel: string;
  readonly testId?: string;
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  description,
  error,
  required = true,
  disabled = false,
  showLabel,
  hideLabel,
  testId,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <Field id={id} label={label} description={description} error={error} required={required}>
      <div className="flex items-stretch gap-2">
        <Input
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          dir="ltr"
          data-testid={testId}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="min-w-0 flex-1"
        />
        <IconButton
          type="button"
          variant="secondary"
          label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          disabled={disabled}
          icon={visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          onClick={() => setVisible((prev) => !prev)}
          className="shrink-0"
        />
      </div>
    </Field>
  );
}
