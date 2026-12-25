"use client";

import { Field as BaseField } from "@base-ui/react/field";
import {
  createContext,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useContext,
  useId,
} from "react";
import { cx } from "../../lib/cx";
import { CONTROL_BASE } from "./styles";

interface FieldContextValue {
  readonly controlId: string;
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
  readonly disabled: boolean;
  readonly required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldProps {
  readonly id?: string;
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly error?: ReactNode;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Field({
  id,
  label,
  description,
  error,
  required = false,
  disabled = false,
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? `field-${generatedId}`;
  const descriptionId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined;
  const invalid = Boolean(error);
  return (
    <FieldContext.Provider value={{ controlId, describedBy, invalid, disabled, required }}>
      <BaseField.Root
        invalid={invalid}
        disabled={disabled}
        className={cx("flex flex-col gap-1.5", className)}
      >
        <BaseField.Label htmlFor={controlId} className="text-small font-semibold text-ink">
          {label}
          {required ? (
            <span aria-hidden="true" className="ms-1 text-status-error-fg">
              *
            </span>
          ) : null}
        </BaseField.Label>
        {children}
        {description ? (
          <p id={descriptionId} className="text-small text-ink-muted">
            {description}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="text-small font-semibold text-status-error-fg">
            {error}
          </p>
        ) : null}
      </BaseField.Root>
    </FieldContext.Provider>
  );
}

function useFieldControl(): FieldContextValue | null {
  return useContext(FieldContext);
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className"> {
  readonly className?: string;
}

export function Input({ id, className, disabled, required, ...rest }: InputProps) {
  const field = useFieldControl();
  return (
    <input
      {...rest}
      id={id ?? field?.controlId}
      disabled={disabled ?? field?.disabled}
      required={required ?? field?.required}
      aria-invalid={rest["aria-invalid"] ?? (field?.invalid || undefined)}
      aria-describedby={rest["aria-describedby"] ?? field?.describedBy}
      className={cx(CONTROL_BASE, className)}
    />
  );
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "className"> {
  readonly className?: string;
}

export function Select({ id, className, disabled, required, children, ...rest }: SelectProps) {
  const field = useFieldControl();
  return (
    <select
      {...rest}
      id={id ?? field?.controlId}
      disabled={disabled ?? field?.disabled}
      required={required ?? field?.required}
      aria-invalid={rest["aria-invalid"] ?? (field?.invalid || undefined)}
      aria-describedby={rest["aria-describedby"] ?? field?.describedBy}
      className={cx(CONTROL_BASE, "appearance-auto", className)}
    >
      {children}
    </select>
  );
}
