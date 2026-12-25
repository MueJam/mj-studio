import { Badge, Card, CardHeader } from "@muejam/ui";
import { type Locale, localizeHref } from "../i18n";
import type { CheckoutMessages } from "./checkout-page-types";

export function CheckoutSuccessCard({
  locale,
  t,
}: {
  readonly locale: Locale;
  readonly t: CheckoutMessages;
}) {
  return (
    <Card>
      <CardHeader title={<Badge>EGP</Badge>} description={t.successDescription} />
      <div className="mjs-app__row">
        <a className="mj-btn" data-variant="primary" href={localizeHref(locale, "/billing")}>
          {t.backToBilling}
        </a>
        <a className="mj-btn" data-variant="default" href={localizeHref(locale, "/projects")}>
          {t.goToProjects}
        </a>
      </div>
    </Card>
  );
}
