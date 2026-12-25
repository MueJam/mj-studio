"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "../../lib/cx";
import { BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS } from "./styles";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  readonly variant?: ButtonVariant;
  readonly loading?: boolean;
  readonly loadingLabel?: ReactNode;
  readonly className?: string;
  readonly children?: ReactNode;
}

export function Button({
  variant = "primary",
  loading = false,
  loadingLabel,
  disabled = false,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <BaseButton
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS[variant], className)}
    >
      {loading ? (
        <LoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
      ) : null}
      <span>{loading && loadingLabel !== undefined ? loadingLabel : children}</span>
    </BaseButton>
  );
}

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "className"> {
  readonly label: string;
  readonly icon: ReactNode;
  readonly variant?: ButtonVariant;
  readonly loading?: boolean;
  readonly className?: string;
}

export function IconButton({
  label,
  icon,
  variant = "secondary",
  loading = false,
  disabled = false,
  className,
  ...rest
}: IconButtonProps) {
  return (
    <BaseButton
      {...rest}
      aria-label={label}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(BUTTON_BASE, BUTTON_VARIANTS[variant], "min-w-11 px-0", className)}
    >
      <span aria-hidden="true" className="inline-flex items-center justify-center">
        {loading ? (
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
        ) : (
          icon
        )}
      </span>
    </BaseButton>
  );
}
