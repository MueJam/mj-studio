import type { ReactNode } from "react";

export type NoticeTone = "info" | "success" | "error";

export function Notice({
  tone = "info",
  children,
}: {
  readonly tone?: NoticeTone;
  readonly children: ReactNode;
}) {
  return (
    <p className="mj-notice" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly body: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="mj-empty">
      {icon ? (
        <span className="mj-empty__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <h3 className="mj-empty__title">{title}</h3>
      <p className="mj-empty__body">{body}</p>
      {action ? <div className="mj-empty__action">{action}</div> : null}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { readonly label?: string }) {
  return (
    <span className="mj-spinner" role="status">
      <span className="mj-spinner__dial" aria-hidden="true" />
      <span className="mj-visually-hidden">{label}</span>
    </span>
  );
}
