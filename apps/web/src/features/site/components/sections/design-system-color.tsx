import { colors, contrast, contrastPairs } from "../../data/design-system";
import { cx } from "../../lib/cx";

export default function DesignSystemColor() {
  return (
    <section id="color" className="section ds-section" aria-labelledby="color-title">
      <div className="container">
        <div className="ds-head">
          <h2 id="color-title">Paper, ink, iris, cobalt, oxblood.</h2>
          <p className="lede">
            Iris is sampled from the logo at #4300DB and owns actions, links and focus. Cobalt
            (#1F408A) is the one Neo-Cairo editorial accent, sampled from the Bab Zuwayla plate.
            Both are light-surface colours: never use iris or cobalt for text, borders or focus
            rings on ink, stage or oxblood.
          </p>
        </div>

        <ul className="swatch-grid">
          {colors.map((color) => (
            <li key={color.token} className="swatch">
              <span className="swatch__chip" data-token={color.token} aria-hidden="true" />
              <span className="swatch__meta">
                <strong>{color.name}</strong>
                <span>{color.value}</span>
                <span className="swatch__role">{color.role}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="contrast-panel">
          <div className="contrast-panel__head">
            <h3>Contrast checks</h3>
            <p>
              Ratios calculated from the sRGB values above. AA body text needs 4.5:1; large text
              needs 3:1.
            </p>
          </div>
          <ul className="contrast-list">
            {contrastPairs.map((pair) => {
              const ratio = Number(contrast(pair.fg, pair.bg));
              return (
                <li key={pair.label}>
                  <span className="contrast-list__sample" data-pair={pair.label} aria-hidden="true">
                    {ratio >= 3 ? "Aa" : <span className="contrast-list__sample-mark"></span>}
                  </span>
                  <span className="contrast-list__label">{pair.label}</span>
                  <span className="contrast-list__ratio">{ratio.toFixed(2)}:1</span>
                  <span className={cx(["contrast-list__verdict", { "is-pass": ratio >= 4.5 }])}>
                    {ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "Fail"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
