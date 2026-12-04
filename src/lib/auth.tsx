import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { persistWelcome } from "./welcome";
import {
  checkProfileCompletionServerFn,
  completeWelcomeServerFn,
  getWelcomeStatusServerFn,
} from "@/server/customers";
import { checkGoogleSessionServerFn, logoutSessionServerFn } from "@/server/auth";

function isAuthSensitiveRoutePath(pathname: string): boolean {
  return (
    pathname.startsWith("/account") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/admin") ||
    pathname === "/welcome" ||
    pathname === "/complete-profile" ||
    pathname === "/login"
  );
}

function hasOAuthCallbackInUrl(): boolean {
  if (typeof window === "undefined") return false;
  const search = window.location.search || "";
  const hash = window.location.hash || "";
  return (
    hash.includes("access_token=") ||
    hash.includes("refresh_token=") ||
    search.includes("code=") ||
    search.includes("error_description=")
  );
}

export interface AuthUser {
  id: string;
  email?: string | null;
  phone?: string | null;
  user_metadata?: {
    full_name?: string | null;
    name?: string | null;
    avatar_url?: string | null;
    picture?: string | null;
    email?: string | null;
    mobile_number?: string | null;
    phone?: string | null;
    profile_completed?: boolean | null;
    [key: string]: unknown;
  } | null;
  app_metadata?: {
    provider?: string | null;
    [key: string]: unknown;
  } | null;
  isAdmin?: boolean | null;
  [key: string]: unknown;
}

type Auth = {
  user: AuthUser | null;
  sessionToken: string | null;
  ready: boolean;
  welcomeReady: boolean;
  welcomeSeen: boolean;
  welcomeError: boolean;
  profileCompleted: boolean;
  profileChecking: boolean;
  refreshProfile: () => Promise<boolean>;
  retryWelcome: () => void;
  completeWelcome: () => Promise<void>;
  setGoogleSession: (user: AuthUser, sessionToken: string) => void;
  ensureAuthClient: () => void;
  signOut: () => Promise<void>;
};

const GOOGLE_SESSION_STORAGE_KEY = "cavenhusrt_google_session";

