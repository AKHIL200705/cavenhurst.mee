import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";

import appCss from "../styles.css?url";
import { CRITICAL_CSS } from "@/lib/critical-css";
import hero from "@/assets/hero-urban-motion.webp";
import heroSm from "@/assets/hero-urban-motion-sm.webp";
import { StoreProvider } from "@/lib/store";
import { AuthProvider } from "@/lib/auth";
import { AnnouncementBar, Header } from "@/components/site/Header";
import { BottomNav, Footer } from "@/components/site/Footer";
import { Button } from "@/components/ui/button";
import { PageTransition } from "@/components/ui/page-transition";
import {
  accountDestination,
  gateNeedsRedirect,
  isAccountGatedRoute,
  sanitizeReturnTo,
} from "@/lib/welcome";

const LazyToaster = lazy(() =>
  import("@/components/ui/sonner").then((m) => ({ default: m.Toaster })),
);
import {
  DEFAULT_OG_IMAGE_PATH,
  DEFAULT_SITE_DESCRIPTION,
  SITE_NAME,
  absoluteUrl,
  organizationJsonLd,
  serializeJsonLd,
} from "@/lib/seo";

/** Set while the welcome screen is on screen, so the gate never skips it. */
let welcomeShown = false;
export function markWelcomeShown() {
  welcomeShown = true;
}
export function resetWelcomeShown() {
  welcomeShown = false;
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error("Route error:", error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Montserrat:wght@400;500;600;700;800&family=Cormorant+Garamond:ital,wght@0,500;1,500&family=IBM+Plex+Mono:wght@400;600;700&display=swap";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => {
    const gscVerification = (
      (import.meta.env["VITE_GOOGLE_SITE_VERIFICATION"] as string | undefined) ||
      (typeof process !== "undefined"
        ? process.env["GOOGLE_SITE_VERIFICATION"] || process.env["VITE_GOOGLE_SITE_VERIFICATION"]
        : undefined) ||
      ""
    )
      .replace(/^["']|["']$/g, "")
      .trim();

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { name: "theme-color", content: "#031323" },
        ...(gscVerification
          ? [{ name: "google-site-verification", content: gscVerification }]
          : []),
        { title: "CAVENHUSRT — Premium Apparel for Everyday Movement" },
        { name: "description", content: DEFAULT_SITE_DESCRIPTION },
        { name: "robots", content: "index, follow, max-image-preview:large" },
        { property: "og:site_name", content: SITE_NAME },
        { property: "og:locale", content: "en_IN" },
        { property: "og:type", content: "website" },
        { property: "og:image", content: absoluteUrl(DEFAULT_OG_IMAGE_PATH) },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: absoluteUrl(DEFAULT_OG_IMAGE_PATH) },
      ],
      links: [
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        ...(import.meta.env.DEV ? [{ rel: "stylesheet", href: appCss }] : []),
        { rel: "icon", href: "/favicon.png", type: "image/png" },
        { rel: "apple-touch-icon", href: "/favicon.png" },
        { rel: "manifest", href: "/site.webmanifest" },
      ],
      scripts: [
        {
          type: "application/ld+json",
          children: serializeJsonLd(organizationJsonLd()),
        },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const isHome = useRouterState({ select: (s) => s.location.pathname === "/" });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {isHome && (
          <>
            <link
              rel="preload"
              as="image"
              href={heroSm}
              media="(max-width: 767px)"
              fetchPriority="high"
            />
            <link
              rel="preload"
              as="image"
              href={hero}
              media="(min-width: 768px)"
              fetchPriority="high"
            />
          </>
        )}
        <HeadContent />
        {!import.meta.env.DEV && (
          <style id="caven-critical-css" dangerouslySetInnerHTML={{ __html: CRITICAL_CSS }} />
        )}
        <noscript>
          {!import.meta.env.DEV && <link rel="stylesheet" href={appCss} />}
          <link rel="stylesheet" href={GOOGLE_FONTS_URL} />
        </noscript>
        {/* Non-blocking stylesheet & font injection + pre-paint auth-check gate */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
  try{
    if(!document.getElementById('caven-app-css')&&!${JSON.stringify(import.meta.env.DEV)}){
      document.documentElement.classList.add('caven-css-pending');
      var ac=document.createElement('link');
      ac.id='caven-app-css';
      ac.rel='stylesheet';
      ac.media='print';
      ac.href=${JSON.stringify(appCss)};
      ac.onload=function(){
        this.media='all';
        requestAnimationFrame(function(){
          requestAnimationFrame(function(){
            document.documentElement.classList.remove('caven-css-pending');
          });
        });
      };
      document.head.appendChild(ac);
      setTimeout(function(){document.documentElement.classList.remove('caven-css-pending');},3000);
    }
    if(!document.getElementById('caven-gfonts')){
      var gf=document.createElement('link');
      gf.id='caven-gfonts';
      gf.rel='stylesheet';
      gf.media='print';
      gf.href=${JSON.stringify(GOOGLE_FONTS_URL)};
      gf.onload=function(){this.media='all';};
      document.head.appendChild(gf);
    }
    var p=location.pathname||'/';
    var bypass=p==='/terms'||p==='/privacy'||p==='/login'||p==='/welcome'||p.indexOf('/admin')===0;
    if(!bypass){
      var hasHint=document.cookie.indexOf('cavenhusrt_logged_in=')!==-1;
      var hasLs=false;
      try{
        if(localStorage.getItem('cavenhusrt_google_session')){hasLs=true;}
        else{for(var k in localStorage){if(/^sb-.*-auth-token$/.test(k)){hasLs=true;break;}}}
      }catch(_ls){}
      if(hasHint||hasLs){document.documentElement.setAttribute('data-auth-checking','1');}
    }
  }catch(_e){}
})();`,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [toasterReady, setToasterReady] = useState(false);

  useEffect(() => {
    const enable = () => setToasterReady(true);
    const id = setTimeout(enable, 1500);
    window.addEventListener("pointerdown", enable, { once: true, passive: true });
    window.addEventListener("keydown", enable, { once: true, passive: true });
    return () => {
      clearTimeout(id);
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AuthProvider>
        <StoreProvider>
          <AuthGate />
          {toasterReady && (
            <Suspense fallback={null}>
              <LazyToaster position="top-center" />
            </Suspense>
          )}
        </StoreProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function AuthGate() {
  const {
    user,
    ready,
    welcomeReady,
    welcomeSeen,
    welcomeError,
    retryWelcome,
    ensureAuthClient,
    signOut,
    profileCompleted,
    profileChecking,
  } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const fullPath = searchStr ? `${path}${searchStr}` : path;
  const navigate = useNavigate();
  const legal = path === "/terms" || path === "/privacy";
  const isPublicSsrRoute =
    !path.startsWith("/account") &&
    !path.startsWith("/checkout") &&
    path !== "/welcome" &&
    !path.startsWith("/complete-profile") &&
    !path.startsWith("/admin");
  const checked = ready && (!user || (welcomeReady && !profileChecking));
  const baseDestination = accountDestination(
    Boolean(user),
    welcomeSeen,
    profileCompleted,
    fullPath,
  );
  const queryReturnTo =
    searchStr && (path === "/login" || path === "/complete-profile" || path === "/welcome")
      ? sanitizeReturnTo(new URLSearchParams(searchStr).get("returnTo"))
      : null;
  const gatedReturnTo = isAccountGatedRoute(fullPath) ? sanitizeReturnTo(fullPath) : null;
  const preservedReturnTo = queryReturnTo || gatedReturnTo;

  const destination = !user
    ? baseDestination
    : !welcomeSeen
      ? preservedReturnTo
        ? `/welcome?returnTo=${encodeURIComponent(preservedReturnTo)}`
        : baseDestination
      : !profileCompleted
        ? preservedReturnTo
          ? `/complete-profile?returnTo=${encodeURIComponent(preservedReturnTo)}`
          : baseDestination
        : queryReturnTo || baseDestination;
  // The welcome flag only describes a welcome screen that is on screen right now.
  if (path !== "/welcome" && welcomeShown) resetWelcomeShown();
  const redirectNeeded =
    !legal &&
    !welcomeError &&
    gateNeedsRedirect({
      user,
      ready,
      welcomeReady,
      welcomeSeen,
      path,
      welcomeShown,
      profileCompleted,
      profileChecking,
    });

  // Stream real SSR storefront HTML on public routes when unauthenticated;
  // pre-paint [data-auth-checking="1"] hides storefront whenever a local/cookie session hint exists.
  const canRenderPublicSsr = isPublicSsrRoute && !user && !checked;

  useEffect(() => {
    if (!isPublicSsrRoute || path === "/login") {
      ensureAuthClient();
    }
  }, [isPublicSsrRoute, path, ensureAuthClient]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (legal || (checked && !redirectNeeded) || path === "/welcome" || path === "/login") {
      document.documentElement.removeAttribute("data-auth-checking");
    }
  }, [legal, checked, redirectNeeded, path]);

  useEffect(() => {
    if (redirectNeeded) void navigate({ to: destination, replace: true });
  }, [redirectNeeded, destination, navigate]);

  if (!legal && ((!checked && !canRenderPublicSsr) || redirectNeeded)) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    );
  }
  if (!legal && user && welcomeError)
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-5 px-6 text-center">
        <p role="alert">We couldn’t open your account. Please try again.</p>
        <Button onClick={retryWelcome}>Try again</Button>
        <Button
          variant="ghost"
          onClick={() => {
            void signOut().catch(() => {});
          }}
        >
          Sign out
        </Button>
      </div>
    );
  if (path === "/welcome") return <Outlet />;
  if (path === "/admin") {
    return <Outlet />;
  }
  return (
    <>
      <div
        data-auth-checking-overlay=""
        aria-hidden="true"
        className="fixed inset-0 z-[90] items-center justify-center bg-background"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
      <div data-storefront-shell="">
        <AnnouncementBar />
        <Header />
        <main className="min-h-[60vh]">
          <PageTransition transitionKey={path}>
            <Outlet />
          </PageTransition>
        </main>
        <Footer />
        <BottomNav />
      </div>
    </>
  );
}
