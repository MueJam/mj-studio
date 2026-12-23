import BaseLayout from "../components/layout/base-layout";
import AuthPreview from "../components/sections/auth-preview";
import { AUTH_COPY } from "../data/auth";

const copy = AUTH_COPY["sign-up"];

export default function SignUpPage() {
  return (
    <BaseLayout
      title={copy.documentTitle}
      description={copy.metaDescription}
      path="/sign-up"
      noindex
    >
      <AuthPreview mode="sign-up" />
    </BaseLayout>
  );
}