const g = globalThis as { __cavenAuthCtx?: React.Context<Auth> };
const Ctx = (g.__cavenAuthCtx ??= createContext<Auth>({
  user: null,
  sessionToken: null,
  ready: false,
  welcomeReady: false,
  welcomeSeen: false,
  welcomeError: false,
  profileCompleted: false,
  profileChecking: true,
  refreshProfile: async () => false,
  retryWelcome: () => {},
  completeWelcome: async () => {},
  setGoogleSession: () => {},
  ensureAuthClient: () => {},
  signOut: async () => {},
}));

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [welcome, setWelcome] = useState<{ userId: string; seen: boolean; error: boolean } | null>(
    null,
  );
  const [profileCompleted, setProfileCompleted] = useState<boolean>(false);
  const [profileChecking, setProfileChecking] = useState<boolean>(true);
  const [attempt, setAttempt] = useState(0);
  const supabaseSubscribedRef = useRef(false);
  const googleCheckInFlightRef = useRef(false);
  const authSubscriptionRef = useRef<{ unsubscribe: () => void } | null>(null);

  const verifyStoredGoogleSession = useCallback(
    async (isActive: () => boolean = () => true): Promise<boolean> => {
      try {
        // 1. Prefer server HttpOnly session cookie (no sensitive token exposure to JS)
        const cookieCheck = await checkGoogleSessionServerFn({ data: {} });
        if (!isActive()) return true;
        if (cookieCheck.valid && cookieCheck.user) {
          setUser(cookieCheck.user as unknown as AuthUser);
          setSessionToken(null);
          setReady(true);
          return true;
        }

        const cookieSecure =
          typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
        // 2. Fallback to stored customer session token if present
        const stored =
          typeof window !== "undefined" ? localStorage.getItem(GOOGLE_SESSION_STORAGE_KEY) : null;
        if (!stored) {
          if (typeof document !== "undefined") {
            document.cookie = `cavenhusrt_logged_in=; Max-Age=0; path=/; SameSite=Lax${cookieSecure}`;
          }
          return false;
        }
        const parsed = JSON.parse(stored);
        if (!parsed?.sessionToken || typeof parsed.sessionToken !== "string") {
          localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
          if (typeof document !== "undefined") {
            document.cookie = `cavenhusrt_logged_in=; Max-Age=0; path=/; SameSite=Lax${cookieSecure}`;
          }
          return false;
        }
        const checked = await checkGoogleSessionServerFn({
          data: { sessionToken: parsed.sessionToken },
        });
        if (!isActive()) return true;
        if (checked.valid && checked.user) {
          setUser(checked.user as unknown as AuthUser);
          setSessionToken(parsed.sessionToken);
          setReady(true);
          return true;
        }
        localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
        if (typeof document !== "undefined") {
          document.cookie = `cavenhusrt_logged_in=; Max-Age=0; path=/; SameSite=Lax${cookieSecure}`;
        }
      } catch {
        // Ignore storage / network errors and allow fallback
      }
      return false;
    },
    [],
  );

  const attachSupabaseSubscription = useCallback(
    async (isActive: () => boolean = () => true, hydrateInitialSession = false) => {
      if (supabaseSubscribedRef.current) return;
      supabaseSubscribedRef.current = true;
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        if (!isActive()) {
          supabaseSubscribedRef.current = false;
          return;
        }
        if (hydrateInitialSession) {
          try {
            const {
              data: { session },
            } = await supabase.auth.getSession();
            if (!isActive()) return;
            if (session?.user) {
              setUser((session.user as unknown as AuthUser) ?? null);
              setSessionToken(session.access_token ?? null);
            }
            setReady(true);
          } catch {
            if (isActive()) setReady(true);
          }
        }
        const { data } = supabase.auth.onAuthStateChange((_e, s) => {
          if (!isActive()) return;

          if (_e === "SIGNED_OUT") {
            try {
              if (typeof window !== "undefined") {
                localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
              }
            } catch {
              /* ignore */
            }
            setUser(null);
            setSessionToken(null);
            setReady(true);
            return;
          }

          if (s?.user) {
            try {
              if (typeof window !== "undefined") {
                localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
              }
            } catch {
              /* ignore */
            }
            setUser((s.user as unknown as AuthUser) ?? null);
            setSessionToken(s.access_token ?? null);
            setReady(true);
            return;
          }

          if (!googleCheckInFlightRef.current) {
            void verifyStoredGoogleSession(isActive).then((restored) => {
              if (!isActive() || restored) return;
              setUser(null);
              setSessionToken(null);
              setReady(true);
            });
          }
        });
        authSubscriptionRef.current = data.subscription;
      } catch {
        supabaseSubscribedRef.current = false;
        if (isActive()) setReady(true);
      }
    },
    [verifyStoredGoogleSession],
  );

  const ensureAuthClient = useCallback(() => {
    if (typeof window === "undefined") return;
    if (!supabaseSubscribedRef.current) {
      void attachSupabaseSubscription(() => true, false);
    }
  }, [attachSupabaseSubscription]);

  // Initialize session on mount without pulling Supabase client onto anonymous public pages
  useEffect(() => {
    let active = true;
    const isActive = () => active;

    // Failsafe timer: auth initialization must never leave the screen stuck as blank
    const authInitTimer = setTimeout(() => {
      if (active) setReady(true);
    }, 2000);

    const hasCookieHint =
      typeof document !== "undefined" &&
      document.cookie.split(";").some((c) => c.trim().startsWith("cavenhusrt_logged_in="));
    const hasStoredGoogle = (() => {
      try {
        return (
          typeof window !== "undefined" && Boolean(localStorage.getItem(GOOGLE_SESSION_STORAGE_KEY))
        );
      } catch {
        return false;
      }
    })();
    const hasSupabaseStorageToken = (() => {
      try {
        if (typeof window === "undefined") return false;
        return Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k));
      } catch {
        return false;
      }
    })();

    const currentPath = typeof window !== "undefined" ? window.location.pathname : "/";
    const isAuthSensitivePath = isAuthSensitiveRoutePath(currentPath);
    const hasOAuthParams = hasOAuthCallbackInUrl();

    if (hasCookieHint || hasStoredGoogle) {
      googleCheckInFlightRef.current = true;
      void verifyStoredGoogleSession(isActive)
        .then((restored) => {
          googleCheckInFlightRef.current = false;
          if (!active) return;
          if (restored) {
            clearTimeout(authInitTimer);
            void attachSupabaseSubscription(isActive, false);
            return;
          }
          if (!hasSupabaseStorageToken && !hasOAuthParams) {
            clearTimeout(authInitTimer);
            setReady(true);
            if (isAuthSensitivePath) {
              void attachSupabaseSubscription(isActive, false);
            }
            return;
          }
          clearTimeout(authInitTimer);
          void attachSupabaseSubscription(isActive, true);
        })
        .catch(() => {
          googleCheckInFlightRef.current = false;
          if (active) setReady(true);
        });
    } else if (hasSupabaseStorageToken || hasOAuthParams) {
      clearTimeout(authInitTimer);
      void attachSupabaseSubscription(isActive, true);
    } else {
      // Anonymous visitor on public pages: ready immediately with zero blocking network or Supabase JS
      clearTimeout(authInitTimer);
      setReady(true);
      if (isAuthSensitivePath) {
        googleCheckInFlightRef.current = true;
        void verifyStoredGoogleSession(isActive).finally(() => {
          googleCheckInFlightRef.current = false;
        });
        void attachSupabaseSubscription(isActive, false);
      }
    }

    return () => {
      active = false;
      clearTimeout(authInitTimer);
      authSubscriptionRef.current?.unsubscribe();
      authSubscriptionRef.current = null;
      supabaseSubscribedRef.current = false;
    };
  }, [attachSupabaseSubscription, verifyStoredGoogleSession]);

  // Welcome state check — strictly read from immutable server/DB row (never browser storage)
  useEffect(() => {
    if (!user) {
      setWelcome(null);
      return;
    }
    let active = true;
    const userId = user.id;

    // Failsafe timer so welcome check never leaves screen hung
    const welcomeTimer = setTimeout(() => {
      if (active) {
        setWelcome({
          userId,
          seen: true,
          error: false,
        });
      }
    }, 2500);

    // Welcome check: retry once on failure. If the server is unreachable after
    // retry, assume welcome was seen so users are never blocked from shopping
    // by a transient DB / network error (welcome is UX-only, not a security gate).
    const fetchWelcome = () =>
      getWelcomeStatusServerFn({ data: { authToken: sessionToken ?? undefined } });

    fetchWelcome()
      .catch(() => {
        // Single automatic retry after 1.5 s
        return new Promise<void>((resolve) => setTimeout(resolve, 1500)).then(fetchWelcome);
      })
      .then((res) => {
        if (active) {
          clearTimeout(welcomeTimer);
          setWelcome({
            userId,
            seen: Boolean(res?.seen),
            error: false,
          });
        }
      })
      .catch(() => {
        // Both attempts failed — degrade gracefully: treat welcome as seen so
        // users can continue shopping. The error screen is never shown for a
        // transient backend issue.
        console.warn("[AuthProvider] Welcome status unavailable — degrading gracefully.");
        if (active) {
          clearTimeout(welcomeTimer);
          setWelcome({
            userId,
            seen: true, // assume seen → user reaches the store, not a dead-end
            error: false, // suppress the error screen
          });
        }
      });

    return () => {
      active = false;
      clearTimeout(welcomeTimer);
    };
  }, [user, sessionToken, attempt]);

  // Check profile completion status from database
  useEffect(() => {
    if (!user) {
      setProfileCompleted(false);
      setProfileChecking(false);
      return;
    }

    let active = true;
    setProfileChecking(true);

    // Failsafe timer so profile check never leaves screen hung
    const profileTimer = setTimeout(() => {
      if (active) {
        setProfileChecking(false);
      }
    }, 2500);

    checkProfileCompletionServerFn({ data: { authToken: sessionToken ?? undefined } })
      .then((res) => {
        if (active) {
          clearTimeout(profileTimer);
          setProfileCompleted(Boolean(res.isAdmin || res.profileCompleted));
          setProfileChecking(false);
        }
      })
      .catch((err) => {
        console.warn("[AuthProvider] Profile check notice:", err);
        if (active) {
          clearTimeout(profileTimer);
          setProfileCompleted(false);
          setProfileChecking(false);
        }
      });

    return () => {
      active = false;
      clearTimeout(profileTimer);
    };
  }, [user, sessionToken, attempt]);

  const refreshProfile = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    setProfileChecking(true);
    try {
      const res = await checkProfileCompletionServerFn({
        data: { authToken: sessionToken ?? undefined },
      });
      const done = Boolean(res.isAdmin || res.profileCompleted);
      setProfileCompleted(done);
      return done;
    } catch {
      return false;
    } finally {
      setProfileChecking(false);
    }
  }, [user, sessionToken]);

  const setGoogleSession = useCallback((newUser: AuthUser, newSessionToken: string) => {
    const isAdminAccount = Boolean(newUser?.app_metadata?.["is_admin"]);
    try {
      if (isAdminAccount) {
        localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
      } else {
        localStorage.setItem(
          GOOGLE_SESSION_STORAGE_KEY,
          JSON.stringify({ user: newUser, sessionToken: newSessionToken }),
        );
      }
    } catch {
      /* ignore */
    }
    setUser(newUser);
    setSessionToken(newSessionToken);
    setReady(true);
    setWelcome(null);
    checkProfileCompletionServerFn({ data: { authToken: newSessionToken } })
      .then((res) => setProfileCompleted(Boolean(res.isAdmin || res.profileCompleted)))
      .catch(() => {});
  }, []);

  const completeWelcome = useCallback(async () => {
    if (!user) throw new Error("Please sign in again.");
    const userId = user.id;

    await persistWelcome(
      async () => {
        await completeWelcomeServerFn({ data: { authToken: sessionToken ?? undefined } });
      },
      () => setWelcome({ userId, seen: true, error: false }),
    );
  }, [user, sessionToken]);

  const signOut = useCallback(async () => {
    try {
      localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
      localStorage.removeItem("cavenhusrt_admin_token");
      sessionStorage.removeItem("cavenhusrt_hc_probed");
      if (typeof document !== "undefined") {
        const cookieSecure =
          typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `cavenhusrt_logged_in=; Max-Age=0; path=/; SameSite=Lax${cookieSecure}`;
      }
    } catch {
      /* ignore */
    }

    await logoutSessionServerFn({}).catch(() => {});

    // Disable Google GIS One-Tap auto-selection
    try {
      if (
        typeof window !== "undefined" &&
        (
          window as unknown as {
            google?: { accounts?: { id?: { disableAutoSelect?: () => void } } };
          }
        ).google?.accounts?.id?.disableAutoSelect
      ) {
        (
          window as unknown as {
            google?: { accounts?: { id?: { disableAutoSelect?: () => void } } };
          }
        ).google?.accounts?.id?.disableAutoSelect?.();
      }
    } catch {
      /* ignore */
    }

    try {
      const { supabase } = await import("@/integrations/supabase/client");
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    }

    setWelcome(null);
    setUser(null);
    setSessionToken(null);
    setProfileCompleted(false);
    setProfileChecking(false);
  }, []);

  const retryWelcome = useCallback(() => setAttempt((n) => n + 1), []);

  const value = useMemo<Auth>(
    () => ({
      user,
      sessionToken,
      ready,
      welcomeReady: !user || welcome?.userId === user.id,
      welcomeSeen: welcome?.userId === user?.id && welcome?.seen === true,
      welcomeError: welcome?.userId === user?.id && welcome?.error === true,
      profileCompleted,
      profileChecking,
      refreshProfile,
      retryWelcome,
      completeWelcome,
      setGoogleSession,
      ensureAuthClient,
      signOut,
    }),
    [
      user,
      sessionToken,
      ready,
      welcome,
      profileCompleted,
      profileChecking,
      refreshProfile,
      retryWelcome,
      completeWelcome,
      setGoogleSession,
      ensureAuthClient,
      signOut,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
