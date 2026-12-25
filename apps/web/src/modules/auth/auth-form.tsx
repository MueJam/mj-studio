"use client";

import type { Locale } from "../../lib/locale";
import { SignInForm } from "./sign-in-form";

export interface AuthFormProps {
  readonly locale: Locale;
  readonly nextPath?: string;
}

export function AuthForm({ locale, nextPath }: AuthFormProps) {
  return <SignInForm locale={locale} nextPath={nextPath} />;
}
