import { FaqList, Icon } from "@muejam/ui";
import { PRICING_FAQS } from "../../data/faqs";
import { AGENCY_PILOT, CREDIT_RATES, formatUsd } from "../../data/plans";
import { cx } from "../../lib/cx";

export default function PricingDetails() {
  return (
    <>
      <section className="section credits" aria-labelledby="credits-title">
        <div className="container credits__grid">
          <div className="credits__intro" data-reveal>
            <h2 id="credits-title">Pay for cloud AI only when you use it.</h2>
            <p className="lede">
              Editing, captions and local exports run on your computer and cost zero credits.
              Credits are for optional cloud steps — and you always see the cost before a step runs.
            </p>
            <a className="arrow-link arrow-link--iris" href="#pricing-faq">
              <span>Read the pricing questions</span>
              <Icon name="arrow-down" size={18} />
            </a>
          </div>

          <div className="credits__table-wrap" data-reveal>
            <table className="credit-table">
              <caption className="visually-hidden">AI credit costs for common actions</caption>
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Where it runs</th>
                </tr>
              </thead>
              <tbody>
                {CREDIT_RATES.map((rate) => (
                  <tr key={rate.action}>
                    <th scope="row">{rate.action}</th>
                    <td>
                      <span
                        className={cx([
                          "credit-table__cost",
                          { "credit-table__cost--free": rate.cost === "0 credits" },
                        ])}
                      >
                        {rate.cost}
                      </span>
                    </td>
                    <td>{rate.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="agency-strip-section" aria-labelledby="agency-strip-title">
        <div className="container">
          <div className="agency-strip on-dark">
            <div className="agency-strip__copy">
              <h2 id="agency-strip-title" className="agency-strip__title">
                {AGENCY_PILOT.name} <span>{formatUsd(AGENCY_PILOT.price)}</span>
              </h2>
              <p className="agency-strip__body">
                One real client project, a custom Recipe and Brand Kit,{" "}
                {AGENCY_PILOT.credits.toLocaleString("en-US")} AI credits and {AGENCY_PILOT.sync} of
                private sync. Built around editing on your machines, with an NDA-friendly working
                agreement.
              </p>
            </div>
            <div className="agency-strip__actions">
              <a className="btn btn--primary" href={AGENCY_PILOT.href}>
                {AGENCY_PILOT.cta}
                <Icon name="arrow-right" size={18} />
              </a>
              <a className="arrow-link" href="/for-agencies">
                <span>How the pilot works</span>
                <Icon name="arrow-right" size={18} />
              </a>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing-faq" className="section pricing-faq" aria-labelledby="pricing-faq-title">
        <div className="container pricing-faq__grid">
          <div className="pricing-faq__intro" data-reveal>
            <h2 id="pricing-faq-title">Before you decide.</h2>
            <p className="lede">
              Clear answers about launch prices, credits, cancellation and the Agency Pilot. If
              something is still unclear, ask us before you join.
            </p>
            <a className="arrow-link arrow-link--iris" href="/early-access">
              <span>Join the early-access list</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </div>
          <div data-reveal>
            <FaqList items={PRICING_FAQS} groupName="faq-pricing" />
          </div>
        </div>
      </section>
    </>
  );
}
