import type { ReactNode } from "react";

export interface PageHeaderProps {
  readonly eyebrow?: string;
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <header className="mj-page-head">
      <div className="mj-page-head__copy">
        {eyebrow ? <p className="mj-page-head__eyebrow">{eyebrow}</p> : null}
        <h1 className="mj-page-head__title">{title}</h1>
        {description ? <p className="mj-page-head__description">{description}</p> : null}
      </div>
      {actions ? <div className="mj-page-head__actions">{actions}</div> : null}
    </header>
  );
}
