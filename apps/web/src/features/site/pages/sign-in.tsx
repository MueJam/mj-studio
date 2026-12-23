import BaseLayout from "../components/layout/base-layout";
import AuthPreview from "../components/sections/auth-preview";
import { AUTH_COPY } from "../data/auth";

const copy = AUTH_COPY["sign-in"];

export default function SignInPage() {
  return (
    <BaseLayout
      title={copy.documentTitle}
      description={copy.metaDescription}
      path="/sign-in"
      noindex
    >
      <AuthPreview mode="sign-in" />
    </BaseLayout>
  );
}
