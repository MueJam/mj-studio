import { FaqList, Icon } from "@muejam/ui";
import { HOME_FAQS } from "../../data/faqs";

export default function FaqSection() {
  return (
    <section className="section faq-section" aria-labelledby="faq-title">
      <div className="container faq-section__grid">
        <div className="faq-section__intro" data-reveal>
          <h2 id="faq-title">Questions, answered.</h2>
          <p className="lede">
            Straight answers about privacy, pricing and what the editor does on its own.
          </p>
          <a className="arrow-link arrow-link--iris" href="/sign-up">
            <span>Create your account</span>
            <Icon name="arrow-right" size={18} />
          </a>
        </div>

        <div data-reveal>
          <FaqList items={HOME_FAQS} groupName="faq-home" />
        </div>
      </div>
    </section>
  );
}
