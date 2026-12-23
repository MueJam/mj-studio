import { Icon } from "@muejam/ui";

export default function DesignSystemComponents() {
  return (
    <section id="components" className="section ds-section" aria-labelledby="components-title">
      <div className="container">
        <div className="ds-head">
          <h2 id="components-title">Quiet controls, obvious actions.</h2>
          <p className="lede">
            Primary actions use iris with white text. Secondary actions stay outlined. Every
            interactive target is at least 44px tall on touch, with a visible iris focus ring on
            light surfaces.
          </p>
        </div>

        <div className="component-grid">
          <div className="component-card">
            <h3>Buttons</h3>
            <div className="component-card__row">
              <button className="btn btn--primary" type="button">
                Primary action <Icon name="arrow-right" size={18} />
              </button>
              <button className="btn btn--secondary" type="button">
                Secondary
              </button>
              <button className="btn btn--ghost" type="button">
                Ghost
              </button>
              <button className="btn btn--primary" type="button" disabled>
                Disabled
              </button>
            </div>
            <p>
              Primary is iris. On dark or oxblood, the on-dark scope flips it to paper with ink
              text.
            </p>
          </div>

          <div className="component-card">
            <h3>Badges</h3>
            <div className="component-card__row">
              <span className="badge badge--iris">Planned launch</span>
              <span className="badge badge--cobalt">Pace · Tight</span>
              <span className="badge badge--warm">Captions · Bold</span>
              <span className="badge badge--solid">Founding pass</span>
              <span className="badge badge--on-dark badge--ink">On dark</span>
            </div>
            <p>
              Badges are labels, not buttons. Iris marks actions; cobalt marks editorial voice. Keep
              them short and never rely on colour alone.
            </p>
          </div>

          <div className="component-card">
            <h3>Stamps &amp; annotations</h3>
            <div className="component-card__row">
              <span className="stamp stamp--tilt-left">Early access · Open</span>
              <span className="stamp stamp--solid stamp--tilt-right">Build log</span>
            </div>
            <p>
              Squared-off mono stamps for status and annotation. They rotate by a token, never
              animate, and invert to paper inside dark scopes.
            </p>
            <div className="ds-founder-line">
              <p>
                <strong>Muejam</strong> comes from the Arabic
                <span className="ds-arabic" lang="ar" dir="rtl">
                  معجم
                </span>{" "}
                (<em>muʿjam</em>) — a lexicon.
              </p>
            </div>
          </div>

          <div className="component-card">
            <h3>Form field</h3>
            <label className="ds-field">
              <span className="ds-field__label">Email address</span>
              <input className="ds-field__input" type="email" placeholder="you@example.com" />
              <span className="ds-field__hint">We only email about early access.</span>
            </label>
            <label className="ds-field">
              <span className="ds-field__label">I publish as</span>
              <select className="ds-field__input">
                <option>A solo creator</option>
                <option>An editor for clients</option>
                <option>An agency or team</option>
              </select>
            </label>
          </div>

          <div className="component-card">
            <h3>Focus and targets</h3>
            <p>
              The focus ring is 2px iris with a 2px offset on light surfaces. On dark surfaces it
              flips to paper. Icon-only buttons are 44×44px; inline links keep a 44px hit area where
              they sit alone.
            </p>
            <button className="btn btn--secondary" type="button">
              Tab to me
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
