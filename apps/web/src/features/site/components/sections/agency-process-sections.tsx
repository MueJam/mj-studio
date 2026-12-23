import { Icon } from "@muejam/ui";
import { reasons, workflow } from "../../data/for-agencies";
import { AGENCY_PILOT, formatUsd } from "../../data/plans";

export default function AgencyProcessSections() {
  return (
    <>
      <section id="pilot" className="section agency-pilot" aria-labelledby="pilot-title">
        <div className="container agency-pilot__grid">
          <div className="agency-pilot__copy" data-reveal>
            <h2 id="pilot-title">A founder in the edit with you.</h2>
            <p className="lede">
              The pilot is a working engagement, not a demo call. We take one real client project
              from rough footage to a finished rough cut, then leave your team with a Recipe it can
              repeat.
            </p>
            <div className="agency-pilot__price">
              <span className="agency-pilot__amount">{formatUsd(AGENCY_PILOT.price)}</span>
              <span className="agency-pilot__price-note">one pilot · one project</span>
            </div>
            <div className="agency-pilot__actions">
              <a className="btn btn--primary" href={AGENCY_PILOT.href}>
                {AGENCY_PILOT.cta}
                <Icon name="arrow-right" size={18} />
              </a>
              <a className="arrow-link" href="#agency-faq">
                <span>Read the pilot questions</span>
                <Icon name="arrow-down" size={18} />
              </a>
            </div>
          </div>

          <div className="agency-pilot__card">
            <p className="agency-pilot__card-label">What is included</p>
            <ul className="agency-pilot__list">
              {AGENCY_PILOT.now.map((item) => (
                <li key={item}>
                  <span className="agency-pilot__check" aria-hidden="true">
                    <Icon name="check" size={15} />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="agency-pilot__foot">
              No card charged today. We agree the scope and working terms before you share any
              footage.
            </p>
          </div>
        </div>
      </section>

      <section className="section agency-workflow" aria-labelledby="workflow-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h2 id="workflow-title">Three sessions. One repeatable process.</h2>
            <p className="lede">
              The shape is deliberately simple: understand the project, cut it together, then hand
              the team a process it can run without us.
            </p>
          </div>

          <ol className="agency-workflow__list">
            {workflow.map((item) => (
              <li key={item.index} className="agency-workflow__item">
                <span className="agency-workflow__index">{item.index}</span>
                <h3 className="agency-workflow__title">{item.title}</h3>
                <p className="agency-workflow__body">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section agency-why" aria-labelledby="why-agencies-title">
        <div className="container">
          <div className="section-head" data-reveal>
            <h2 id="why-agencies-title">Less uploading. More editing.</h2>
            <p className="lede">
              Client work has enough moving parts. The editing setup should make the handoff
              simpler, not add another place for footage to live.
            </p>
          </div>

          <div className="agency-why__grid">
            {reasons.map((reason) => (
              <article key={reason.title} className="agency-why__card">
                <span className="agency-why__icon" aria-hidden="true">
                  <Icon name={reason.icon} size={22} />
                </span>
                <h3>{reason.title}</h3>
                <p>{reason.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
