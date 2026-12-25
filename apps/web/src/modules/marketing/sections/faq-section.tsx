"use client";

import { Accordion } from "../../../components/ui/accordion";
import type { LocalizedFaq } from "../../../lib/i18n/types";

export interface FaqSectionProps {
  readonly id?: string;
  readonly heading: string;
  readonly items: readonly LocalizedFaq[];
}

export function FaqSection({ id = "faq", heading, items }: FaqSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="bg-paper-raised">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-8 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-24">
        <div className="lg:col-span-4">
          <h2 id={`${id}-heading`} className="m-0 text-h2 font-bold text-ink">
            {heading}
          </h2>
        </div>
        <div className="lg:col-span-8">
          <Accordion
            label={heading}
            items={items.map((item, index) => ({
              id: `${id}-item-${index}`,
              title: item.question,
              content: <p className="m-0 leading-relaxed text-ink">{item.answer}</p>,
            }))}
          />
        </div>
      </div>
    </section>
  );
}
