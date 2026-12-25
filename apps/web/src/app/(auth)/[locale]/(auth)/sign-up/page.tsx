import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { fetchEdgeViewer } from "../../../../../lib/http";
import { isLocale } from "../../../../../lib/locale";
import { AuthShell } from "../../../../../modules/auth/auth-shell";
import { resolveSafeAuthNext } from "../../../../../modules/auth/auth-validation";
import { SignUpForm } from "../../../../../modules/auth/sign-up-form";

async function safeViewer(): Promise<boolean> {
  try {
    return (await fetchEdgeViewer(new Headers(await headers()))) !== null;
  } catch {
    return false;
  }
}

export default async function SignUpPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const safeNext = resolveSafeAuthNext(query.next, locale);
  if (await safeViewer()) redirect(safeNext);

  return (
    <AuthShell locale={locale} routePath="/sign-up" nextPath={safeNext}>
      <SignUpForm locale={locale} nextPath={safeNext} />
    </AuthShell>
  );
}
