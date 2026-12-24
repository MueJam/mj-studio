import type { ReactNode } from "react";

export function Card({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <section className={["mj-card", className ?? ""].filter(Boolean).join(" ")}>{children}</section>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <header className="mj-card__header">
      <div>
        <h2 className="mj-card__title">{title}</h2>
        {description ? <p className="mj-card__description">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}
