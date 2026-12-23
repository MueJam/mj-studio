import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: "default" | "primary" | "ghost";
  readonly iconOnly?: boolean;
  readonly children: ReactNode;
}

export function Button({
  variant = "default",
  iconOnly = false,
  className,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  const classes = ["mj-btn", iconOnly ? "mj-btn-icon" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button type={type} className={classes} data-variant={variant} {...rest}>
      {children}
    </button>
  );
}

export function Badge({ children }: { readonly children: ReactNode }) {
  return <span className="mj-badge">{children}</span>;
}

export function SkipLink({ href, label }: { readonly href: string; readonly label: string }) {
  return (
    <a className="mj-skip-link" href={href}>
      {label}
    </a>
  );
}

export function LiveRegion({ message }: { readonly message: string }) {
  return (
    <div className="mj-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
