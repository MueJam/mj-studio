import BaseLayout from "../components/layout/base-layout";
import AuthPreview from "../components/sections/auth-preview";
import { AUTH_COPY } from "../data/auth";

const copy = AUTH_COPY["forgot-password"];

export default function ForgotPasswordPage() {
  return (
    <BaseLayout
      title={copy.documentTitle}
      description={copy.metaDescription}
      path="/forgot-password"
      noindex
    >
      <AuthPreview mode="forgot-password" />
    </BaseLayout>
  );
}
