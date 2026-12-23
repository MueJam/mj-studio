import { typeSpecimens } from "../../data/design-system";

export default function DesignSystemType() {
  return (
    <section id="type" className="section ds-section ds-section--deep" aria-labelledby="type-title">
      <div className="container">
        <div className="ds-head">
          <h2 id="type-title">One serif for feeling. One sans for work.</h2>
          <p className="lede">
            Instrument Serif carries the editorial voice. Instrument Sans keeps the interface plain
            and readable. JetBrains Mono is reserved for labels, timecodes and small technical
            notes.
          </p>
        </div>

        <div className="type-specimens">
          {typeSpecimens.map((specimen) => (
            <div key={specimen.name} className="type-row">
              <span className="type-row__label">{specimen.name}</span>
              <p className={specimen.className}>{specimen.sample}</p>
            </div>
          ))}
        </div>

        <div className="type-notes">
          <div>
            <h3>Families</h3>
            <ul>
              <li>
                <strong>Display:</strong> Instrument Serif 400, normal and italic.
              </li>
              <li>
                <strong>Body:</strong> Instrument Sans Variable, Latin subset.
              </li>
              <li>
                <strong>Label:</strong> JetBrains Mono 400, Latin subset.
              </li>
            </ul>
          </div>
          <div>
            <h3>Rules</h3>
            <ul>
              <li>Display sizes use tight leading and negative tracking.</li>
              <li>Body copy stays at 1.6 line-height and 52–60 characters per line.</li>
              <li>Never set long paragraphs in the serif or in mono.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
