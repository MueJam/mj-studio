import { lazy } from "react";
import { BillingReturnPage } from "../features/app/billing-pages";
import { RecipeDetailPage, ResetPasswordPage, VerifyEmailPage } from "../features/app/extra-pages";
import { NewProjectPage } from "../features/app/projects-pages";

const ToolsHubPage = lazy(() =>
  import("../features/tools/tools-hub-page").then((m) => ({ default: m.ToolsHubPage })),
);
const ToolWorkspacePage = lazy(() =>
  import("../features/tools/tool-workspace-page").then((m) => ({ default: m.ToolWorkspacePage })),
);
const ProjectDetailPage = lazy(() =>
  import("../features/creation-chat/project-detail-page").then((m) => ({
    default: m.ProjectDetailPage,
  })),
);
const CreationChatPage = lazy(() =>
  import("../features/creation-chat/creation-chat-page").then((m) => ({
    default: m.CreationChatPage,
  })),
);
const VoiceDemoPage = lazy(() =>
  import("../features/demo/voice-demo-page").then((m) => ({ default: m.VoiceDemoPage })),
);
const AiDemoPage = lazy(() =>
  import("../features/demo/ai-demo-page").then((m) => ({ default: m.AiDemoPage })),
);
const YouTubePage = lazy(() =>
  import("../features/youtube/youtube-page").then((m) => ({ default: m.YouTubePage })),
);
const CheckoutPage = lazy(() =>
  import("../features/app/checkout-page").then((m) => ({ default: m.CheckoutPage })),
);
const AdminPaymentsPage = lazy(() =>
  import("../features/app/admin-payments-page").then((m) => ({ default: m.AdminPaymentsPage })),
);
const AboutPage = lazy(() =>
  import("../features/site/pages/about-page").then((m) => ({ default: m.AboutPage })),
);
const ComparePage = lazy(() =>
  import("../features/site/pages/compare-page").then((m) => ({ default: m.ComparePage })),
);
const ContactPage = lazy(() =>
  import("../features/site/pages/contact-page").then((m) => ({ default: m.ContactPage })),
);
const CreatorsDirectoryPage = lazy(() =>
  import("../features/site/pages/creators-pages").then((m) => ({
    default: m.CreatorsDirectoryPage,
  })),
);
const CreatorProfilePage = lazy(() =>
  import("../features/site/pages/creators-pages").then((m) => ({ default: m.CreatorProfilePage })),
);
const DocsPage = lazy(() =>
  import("../features/site/pages/docs-page").then((m) => ({ default: m.DocsPage })),
);
const LegalPage = lazy(() =>
  import("../features/site/pages/legal-page").then((m) => ({ default: m.LegalPage })),
);
const TextToSpeechProductPage = lazy(() =>
  import("../features/site/pages/product-pages").then((m) => ({
    default: m.TextToSpeechProductPage,
  })),
);
const VoiceCloningProductPage = lazy(() =>
  import("../features/site/pages/product-pages").then((m) => ({
    default: m.VoiceCloningProductPage,
  })),
);
const ContentCreatorsSolutionPage = lazy(() =>
  import("../features/site/pages/solution-pages").then((m) => ({
    default: m.ContentCreatorsSolutionPage,
  })),
);
const MarketersSolutionPage = lazy(() =>
  import("../features/site/pages/solution-pages").then((m) => ({
    default: m.MarketersSolutionPage,
  })),
);

export const EXACT_ROUTES: Readonly<Record<string, () => React.JSX.Element>> = {
  "/projects/new": () => <NewProjectPage />,
  "/billing/success": () => <BillingReturnPage outcome="success" />,
  "/billing/cancel": () => <BillingReturnPage outcome="cancel" />,
  "/auth/reset-password": () => <ResetPasswordPage />,
  "/auth/verify-email": () => <VerifyEmailPage />,
  "/tools": () => <ToolsHubPage />,
  "/demo": () => <VoiceDemoPage />,
  "/ai-demo": () => <AiDemoPage />,
  "/youtube": () => <YouTubePage />,
  "/checkout": () => <CheckoutPage mode="checkout" />,
  "/payment/success": () => <CheckoutPage mode="payment-success" />,
  "/subscription": () => <CheckoutPage mode="subscription" />,
  "/admin/payments": () => <AdminPaymentsPage />,
  "/about": () => <AboutPage />,
  "/compare": () => <ComparePage />,
  "/contact": () => <ContactPage />,
  "/creators": () => <CreatorsDirectoryPage />,
  "/docs": () => <DocsPage />,
  "/legal": () => <LegalPage />,
  "/products/text-to-speech": () => <TextToSpeechProductPage />,
  "/products/voice-cloning": () => <VoiceCloningProductPage />,
  "/solutions/content-creators": () => <ContentCreatorsSolutionPage />,
  "/solutions/marketers": () => <MarketersSolutionPage />,
};

export function renderDynamicRoute(pathname: string): React.JSX.Element | null {
  const toolMatch = pathname.match(/^\/tools\/([^/]+)$/);
  if (toolMatch?.[1]) return <ToolWorkspacePage toolId={toolMatch[1]} />;

  const createMatch = pathname.match(/^\/projects\/([^/]+)\/create$/);
  if (createMatch?.[1] && createMatch[1] !== "new") {
    return <CreationChatPage projectId={createMatch[1]} />;
  }

  const projectMatch = pathname.match(/^\/projects\/([^/]+)$/);
  if (projectMatch?.[1] && projectMatch[1] !== "new") {
    return <ProjectDetailPage projectId={projectMatch[1]} />;
  }

  const creatorMatch = pathname.match(/^\/creators\/([^/]+)$/);
  if (creatorMatch?.[1]) return <CreatorProfilePage slug={creatorMatch[1]} />;

  if (pathname.startsWith("/r/")) {
    return <RecipeDetailPage slug={pathname.slice(3).split("/")[0] ?? ""} />;
  }
  return null;
}
