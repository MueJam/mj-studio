import type { ReactNode } from "react";

export interface LegalShellProps {
  readonly title: string;
  readonly accent?: string;
  readonly intro: string;
  readonly updated: string;
  readonly children?: ReactNode;
}

export function LegalShell({ title, accent, intro, updated, children }: LegalShellProps) {
  return (
    <>
      <section className="legal-hero ambient-wash" aria-labelledby="legal-title">
        <div className="container--prose">
          <h1 id="legal-title" className="legal-hero__title">
            {title}
            {accent && (
              <span className="legal-hero__accent">
                {" "}
                <em>{accent}</em>
              </span>
            )}
          </h1>
          <p className="legal-hero__intro">{intro}</p>
          <p className="legal-hero__updated">Last updated: {updated}</p>
        </div>
      </section>

      <section className="section legal-section">
        <div className="container--prose legal-prose">{children}</div>
      </section>
    </>
  );
}

export default LegalShell;
