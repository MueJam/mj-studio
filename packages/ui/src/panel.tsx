import type { ReactNode } from "react";

export interface PanelProps {
  readonly ariaLabel: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Panel({ ariaLabel, className, children }: PanelProps) {
  const cls = className !== undefined ? `mj-panel ${className}` : "mj-panel";
  return (
    <section className={cls} aria-label={ariaLabel}>
      {children}
    </section>
  );
}

export interface PanelHeaderProps {
  readonly title: string;
  readonly children?: ReactNode;
}

export function PanelHeader({ title, children }: PanelHeaderProps) {
  return (
    <header className="mj-panel-header">
      <span>{title}</span>
      {children !== undefined ? <span className="mj-studio-bar-spacer" /> : null}
      {children}
    </header>
  );
}

export interface PanelBodyProps {
  readonly children: ReactNode;
}

export function PanelBody({ children }: PanelBodyProps) {
  return <div className="mj-panel-body">{children}</div>;
}
