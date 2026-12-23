import { FaqList, Icon } from "@muejam/ui";
import { accessFaqs } from "../../data/early-access";
import { AGENCY_PILOT, FOUNDING_PASS, formatUsd } from "../../data/plans";

export default function AccessPasses() {
  return (
    <>
      <section className="section access-passes" aria-labelledby="access-passes-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h2 id="access-passes-title">
              Start with an email. Reserve a pass only if you're ready.
            </h2>
            <p className="lede">
              The list is the same either way. Joining is free and takes one field; picking a pass
              below only tells us what you are interested in. Nothing charges you or locks you in.
            </p>
          </div>

          <div className="access-passes__grid">
            <article className="pass-card pass-card--updates">
              <div className="pass-card__head">
                <span className="badge badge--iris">Launch updates</span>
                <p className="pass-card__price">
                  Free <span>forever</span>
                </p>
              </div>
              <p className="pass-card__body">
                Just want to know when the doors open? Add your email, pick “Launch updates” in the
                form, and start on the Free plan when early access arrives.
              </p>
              <a className="btn btn--secondary" href="/early-access?plan=updates">
                Join for updates
                <Icon name="arrow-right" size={18} />
              </a>
              <p className="pass-card__note">One email when your batch opens</p>
            </article>

            <article className="pass-card pass-card--founder">
              <div className="pass-card__head">
                <span className="badge badge--solid">Founding Creator Pass</span>
                <p className="pass-card__price">
                  {formatUsd(FOUNDING_PASS.price)} <span>first year</span>
                </p>
              </div>
              <p className="pass-card__body">
                A full year of Creator, normally {formatUsd(FOUNDING_PASS.normalPrice)}, plus a
                done-with-you rough cut for one video. {FOUNDING_PASS.seatsPerBatch} seats per
                batch.
              </p>
              <a className="btn btn--primary" href="/early-access?plan=founder">
                Request a Founding seat
                <Icon name="arrow-right" size={18} />
              </a>
              <p className="pass-card__note">No card charged today</p>
            </article>

            <article className="pass-card pass-card--agency">
              <div className="pass-card__head">
                <span className="badge badge--warm">Agency Pilot</span>
                <p className="pass-card__price">
                  {formatUsd(AGENCY_PILOT.price)} <span>one pilot</span>
                </p>
              </div>
              <p className="pass-card__body">
                A founder-led pilot on one real client project: a custom Recipe and Brand Kit,{" "}
                {AGENCY_PILOT.credits.toLocaleString("en-US")} AI credits and {AGENCY_PILOT.sync} of
                private sync.
              </p>
              <a className="btn btn--secondary" href="/early-access?plan=agency">
                Apply for an agency pilot
                <Icon name="arrow-right" size={18} />
              </a>
              <p className="pass-card__note">We agree scope before any footage is shared</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section access-faq" aria-labelledby="access-faq-title">
        <div className="container access-faq__grid">
          <div className="access-faq__intro" data-reveal>
            <h2 id="access-faq-title">No mystery queue.</h2>
            <p className="lede">
              What joining means, what it does not mean, and how the first batches work.
            </p>
            <a className="arrow-link arrow-link--iris" href="/pricing">
              <span>See the planned pricing</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </div>
          <div>
            <FaqList items={accessFaqs} groupName="faq-access" />
          </div>
        </div>
      </section>

      <section className="access-close">
        <div className="container access-close__inner">
          <p className="access-close__line">
            The first cut is the hardest. <em>Let's make it lighter.</em>
          </p>
          <a className="btn btn--secondary" href="#waitlist">
            Back to the form
            <Icon name="arrow-down" size={18} />
          </a>
        </div>
      </section>
    </>
  );
}
