import { Icon } from "@muejam/ui";
import { accessSteps } from "../../data/early-access";
import WaitlistForm from "../interactive/waitlist-form";

export default function AccessHero({ endpoint }: { readonly endpoint: string }) {
  return (
    <section className="access-hero ambient-wash" aria-labelledby="access-title">
      <div className="container access-hero__grid">
        <div className="access-hero__copy">
          <h1 id="access-title" className="access-hero__title">
            Save your spot.{" "}
            <span className="italic-accent">
              <em>Bring the footage.</em>
            </span>
          </h1>
          <p className="access-hero__lede">
            Muejam is finishing its first release. Join the list and we will email you when your
            batch opens — with a clear invitation, the final launch terms and no payment taken
            today.
          </p>

          <ul className="access-hero__points">
            <li>
              <span className="access-hero__icon" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
              <span>No card needed today</span>
            </li>
            <li>
              <span className="access-hero__icon" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
              <span>Small batches, opened in order</span>
            </li>
            <li>
              <span className="access-hero__icon" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
              <span>Free plan at launch, zero watermark</span>
            </li>
          </ul>

          <div className="access-hero__steps">
            <p className="access-hero__steps-label">What happens next</p>
            <ol>
              {accessSteps.map((step) => (
                <li key={step.index}>
                  <span className="access-hero__step-index">{step.index}</span>
                  <span>
                    <strong>{step.title}</strong>
                    <span>{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <p className="access-hero__privacy">
            We only email about Muejam early access. Read the <a href="/privacy">privacy note</a>.
          </p>
        </div>

        <div className="access-hero__form" id="waitlist">
          <WaitlistForm endpoint={endpoint} />
        </div>
      </div>
    </section>
  );
}
