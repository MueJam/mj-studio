import { AUTH_COPY } from "./data/auth";
import ForgotPasswordPage from "./pages/forgot-password";
import SignInPage from "./pages/sign-in";
import SignUpPage from "./pages/sign-up";
import type { SiteRouteMeta } from "./routes-types";

export const authRoutes: readonly SiteRouteMeta[] = [
  {
    path: "/sign-in",
    file: "sign-in.html",
    title: AUTH_COPY["sign-in"].documentTitle,
    description: AUTH_COPY["sign-in"].metaDescription,
    ogImage: "/og/home.png",
    noindex: true,
    Component: SignInPage,
  },
  {
    path: "/sign-up",
    file: "sign-up.html",
    title: AUTH_COPY["sign-up"].documentTitle,
    description: AUTH_COPY["sign-up"].metaDescription,
    ogImage: "/og/home.png",
    noindex: true,
    Component: SignUpPage,
  },
  {
    path: "/forgot-password",
    file: "forgot-password.html",
    title: AUTH_COPY["forgot-password"].documentTitle,
    description: AUTH_COPY["forgot-password"].metaDescription,
    ogImage: "/og/home.png",
    noindex: true,
    Component: ForgotPasswordPage,
  },
];
