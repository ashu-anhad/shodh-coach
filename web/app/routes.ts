import { index, layout, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  // Public marketing site (pre-rendered where static).
  layout("routes/public.tsx", [
    index("routes/home.tsx"),
    route("roadmap", "routes/roadmap.tsx"),
    route("courses", "routes/courses.tsx"),
    route("courses/:slug", "routes/course.tsx"),
    route("bundles/:slug", "routes/bundle.tsx"),
    route("pricing", "routes/pricing.tsx"),
    route("live", "routes/live.tsx"),
    route("live/:slug", "routes/live-session.tsx"),
    route("about", "routes/about.tsx"),
    route("contact", "routes/contact.tsx"),
    route("legal/:page", "routes/legal.tsx"),
    route("verify/:certificateNo", "routes/verify.tsx"),
    route("cart", "routes/cart.tsx"),
  ]),

  // Auth: centred card, no app chrome.
  layout("routes/auth.tsx", [
    route("login", "routes/login.tsx"),
    route("signup", "routes/signup.tsx"),
    route("verify-email", "routes/verify-email.tsx"),
    route("forgot-password", "routes/forgot-password.tsx"),
    route("reset-password", "routes/reset-password.tsx"),
  ]),

  // Learner app: requires a logged-in, onboarded user (guard in routes/app.tsx).
  layout("routes/app.tsx", [
    route("onboarding", "routes/onboarding.tsx"),
    route("dashboard", "routes/dashboard.tsx"),
    route("learn/:courseSlug/:lessonId?", "routes/learn.tsx"),
    route("my-roadmap", "routes/my-roadmap.tsx"),
    route("sessions", "routes/sessions.tsx"),
    route("orders", "routes/orders.tsx"),
    route("orders/:orderNo", "routes/order.tsx"),
    route("certificates", "routes/certificates.tsx"),
    route("account", "routes/account.tsx"),
    route("checkout", "routes/checkout.tsx"),
    route("checkout/:orderNo/status", "routes/checkout-status.tsx"),
  ]),

  // Admin back office: requires a staff permission (guard in routes/admin.tsx).
  // Module 11 replaces the single placeholder with the real admin pages.
  layout("routes/admin.tsx", [route("admin/*", "routes/admin-home.tsx")]),

  // 404.
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
