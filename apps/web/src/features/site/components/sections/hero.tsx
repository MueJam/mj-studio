import { Icon, Picture } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";

export function Hero() {
  return (
    <section className="hero ambient-wash" aria-labelledby="hero-title">
      <div className="container hero__grid">
        <div className="hero__copy">
          <h1 id="hero-title" className="hero__title">
            <span>Cut the dead air.</span>
            <span>Keep the good stuff.</span>
            <span className="hero__title-em">
              <em>Ship it weekly.</em>
            </span>
          </h1>
          <p className="hero__lede">
            Muejam treats video like language — clear, structured, fast. Cut the pauses, caption
            every beat, reuse your look in one click, and keep your footage private on your own
            computer.
          </p>
          <div className="hero__actions">
            <a className="btn btn--primary btn--lg" href="/early-access">
              Get early access
              <Icon name="arrow-right" size={19} />
            </a>
            <a className="btn btn--secondary btn--lg" href="#demo">
              Try a 30-second cut
              <Icon name="arrow-down" size={19} />
            </a>
          </div>
          <ul className="hero__trust" aria-label="Early access notes">
            <li>Founding Creator Pass · $99</li>
            <li>No card needed today</li>
            <li>Free plan at launch, zero watermark</li>
          </ul>
        </div>

        <div className="hero__visual">
          <span className="stamp hero__stamp">Early access · Open</span>

          <div className="hero__arch">
            <div className="hero__arch-frame">
              <Picture
                src={ART.arch}
                alt={ART_ALTS.arch}
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            </div>
            <p className="hero__plate-note">Plate 01 · The worlds you bring</p>
          </div>

          <div className="hero__cairo">
            <div className="hero__cairo-frame">
              <Picture src={ART.cairo} alt={ART_ALTS.cairo} loading="eager" decoding="async" />
            </div>
            <p className="hero__plate-note">Plate 02 · Cairo, Bab Zuwayla</p>
          </div>

          <div
            className="hero__cutcard on-dark"
            role="img"
            aria-label="Illustration of a proposed AI edit: remove four seconds of dead air and add three caption beats, ready for you to apply or discard."
          >
            <div className="hero__cutcard-inner" aria-hidden="true">
              <div className="hero__cutcard-top">
                <span className="hero__cutcard-label">Proposed edit</span>
                <span className="hero__cutcard-time">0:13.5 → 0:09.5</span>
              </div>
              <div className="hero__cutcard-row hero__cutcard-row--remove">
                <span className="hero__cutcard-sign">-</span>
                <span>
                  <strong>Trim dead air</strong>
                  <small>2 pauses · 4.0s shorter</small>
                </span>
              </div>
              <div className="hero__cutcard-row hero__cutcard-row--add">
                <span className="hero__cutcard-sign">+</span>
                <span>
                  <strong>Add 3 caption beats</strong>
                  <small>Clean, readable captions</small>
                </span>
              </div>
              <div className="hero__cutcard-foot">
                <span className="hero__cutcard-apply">Apply edit</span>
                <span className="hero__cutcard-ghost">Discard</span>
                <span className="hero__cutcard-spark" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="container hero__cue">
        <a className="hero__cue-link" href="#why">
          <span>Scroll for the 30-second version</span>
          <span className="hero__cue-line" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

export default Hero;
