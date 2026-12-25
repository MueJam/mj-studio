import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { fetchEdgeViewer } from "../../../../../lib/http";
import { isLocale } from "../../../../../lib/locale";
import { AuthShell } from "../../../../../modules/auth/auth-shell";
import { resolveSafeAuthNext } from "../../../../../modules/auth/auth-validation";
import { SignInForm } from "../../../../../modules/auth/sign-in-form";

async function safeViewer(): Promise<boolean> {
  try {
    return (await fetchEdgeViewer(new Headers(await headers()))) !== null;
  } catch {
    return false;
  }
}

export default async function SignInPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string; verified?: string; reset?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const safeNext = resolveSafeAuthNext(query.next, locale);
  if (await safeViewer()) redirect(safeNext);
  const banner = query.verified === "1" ? "verified" : query.reset === "1" ? "reset" : null;

  return (
    <AuthShell locale={locale} routePath="/sign-in" nextPath={safeNext}>
      <SignInForm locale={locale} nextPath={safeNext} banner={banner} />
    </AuthShell>
  );
}
