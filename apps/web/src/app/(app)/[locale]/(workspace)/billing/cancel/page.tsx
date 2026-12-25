import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../lib/locale";
import { buildNoIndexMetadata } from "../../../../../../lib/seo";
import { getBillingCopy } from "../../../../../../modules/billing/billing-copy";
import { PaymentReturnView } from "../../../../../../modules/billing/payment-return-view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return buildNoIndexMetadata({ locale, title: getBillingCopy(locale).returnCancelTitle });
}

export default async function BillingCancelPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <PaymentReturnView locale={locale} mode="cancel" />;
}
