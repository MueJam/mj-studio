import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildNoIndexMetadata } from "../../../../../lib/seo";
import { getBillingCopy } from "../../../../../modules/billing/billing-copy";
import { CheckoutView } from "../../../../../modules/billing/checkout-view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return buildNoIndexMetadata({ locale, title: getBillingCopy(locale).checkoutTitle });
}

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ product?: string | string[] }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const rawProduct = typeof query.product === "string" ? query.product : null;
  return <CheckoutView locale={locale} rawProduct={rawProduct} />;
}
