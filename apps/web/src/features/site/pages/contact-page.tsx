import { Button, Card, Field, Notice, PageHeader, Select, TextArea, TextInput } from "@muejam/ui";
import { type FormEvent, useState } from "react";
import { getLocaleDirection, getMessages, type Locale, useLocale } from "../../i18n";

export interface ContactPageProps {
  readonly locale?: Locale;
}

export function ContactPage({ locale }: ContactPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.contact;
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setSubmitted(true);
  }

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={copy.eyebrow} title={copy.title} description={copy.description} />
        <Card>
          {submitted ? <Notice tone="success">{copy.sentNotice}</Notice> : null}
          <form onSubmit={handleSubmit} className="mjs-form">
            <Field label={copy.emailLabel} htmlFor="contact-email">
              <TextInput
                id="contact-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@studio.com"
              />
            </Field>
            <Field label={copy.topicLabel} htmlFor="contact-topic">
              <Select id="contact-topic" name="topic" defaultValue="support">
                <option value="support">
                  {activeLocale === "ar" ? "الدعم الفني" : "Technical support"}
                </option>
                <option value="billing">
                  {activeLocale === "ar" ? "الفوترة والمدفوعات" : "Billing & payments"}
                </option>
                <option value="partnerships">
                  {activeLocale === "ar" ? "الشراكات" : "Creator partnerships"}
                </option>
                <option value="enterprise">
                  {activeLocale === "ar" ? "الشركات" : "Enterprise licensing"}
                </option>
              </Select>
            </Field>
            <Field label={copy.messageLabel} htmlFor="contact-message">
              <TextArea id="contact-message" name="message" rows={5} required />
            </Field>
            <Button type="submit" variant="primary">
              {copy.submitLabel}
            </Button>
          </form>
        </Card>
      </main>
    </div>
  );
}

export default ContactPage;
