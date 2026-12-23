import { Icon } from "@muejam/ui";

export default function DesignSystemAccessibility() {
  return (
    <section
      id="accessibility"
      className="section ds-section ds-section--deep"
      aria-labelledby="accessibility-title"
    >
      <div className="container">
        <div className="ds-head">
          <h2 id="accessibility-title">The floor, not the finish line.</h2>
          <p className="lede">
            WCAG 2.2 AA is the target. These are the non-negotiables that every new component
            inherits.
          </p>
        </div>

        <ul className="rules-grid">
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Contrast.</strong> Body text meets 4.5:1. Iris and cobalt are never used as text
            on dark; both re-bind to paper inside dark scopes.
          </li>
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Targets.</strong> Primary controls are 44px tall; pointer targets never go below
            24px.
          </li>
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Focus.</strong> Every control has a visible focus ring; dialogs trap focus and
            restore it.
          </li>
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Motion.</strong> Reveals and transitions respect reduced-motion. No essential
            meaning is carried by motion.
          </li>
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Language.</strong> Logical CSS properties; the timeline axis is the only
            explicit LTR exception.
          </li>
          <li>
            <span className="rules-grid__icon" aria-hidden="true">
              <Icon name="check" size={17} />
            </span>
            <strong>Meaning.</strong> No colour-only status. Badges pair colour with text, and diffs
            pair tone with signs.
          </li>
        </ul>

        <div className="ds-preview">
          <p className="ds-preview__text">
            Auth previews test error and success states without sending or storing anything. Links
            to early access pass only an allowlisted <code>?from=</code> value.
          </p>
          <nav className="ds-preview__links" aria-label="Auth preview pages">
            <a className="btn btn--secondary btn--sm" href="/sign-in">
              Sign in preview
            </a>
            <a className="btn btn--secondary btn--sm" href="/sign-up">
              Sign up preview
            </a>
            <a className="btn btn--secondary btn--sm" href="/forgot-password">
              Forgot password preview
            </a>
          </nav>
        </div>

        <div className="ds-close">
          <p>Ready to see the system in motion?</p>
          <a className="btn btn--primary" href="/#demo">
            Open the CutRoom demo
            <Icon name="arrow-right" size={18} />
          </a>
        </div>
      </div>
    </section>
  );
}
