import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Edit2,
  Heart,
  LogOut,
  MapPin,
  Plus,
  Shield,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AccountSidebar, type AccountSectionKey } from "@/components/account/AccountSidebar";
import { CustomerDashboardOverview } from "@/components/account/CustomerDashboardOverview";
import { meta } from "@/components/site/InfoPage";
import { MyOrdersWorkspace } from "@/components/site/MyOrdersWorkspace";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingButton } from "@/components/ui/loading-button";
import { RouteLoadingSkeleton } from "@/components/ui/skeletons";
import { useCustomerOrdersRealtime } from "@/hooks/useCustomerOrdersRealtime";
import { useAuth } from "@/lib/auth";
import type { CustomerOrderSummaryDTO } from "@/lib/customer-orders";
import { formatINR } from "@/lib/pricing";
import {
  SIZES,
  getProduct,
  getProductSizeStock,
  getProductSizes,
  imageFor,
  resolveProductAsset,
} from "@/lib/products";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { useStore } from "@/lib/store";
import { verifyCurrentAdminServerFn } from "@/server/admin";
import {
  deleteCustomerAddressServerFn,
  getActiveCustomerCouponsServerFn,
  getCustomerAddressesServerFn,
  getCustomerOrdersServerFn,
  getCustomerProfileServerFn,
  saveCustomerAddressServerFn,
  updateCustomerProfileServerFn,
  type CustomerCouponOffer,
} from "@/server/customers";

const VALID_ACCOUNT_SECTIONS: ReadonlyArray<AccountSectionKey> = [
  "overview",
  "orders",
  "profile",
  "addresses",
  "wishlist",
  "coupons",
  "settings",
];

export const Route = createFileRoute("/account")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: AccountSectionKey | undefined } => {
    const raw =
      typeof search["section"] === "string" ? (search["section"] as AccountSectionKey) : undefined;
    return {
      section: raw && VALID_ACCOUNT_SECTIONS.includes(raw) ? raw : undefined,
    };
  },
  head: () =>
    meta("My Account", "Your CAVENHUSRT dashboard, saved pieces, addresses, and order history.", {
      path: "/account",
      noIndex: true,
    }),
  component: Account,
});

const STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];

type Address = {
  id: string;
  address_type: string;
  is_default: boolean;
  full_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
};

function sanitizeIndianPhoneInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 10);
}

