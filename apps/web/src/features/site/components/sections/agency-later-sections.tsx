import { FaqList, Icon } from "@muejam/ui";
import { AGENCY_FAQS } from "../../data/faqs";
import { AGENCY_PILOT, formatUsd } from "../../data/plans";

export default function AgencyLaterSections() {
  return (
    <>
      <section
        className="agency-later on-dark on-oxblood ambient-wash ambient-wash--oxblood"
        aria-labelledby="agency-later-title"
      >
        <div className="container agency-later__grid">
          <div data-reveal>
            <h2 id="agency-later-title">The Studio workspace is next.</h2>
            <p className="lede">
              Pilot agencies get first access and help shape it. These are planned for the full
              Studio release — we will not pretend they are available today.
            </p>
          </div>
          <div className="agency-later__card">
            <p className="agency-later__price">
              <span>{formatUsd(AGENCY_PILOT.studioMonthly)}</span> / month
            </p>
            <p className="agency-later__price-note">
              Planned · {AGENCY_PILOT.seats} seats · {formatUsd(AGENCY_PILOT.studioAnnualTotal)}{" "}
              billed yearly
            </p>
            <ul className="agency-later__list">
              {AGENCY_PILOT.atFullLaunch.map((item) => (
                <li key={item}>
                  <span className="agency-later__check" aria-hidden="true">
                    <Icon name="check" size={15} />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
              <li>
                <span className="agency-later__check" aria-hidden="true">
                  <Icon name="check" size={15} />
                </span>
                <span>Extra seats for {formatUsd(AGENCY_PILOT.extraSeatMonthly)} / month each</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section id="agency-faq" className="section agency-faq" aria-labelledby="agency-faq-title">
        <div className="container agency-faq__grid">
          <div className="agency-faq__intro" data-reveal>
            <h2 id="agency-faq-title">The practical details.</h2>
            <p className="lede">
              NDAs, scope, timing and what happens at full launch. If your question is not here, ask
              it in the pilot application.
            </p>
            <a className="arrow-link arrow-link--iris" href={AGENCY_PILOT.href}>
              <span>Apply for an agency pilot</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </div>
          <div data-reveal>
            <FaqList items={AGENCY_FAQS} groupName="faq-agency" />
          </div>
        </div>
      </section>
    </>
  );
}
