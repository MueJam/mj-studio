import { PublicRecipePage } from "../recipes/public-recipe-page";

export { ResetPasswordPage } from "./reset-password-page";
export { VerifyEmailPage } from "./verify-email-page";

export function RecipeDetailPage({ slug }: { readonly slug: string }) {
  return <PublicRecipePage slug={slug} />;
}