function Account() {
  const { section: initialSection } = Route.useSearch();
  const { user, sessionToken, ready, signOut, refreshProfile } = useAuth();
  const { cart, wishlist, toggleWish, add } = useStore();
  const navigate = useNavigate();

  const [activeSection, setActiveSection] = useState<AccountSectionKey>(
    initialSection ?? "overview",
  );
  const [focusedOrderId, setFocusedOrderId] = useState<string | undefined>(undefined);
  const [orders, setOrders] = useState<CustomerOrderSummaryDTO[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [accountFetchError, setAccountFetchError] = useState<string | null>(null);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [coupons, setCoupons] = useState<CustomerCouponOffer[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // Profile State
  const [profileData, setProfileData] = useState<{
    fullName: string;
    email: string;
    phone: string;
    avatarUrl: string | null;
    sizePreference: string;
  }>({
    fullName: "",
    email: "",
    phone: "",
    avatarUrl: null,
    sizePreference: "",
  });
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);

  // Address Form & Delete Dialog State
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);
  const [pendingDeleteAddressId, setPendingDeleteAddressId] = useState<string | null>(null);
  const [deletingAddress, setDeletingAddress] = useState(false);
  const [addressForm, setAddressForm] = useState({
    fullName: "",
    phone: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    isDefault: false,
  });

  const loadData = useCallback(async () => {
    if (!user) {
      setOrders(null);
      setOrdersError(null);
      setAccountFetchError(null);
      return;
    }

    try {
      setOrdersError(null);
      setAccountFetchError(null);
      const checkAdminOnServer = user.isAdmin === undefined || user.isAdmin === null;

      const [addrsRes, ordsRes, profRes, couponsRes, adminCheck] = await Promise.all([
        getCustomerAddressesServerFn({ data: { authToken: sessionToken || undefined } })
          .then((rows) => ({ ok: true as const, rows }))
          .catch((err) => ({ ok: false as const, err })),
        getCustomerOrdersServerFn({ data: { authToken: sessionToken || undefined } })
          .then((rows) => ({ ok: true as const, rows }))
          .catch((err) => ({ ok: false as const, err })),
        getCustomerProfileServerFn({ data: { authToken: sessionToken || undefined } })
          .then((prof) => ({ ok: true as const, prof }))
          .catch((err) => ({ ok: false as const, err })),
        getActiveCustomerCouponsServerFn({ data: { authToken: sessionToken || undefined } })
          .then((list) => ({ ok: true as const, list }))
          .catch(() => ({ ok: true as const, list: [] as CustomerCouponOffer[] })),
        checkAdminOnServer
          ? verifyCurrentAdminServerFn({ data: { authToken: sessionToken || undefined } }).catch(
              () => ({ isAdmin: false }),
            )
          : Promise.resolve({ isAdmin: Boolean(user.isAdmin) }),
      ]);

      if (addrsRes.ok) {
        setAddresses((addrsRes.rows as Address[]) || []);
      } else {
        setAccountFetchError("Some account details couldn't be refreshed right now.");
      }

      if (couponsRes.ok) {
        setCoupons(couponsRes.list || []);
      }

      if (ordsRes.ok) {
        setOrders((ordsRes.rows as CustomerOrderSummaryDTO[]) || []);
      } else {
        const rawMsg = ordsRes.err instanceof Error ? ordsRes.err.message : "";
        if (/authentication required|session/i.test(rawMsg)) {
          setOrders(null);
          await signOut();
          void navigate({ to: "/login", replace: true });
          return;
        }
        setOrdersError(toCustomerErrorMessage(ordsRes.err, "order"));
      }

      setIsAdmin(Boolean(adminCheck?.isAdmin));

      if (profRes.ok && profRes.prof) {
        const p = profRes.prof;
        setProfileData({
          fullName: p.fullName || (user.user_metadata?.full_name as string) || "",
          email: p.email || user.email || "",
          phone: sanitizeIndianPhoneInput(p.phone || p.mobileNumber || user.phone || ""),
          avatarUrl: p.avatarUrl || (user.user_metadata?.avatar_url as string | null) || null,
          sizePreference: p.sizePreference || "",
        });
      } else if (!profRes.ok) {
        setAccountFetchError("Unable to refresh your profile details right now.");
      }
    } catch (err) {
      console.error("[Account] Error fetching customer data:", err);
      setOrdersError((prev) => prev || toCustomerErrorMessage(err, "order"));
    }
  }, [user, sessionToken, signOut, navigate]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const orderIds = useMemo(() => (orders ? orders.map((o) => o.id) : []), [orders]);

  useCustomerOrdersRealtime({
    userId: user?.id,
    orderIds,
    onUpdate: () => {
      void loadData();
      setRealtimeTick((t) => t + 1);
    },
    onSessionExpired: () => {
      setOrders(null);
      setOrdersError(null);
      void navigate({ to: "/login", replace: true });
    },
  });

  const resetForm = () => {
    setAddressForm({
      fullName: "",
      phone: "",
      addressLine1: "",
      addressLine2: "",
      city: "",
      state: "",
      postalCode: "",
      isDefault: false,
    });
    setEditingAddressId(null);
    setShowAddressForm(false);
  };

  const handleEditAddress = (a: Address) => {
    setAddressForm({
      fullName: a.full_name,
      phone: sanitizeIndianPhoneInput(a.phone),
      addressLine1: a.address_line1,
      addressLine2: a.address_line2 || "",
      city: a.city,
      state: a.state,
      postalCode: a.postal_code,
      isDefault: a.is_default,
    });
    setEditingAddressId(a.id);
    setShowAddressForm(true);
    setActiveSection("addresses");
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addressForm.fullName.trim().length < 2) {
      toast.error("Please enter full name.");
      return;
    }
    const cleanPhone = sanitizeIndianPhoneInput(addressForm.phone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      toast.error("Please enter a valid 10-digit Indian mobile number.");
      return;
    }
    if (!addressForm.addressLine1.trim() || !addressForm.city.trim() || !addressForm.state.trim()) {
      toast.error("Please fill all required address fields.");
      return;
    }
    if (!/^[1-9]\d{5}$/.test(addressForm.postalCode.trim())) {
      toast.error("Please enter a valid 6-digit PIN code.");
      return;
    }

    setSavingAddress(true);
    try {
      await saveCustomerAddressServerFn({
        data: {
          authToken: sessionToken || undefined,
          id: editingAddressId || undefined,
          fullName: addressForm.fullName.trim(),
          phone: cleanPhone,
          addressLine1: addressForm.addressLine1.trim(),
          addressLine2: addressForm.addressLine2.trim() || undefined,
          city: addressForm.city.trim(),
          state: addressForm.state.trim(),
          postalCode: addressForm.postalCode.trim(),
          isDefault: addressForm.isDefault,
        },
      });
      toast.success(
        editingAddressId ? "Address updated successfully." : "Address saved to your account.",
      );
      resetForm();
      await loadData();
    } catch (err) {
      toast.error(toCustomerErrorMessage(err, "profile"));
    } finally {
      setSavingAddress(false);
    }
  };

  const handleConfirmDeleteAddress = async () => {
    if (!pendingDeleteAddressId || deletingAddress) return;
    setDeletingAddress(true);
    try {
      await deleteCustomerAddressServerFn({
        data: {
          authToken: sessionToken || undefined,
          addressId: pendingDeleteAddressId,
        },
      });
      toast.success("Address removed.");
      setPendingDeleteAddressId(null);
      await loadData();
    } catch (err) {
      toast.error(toCustomerErrorMessage(err, "profile"));
    } finally {
      setDeletingAddress(false);
    }
  };

  const handleSetDefault = async (a: Address) => {
    try {
      await saveCustomerAddressServerFn({
        data: {
          authToken: sessionToken || undefined,
          id: a.id,
          fullName: a.full_name,
          phone: a.phone,
          addressLine1: a.address_line1,
          addressLine2: a.address_line2 || undefined,
          city: a.city,
          state: a.state,
          postalCode: a.postal_code,
          isDefault: true,
        },
      });
      toast.success("Default delivery address updated.");
      await loadData();
    } catch (err) {
      toast.error(toCustomerErrorMessage(err, "profile"));
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileData.email.trim())) {
      toast.error("Please enter a valid email address.");
      return;
    }
    const cleanPhone = sanitizeIndianPhoneInput(profileData.phone);
    if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      toast.error(
        "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
      );
      return;
    }
    setSavingProfile(true);
    try {
      await updateCustomerProfileServerFn({
        data: {
          authToken: sessionToken || undefined,
          fullName: profileData.fullName.trim() || undefined,
          email: profileData.email.trim().toLowerCase() || undefined,
          phone: cleanPhone || undefined,
          sizePreference: profileData.sizePreference.trim() || null,
        },
      });
      toast.success("Preferences & personal details saved.");
      setIsEditingProfile(false);
      await refreshProfile();
      await loadData();
    } catch (err) {
      toast.error(toCustomerErrorMessage(err, "profile"));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleInspectOrder = (order: CustomerOrderSummaryDTO) => {
    setFocusedOrderId(order.id);
    setActiveSection("orders");
  };

  if (!ready) return <RouteLoadingSkeleton variant="account" />;
  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 font-sans">
        <h1 className="font-heading text-4xl sm:text-6xl font-bold uppercase tracking-tight text-foreground leading-none">
          My Account
        </h1>
        <p className="mt-3 text-muted-foreground">
          Sign in to access your private wardrobe dashboard, saved pieces, addresses, and order
          tracking.
        </p>
        <Link
          to="/login"
          search={{ returnTo: "/account" }}
          className="store-motion mt-6 inline-block rounded-md bg-primary px-6 py-3 font-bold text-primary-foreground hover:bg-primary/90"
        >
          Sign In / Create Account
        </Link>
      </div>
    );
  }

  const displayName =
    profileData.fullName ||
    (user.user_metadata?.full_name as string) ||
    user.email?.split("@")[0] ||
    "Member";
  const accountIdentifier = user.phone ? `+${user.phone}` : user.email;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 space-y-8 font-sans">
      {/* Editorial Top Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="font-ui text-xs font-semibold uppercase tracking-[0.28em] text-silver">
            Private Client Dashboard
          </p>
          <h1 className="mt-1 font-heading text-4xl sm:text-5xl font-bold uppercase tracking-tight text-foreground leading-none">
            My Account
          </h1>
          <p className="mt-2 text-sm font-medium text-silver">{accountIdentifier}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && (
            <Link
              to="/admin"
              className="store-motion flex items-center gap-2 rounded-md border border-electric/40 bg-electric/10 px-4 py-2 font-sans text-xs font-bold uppercase tracking-wider text-electric"
            >
              <Shield className="h-4 w-4" /> Admin Console
            </Link>
          )}
        </div>
      </div>

      {accountFetchError && (
        <ErrorState
          title="Some details didn't sync"
          description={accountFetchError}
          onRetry={() => void loadData()}
          className="py-8"
        />
      )}

      {/* Expandable Sidebar + Interactive Dashboard Content */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <AccountSidebar
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          ordersCount={orders?.length ?? 0}
          wishlistCount={wishlist.length}
          couponsCount={coupons.length}
          isAdmin={isAdmin}
          onSignOut={async () => {
            await signOut();
            void navigate({ to: "/login", replace: true });
          }}
        />

        <div className="min-w-0 flex-1 space-y-10">
          {/* OVERVIEW SECTION */}
          {activeSection === "overview" && (
            <>
              <CustomerDashboardOverview
                customerName={displayName}
                customerEmail={profileData.email || user.email}
                customerPhone={profileData.phone}
                avatarUrl={profileData.avatarUrl}
                sizePreference={profileData.sizePreference || null}
                orders={orders}
                savedBagCount={cart.length}
                wishlistCount={wishlist.length}
                addressesCount={addresses.length}
                couponsCount={coupons.length}
                isAdmin={isAdmin}
                onSelectOrder={handleInspectOrder}
                onNavigateSection={setActiveSection}
                onEditProfile={() => {
                  setActiveSection("profile");
                  setIsEditingProfile(true);
                }}
              />

              {/* Saved Bag Compact Card */}
              <section className="rounded-2xl border border-border bg-card/80 p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-heading text-base font-bold uppercase tracking-wider text-foreground">
                    <ShoppingBag className="h-4 w-4 text-electric" aria-hidden="true" />
                    Saved Bag ({cart.length})
                  </h2>
                  <Link
                    to="/cart"
                    className="font-ui text-xs font-semibold text-silver underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Open bag →
                  </Link>
                </div>
                {cart.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Your bag is currently empty. Add pieces from the collection whenever you&apos;re
                    ready.
                  </p>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {cart.map((c) => {
                      const p = getProduct(c.slug);
                      const itemName = c.name || p?.name;
                      if (!itemName) return null;
                      const itemPrice = c.price ?? p?.price ?? 0;
                      const itemImage =
                        resolveProductAsset(c.image) || (p ? imageFor(p, c.color) : "");
                      return (
                        <li
                          key={`${c.slug}${c.size}${c.color}`}
                          className="flex gap-3 rounded-xl border border-border/70 bg-background/50 p-3"
                        >
                          {itemImage && (
                            <img
                              src={itemImage}
                              alt={itemName}
                              className="h-20 w-16 shrink-0 rounded-lg bg-paper object-contain"
                              loading="lazy"
                            />
                          )}
                          <div className="min-w-0 flex-1 text-xs">
                            <p className="truncate font-heading text-sm font-bold uppercase text-foreground">
                              {itemName}
                            </p>
                            <p className="mt-0.5 text-muted-foreground">
                              {c.color} · Size {c.size} · ×{c.qty}
                            </p>
                            <p className="mt-1.5 font-mono text-xs font-bold text-silver">
                              {formatINR(itemPrice * c.qty)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <div className="lg:hidden pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    void navigate({ to: "/login", replace: true });
                  }}
                  className="store-motion flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-card/80 px-4 py-3 font-ui text-xs font-bold uppercase tracking-wider text-silver hover:border-foreground hover:text-foreground cursor-pointer"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </>
          )}

          {/* PERSONAL INFORMATION / SETTINGS SECTION */}
          {(activeSection === "profile" || activeSection === "settings") && (
            <section className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-4">
                <div>
                  <h2 className="font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                    {activeSection === "settings" ? "Account Settings" : "Personal Information"}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Keep your legal name, email, and mobile number up to date for seamless checkout
                    and delivery alerts.
                  </p>
                </div>
                {!isEditingProfile && (
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    className="store-motion flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-xs font-semibold hover:bg-accent cursor-pointer"
                  >
                    <Edit2 className="h-3.5 w-3.5" /> Edit Details
                  </button>
                )}
              </div>

              {isEditingProfile ? (
                <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={profileData.fullName}
                        onChange={(e) =>
                          setProfileData({ ...profileData, fullName: e.target.value })
                        }
                        placeholder="e.g. Rohan Sharma"
                        className="mt-1 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus:border-electric"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={profileData.email}
                        onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                        placeholder="name@example.com"
                        className="mt-1 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus:border-electric"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Mobile Phone
                    </label>
                    <div className="mt-1 flex items-center rounded-lg border border-input bg-transparent focus-within:border-electric">
                      <span className="border-r border-border px-3 py-2 font-mono text-xs text-silver">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={profileData.phone}
                        onChange={(e) =>
                          setProfileData({
                            ...profileData,
                            phone: sanitizeIndianPhoneInput(e.target.value),
                          })
                        }
                        placeholder="10-digit mobile number"
                        className="w-full bg-transparent px-3 py-2 text-sm outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Preferred Size Fit
                    </label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {SIZES.map((sz) => {
                        const chosen = profileData.sizePreference === sz;
                        return (
                          <button
                            type="button"
                            key={sz}
                            onClick={() =>
                              setProfileData({
                                ...profileData,
                                sizePreference: chosen ? "" : sz,
                              })
                            }
                            aria-pressed={chosen}
                            className={
                              chosen
                                ? "store-motion rounded-xl border-2 border-electric bg-paper px-4 py-2 font-ui text-xs font-bold text-paper-foreground cursor-pointer"
                                : "store-motion rounded-xl border border-border bg-background/50 px-4 py-2 font-ui text-xs font-semibold text-silver hover:border-silver hover:text-foreground cursor-pointer"
                            }
                          >
                            {sz}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 pt-2">
                    <LoadingButton
                      type="submit"
                      loading={savingProfile}
                      loadingText="Saving..."
                      className="store-motion flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-xs font-bold text-primary-foreground"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save Changes
                    </LoadingButton>
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="store-motion rounded-lg border border-border px-4 py-2 text-xs hover:bg-accent"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/50 p-3.5">
                    <span className="text-xs text-muted-foreground">Full Name</span>
                    <p className="mt-1 break-words font-semibold">
                      {profileData.fullName || "Not provided"}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/50 p-3.5">
                    <span className="text-xs text-muted-foreground">Email Address</span>
                    <p className="mt-1 break-all font-semibold">
                      {profileData.email || user.email || "No email registered"}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/50 p-3.5">
                    <span className="text-xs text-muted-foreground">Mobile Phone</span>
                    <p className="mt-1 break-words font-mono text-sm font-semibold">
                      {profileData.phone
                        ? `+91 ${profileData.phone}`
                        : user.phone || "Not provided"}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/50 p-3.5">
                    <span className="text-xs text-muted-foreground">Size Preference</span>
                    <p className="mt-1 font-ui text-sm font-bold text-foreground">
                      {profileData.sizePreference || "Not selected"}
                    </p>
                  </div>
                </div>
              )}

              {!profileData.email && !user.email && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
                  <span>
                    Add an email address to receive order confirmations and digital receipts.
                  </span>
                  {!isEditingProfile && (
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(true)}
                      className="underline font-bold text-amber-100 hover:text-white"
                    >
                      Add Email
                    </button>
                  )}
                </div>
              )}

              <div className="border-t border-border/60 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/45 p-4 text-xs">
                  <div>
                    <p className="font-semibold text-foreground">Delivery Addresses</p>
                    <p className="mt-0.5 text-muted-foreground">
                      {addresses.length > 0
                        ? `${addresses.length} saved delivery ${addresses.length === 1 ? "address" : "addresses"} configured.`
                        : "Add a default delivery address for express checkout."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection("addresses")}
                    className="store-motion rounded-md border border-border px-4 py-2 font-bold uppercase tracking-wider text-silver hover:border-foreground hover:text-foreground cursor-pointer"
                  >
                    Manage Addresses
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/45 p-4 text-xs">
                  <div>
                    <p className="font-semibold text-foreground">Signed-In Device Session</p>
                    <p className="mt-0.5 text-muted-foreground">
                      Sign out of your CAVENHUSRT account on this browser.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await signOut();
                      void navigate({ to: "/login", replace: true });
                    }}
                    className="store-motion rounded-md border border-border px-4 py-2 font-bold uppercase tracking-wider text-silver hover:border-foreground hover:text-foreground cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* SAVED ADDRESSES SECTION */}
          {activeSection === "addresses" && (
            <section className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                    <MapPin className="h-4 w-4 text-electric" aria-hidden="true" />
                    Saved Addresses ({addresses.length})
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Manage your delivery addresses for rapid express checkout.
                  </p>
                </div>
                {!showAddressForm && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setShowAddressForm(true);
                    }}
                    className="store-motion inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Address
                  </button>
                )}
              </div>

              {showAddressForm && (
                <form
                  onSubmit={handleSaveAddress}
                  className="rounded-xl border border-electric/45 bg-background/50 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-heading text-sm font-bold uppercase tracking-wider">
                      {editingAddressId ? "Edit Address" : "Add Delivery Address"}
                    </h3>
                    <button
                      type="button"
                      onClick={resetForm}
                      aria-label="Cancel address form"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Full Name *
                      </label>
                      <input
                        required
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.fullName}
                        onChange={(e) =>
                          setAddressForm({ ...addressForm, fullName: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Mobile Phone *
                      </label>
                      <input
                        required
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.phone}
                        onChange={(e) =>
                          setAddressForm({
                            ...addressForm,
                            phone: sanitizeIndianPhoneInput(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Address Line 1 (Flat, House, Building, Street) *
                      </label>
                      <input
                        required
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.addressLine1}
                        onChange={(e) =>
                          setAddressForm({ ...addressForm, addressLine1: e.target.value })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Address Line 2 (Area, Landmark - Optional)
                      </label>
                      <input
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.addressLine2}
                        onChange={(e) =>
                          setAddressForm({ ...addressForm, addressLine2: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">City *</label>
                      <input
                        required
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.city}
                        onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">State *</label>
                      <select
                        required
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.state}
                        onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })}
                      >
                        <option value="">Select State</option>
                        {STATES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        PIN Code *
                      </label>
                      <input
                        required
                        inputMode="numeric"
                        maxLength={6}
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-electric"
                        value={addressForm.postalCode}
                        onChange={(e) =>
                          setAddressForm({
                            ...addressForm,
                            postalCode: e.target.value.replace(/\D/g, "").slice(0, 6),
                          })
                        }
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-6">
                      <input
                        type="checkbox"
                        id="isDefault"
                        checked={addressForm.isDefault}
                        onChange={(e) =>
                          setAddressForm({ ...addressForm, isDefault: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-input"
                      />
                      <label htmlFor="isDefault" className="text-xs font-semibold cursor-pointer">
                        Set as default address
                      </label>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="store-motion rounded-md border border-border px-4 py-2 text-xs font-semibold hover:bg-accent"
                    >
                      Cancel
                    </button>
                    <LoadingButton
                      type="submit"
                      loading={savingAddress}
                      loadingText="Saving..."
                      className="store-motion rounded-md bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90"
                    >
                      {editingAddressId ? "Save Changes" : "Save Address"}
                    </LoadingButton>
                  </div>
                </form>
              )}

              {addresses.length === 0 && !showAddressForm ? (
                <p className="text-sm text-muted-foreground">
                  No saved delivery addresses yet. Add your primary delivery address for faster
                  checkout.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {addresses.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl border border-border/75 bg-background/50 p-4 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span>{a.full_name}</span>
                        {a.is_default && (
                          <span className="rounded border border-gold/40 bg-gold/15 px-2 py-0.5 font-mono text-[10px] text-gold">
                            DEFAULT
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-muted-foreground">{a.phone}</p>
                      <p className="text-foreground">
                        {a.address_line1}
                        {a.address_line2 ? `, ${a.address_line2}` : ""}
                      </p>
                      <p className="text-muted-foreground">
                        {a.city}, {a.state} – {a.postal_code}
                      </p>

                      <div className="flex items-center gap-3 pt-2 border-t border-border/60">
                        <button
                          type="button"
                          onClick={() => handleEditAddress(a)}
                          className="store-motion flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <Edit2 className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteAddressId(a.id)}
                          className="store-motion flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                        {!a.is_default && (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(a)}
                            className="ml-auto text-[11px] font-semibold text-electric hover:underline cursor-pointer"
                          >
                            Make Default
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* WISHLIST SECTION */}
          {activeSection === "wishlist" && (
            <section className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                    <Heart className="h-4 w-4 text-electric" aria-hidden="true" />
                    Wishlist ({wishlist.length})
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Saved silhouettes synchronized across your CAVENHUSRT devices.
                  </p>
                </div>
                <Link
                  to="/shop"
                  className="font-ui text-xs font-semibold text-silver hover:text-foreground underline-offset-4 hover:underline"
                >
                  Explore catalog →
                </Link>
              </div>

              {wishlist.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-sm text-muted-foreground">No pieces saved in wishlist yet.</p>
                  <Link
                    to="/shop"
                    className="store-motion inline-block rounded-md bg-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
                  >
                    Explore Shop
                  </Link>
                </div>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {wishlist.map((slug) => {
                    const p = getProduct(slug);
                    if (!p) return null;
                    const defaultColor = p.colors[0]?.name || "Default";
                    const sizesForItem = getProductSizes(p);
                    const preferredMatch =
                      profileData.sizePreference &&
                      sizesForItem.includes(profileData.sizePreference) &&
                      getProductSizeStock(p, profileData.sizePreference, defaultColor) > 0
                        ? profileData.sizePreference
                        : null;
                    const availableSize =
                      preferredMatch ||
                      sizesForItem.find((s) => getProductSizeStock(p, s, defaultColor) > 0) ||
                      null;
                    const itemStock = availableSize
                      ? getProductSizeStock(p, availableSize, defaultColor)
                      : 0;

                    return (
                      <li
                        key={slug}
                        className="group relative flex flex-col rounded-xl border border-border/75 bg-background/50 p-2.5"
                      >
                        <Link to="/product/$slug" params={{ slug }} className="block space-y-2">
                          <div className="aspect-[4/5] w-full overflow-hidden rounded-lg bg-paper">
                            <img
                              src={imageFor(p)}
                              alt={p.name}
                              className="product-image h-full w-full object-contain"
                              loading="lazy"
                            />
                          </div>
                          <p className="truncate font-heading text-xs font-bold uppercase text-foreground">
                            {p.name}
                          </p>
                          <p className="font-mono text-xs text-silver">{formatINR(p.price)}</p>
                        </Link>
                        <div className="mt-2.5 space-y-1.5">
                          <button
                            type="button"
                            disabled={!availableSize || itemStock <= 0}
                            onClick={() => {
                              if (!availableSize || itemStock <= 0) {
                                toast.error("Currently out of stock");
                                return;
                              }
                              const added = add({
                                slug: p.slug,
                                name: p.name,
                                price: p.price,
                                mrp: p.mrp,
                                image: imageFor(p, defaultColor),
                                size: availableSize,
                                color: defaultColor,
                                qty: 1,
                                maxStock: itemStock,
                              });
                              if (added) {
                                toast.success(`${p.name} (${availableSize}) added to bag`);
                              } else {
                                toast.error("Maximum available quantity already in bag");
                              }
                            }}
                            className="store-motion w-full rounded-lg bg-primary py-1.5 font-ui text-[11px] font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                          >
                            {availableSize ? `Add to Bag · ${availableSize}` : "Out of Stock"}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWish(slug)}
                            aria-label={`Remove ${p.name} from wishlist`}
                            className="store-motion w-full rounded-lg border border-border py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* REWARDS & ACTIVE COUPONS SECTION */}
          {activeSection === "coupons" && (
            <section
              aria-label="Coupons and offers"
              className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                    <Tag className="h-4 w-4 text-electric" aria-hidden="true" />
                    Coupons &amp; Active Offers ({coupons.length})
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Active promotional codes eligible at checkout across your CAVENHUSRT bag.
                  </p>
                </div>
                <Link
                  to="/cart"
                  className="font-ui text-xs font-semibold text-silver hover:text-foreground underline-offset-4 hover:underline"
                >
                  Apply at bag →
                </Link>
              </div>

              {coupons.length === 0 ? (
                <div className="rounded-xl border border-border/60 bg-background/40 p-6 text-center text-xs text-muted-foreground">
                  No active promo codes are published right now. New studio releases and seasonal
                  privileges appear here automatically.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {coupons.map((coupon) => {
                    const discountSummary =
                      coupon.discountType === "percentage"
                        ? `${coupon.discountValue}% OFF`
                        : `${formatINR(coupon.discountValue)} OFF`;
                    const isCopied = copiedCode === coupon.code;
                    return (
                      <div
                        key={coupon.code}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-background/50 p-4"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="rounded-md border border-electric/50 bg-electric/15 px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-foreground">
                              {coupon.code}
                            </span>
                            <span className="font-heading text-sm font-bold text-silver">
                              {discountSummary}
                            </span>
                          </div>
                          <p className="mt-2.5 text-xs text-muted-foreground">
                            {coupon.minOrderValue && coupon.minOrderValue > 0
                              ? `Minimum order ${formatINR(coupon.minOrderValue)}`
                              : "Applicable across eligible pieces"}
                            {coupon.maxDiscount && coupon.maxDiscount > 0
                              ? ` · Up to ${formatINR(coupon.maxDiscount)}`
                              : ""}
                          </p>
                          {coupon.expiresAt && (
                            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                              Valid until{" "}
                              {new Date(coupon.expiresAt).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof navigator !== "undefined" && navigator.clipboard) {
                              void navigator.clipboard.writeText(coupon.code).catch(() => {});
                            }
                            setCopiedCode(coupon.code);
                            toast.success(`Copied ${coupon.code}`);
                            setTimeout(() => {
                              setCopiedCode((curr) => (curr === coupon.code ? null : curr));
                            }, 2000);
                          }}
                          className="store-motion inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 font-ui text-xs font-bold uppercase tracking-wider text-foreground hover:border-electric cursor-pointer"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-electric" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* MY ORDERS & LIVE TRACKING SECTION */}
          {activeSection === "orders" && (
            <section aria-label="My Orders" className="stagger-reveal space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-heading text-xl font-bold uppercase tracking-wider text-foreground">
                    My Orders
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Select any order to inspect itemized billing, delivery address, and live
                    shipment milestones.
                  </p>
                </div>
              </div>

              <MyOrdersWorkspace
                orders={orders}
                sessionToken={sessionToken}
                error={ordersError}
                onRetry={() => void loadData()}
                initialOrderId={focusedOrderId}
                realtimeTick={realtimeTick}
                onOrderSynced={(detail) => {
                  setOrders((prev) =>
                    prev
                      ? prev.map((existing) =>
                          existing.id === detail.order.id ? detail.order : existing,
                        )
                      : prev,
                  );
                }}
                onOrderCancelled={(orderId) => {
                  setOrders((prev) =>
                    prev
                      ? prev.map((o) => (o.id === orderId ? { ...o, status: "cancelled" } : o))
                      : prev,
                  );
                  void loadData();
                }}
              />
            </section>
          )}
        </div>
      </div>

      {/* Address Deletion Confirmation Modal */}
      <AlertDialog
        open={Boolean(pendingDeleteAddressId)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteAddressId(null);
        }}
      >
        <AlertDialogContent className="glass-panel border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading text-xl uppercase tracking-wide">
              Remove Saved Address?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              This delivery address will be removed from your account book. Existing orders to this
              address are unaffected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingAddress}>Keep Address</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingAddress}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteAddress();
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {deletingAddress ? "Removing..." : "Delete Address"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
