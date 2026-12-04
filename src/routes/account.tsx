import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Edit2, MapPin, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  CustomerDashboardOverview,
  type AccountSectionKey,
} from "@/components/account/CustomerDashboardOverview";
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
import { SIZES } from "@/lib/products";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import {
  deleteCustomerAddressServerFn,
  getCustomerAddressesServerFn,
  getCustomerOrdersServerFn,
  getCustomerProfileServerFn,
  saveCustomerAddressServerFn,
  updateCustomerProfileServerFn,
} from "@/server/customers";

const VALID_ACCOUNT_SECTIONS: ReadonlyArray<AccountSectionKey> = [
  "overview",
  "orders",
  "profile",
  "addresses",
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
    meta(
      "My Account",
      "Your CAVENHUSRT account, orders, personal details, and delivery addresses.",
      {
        path: "/account",
        noIndex: true,
      },
    ),
  component: Account,
});

const STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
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
  const navigate = useNavigate();

  const [activeSection, setActiveSection] = useState<AccountSectionKey>(
    initialSection ?? "overview",
  );
  const [orders, setOrders] = useState<CustomerOrderSummaryDTO[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [accountFetchError, setAccountFetchError] = useState<string | null>(null);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [addresses, setAddresses] = useState<Address[]>([]);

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

      const [addrsRes, ordsRes, profRes] = await Promise.all([
        getCustomerAddressesServerFn({ data: { authToken: sessionToken || undefined } })
          .then((rows) => ({ ok: true as const, rows }))
          .catch((err) => ({ ok: false as const, err })),
        getCustomerOrdersServerFn({ data: { authToken: sessionToken || undefined } })
          .then((rows) => ({ ok: true as const, rows }))
          .catch((err) => ({ ok: false as const, err })),
        getCustomerProfileServerFn({ data: { authToken: sessionToken || undefined } })
          .then((prof) => ({ ok: true as const, prof }))
          .catch((err) => ({ ok: false as const, err })),
      ]);

      if (addrsRes.ok) {
        setAddresses((addrsRes.rows as Address[]) || []);
      } else {
        setAccountFetchError("Some account details couldn't be refreshed right now.");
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

  if (!ready) return <RouteLoadingSkeleton variant="account" />;
  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 font-sans">
        <h1 className="font-heading text-4xl sm:text-5xl font-bold uppercase tracking-tight text-foreground leading-none">
          My Account
        </h1>
        <p className="mt-3 text-muted-foreground">
          Sign in to view your profile, orders, saved wishlist pieces, and delivery addresses.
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

  return (
    <div
      className={
        activeSection === "orders"
          ? "mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10 space-y-6 font-sans"
          : "mx-auto max-w-2xl px-4 py-6 sm:px-6 sm:py-10 space-y-6 font-sans"
      }
    >
      {accountFetchError && (
        <ErrorState
          title="Some details didn't sync"
          description={accountFetchError}
          onRetry={() => void loadData()}
          className="py-8"
        />
      )}

      {activeSection !== "overview" && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setActiveSection("overview")}
            className="store-motion inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 font-ui text-xs font-semibold text-silver hover:border-electric hover:text-foreground cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to My Account</span>
          </button>
        </div>
      )}

      {/* CLEAN MOBILE-FIRST ACCOUNT NAVIGATION LANDING */}
      {activeSection === "overview" && (
        <CustomerDashboardOverview
          customerName={displayName}
          customerEmail={profileData.email || user.email}
          customerPhone={profileData.phone}
          avatarUrl={profileData.avatarUrl}
          sizePreference={profileData.sizePreference || null}
          ordersCount={orders?.length ?? 0}
          addressesCount={addresses.length}
          onNavigateSection={setActiveSection}
          onSignOut={async () => {
            await signOut();
            void navigate({ to: "/login", replace: true });
          }}
        />
      )}

      {/* PERSONAL DETAILS SECTION */}
      {activeSection === "profile" && (
        <section className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-4">
            <div>
              <h1 className="font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                Personal Details
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                Keep your legal name, email, mobile number, and size preference up to date.
              </p>
            </div>
            {!isEditingProfile && (
              <button
                type="button"
                onClick={() => setIsEditingProfile(true)}
                className="store-motion flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-xs font-semibold hover:bg-accent cursor-pointer"
              >
                <Edit2 className="h-3.5 w-3.5" aria-hidden="true" /> Edit Details
              </button>
            )}
          </div>

          {isEditingProfile ? (
            <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="acc-profile-name"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Full Name
                  </label>
                  <input
                    id="acc-profile-name"
                    type="text"
                    value={profileData.fullName}
                    onChange={(e) => setProfileData({ ...profileData, fullName: e.target.value })}
                    placeholder="e.g. Rohan Sharma"
                    className="mt-1 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                  />
                </div>
                <div>
                  <label
                    htmlFor="acc-profile-email"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Email Address
                  </label>
                  <input
                    id="acc-profile-email"
                    type="email"
                    value={profileData.email}
                    onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                    placeholder="name@example.com"
                    className="mt-1 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="acc-profile-phone"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Mobile Phone
                </label>
                <div className="mt-1 flex items-center rounded-lg border border-input bg-transparent focus-within:border-electric focus-within:ring-1 focus-within:ring-electric">
                  <span className="border-r border-border px-3 py-2 font-mono text-xs text-silver">
                    +91
                  </span>
                  <input
                    id="acc-profile-phone"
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
                  {profileData.phone ? `+91 ${profileData.phone}` : user.phone || "Not provided"}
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
              <span>Add an email address to receive order confirmations and digital receipts.</span>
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
        </section>
      )}

      {/* SAVED ADDRESSES SECTION */}
      {activeSection === "addresses" && (
        <section className="stagger-reveal rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
            <div>
              <h1 className="flex items-center gap-2 font-heading text-lg font-bold uppercase tracking-wider text-foreground">
                <MapPin className="h-4 w-4 text-electric" aria-hidden="true" />
                Saved Addresses ({addresses.length})
              </h1>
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
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Address
              </button>
            )}
          </div>

          {showAddressForm && (
            <form
              onSubmit={handleSaveAddress}
              className="rounded-xl border border-electric/45 bg-background/50 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-sm font-bold uppercase tracking-wider">
                  {editingAddressId ? "Edit Address" : "Add Delivery Address"}
                </h2>
                <button
                  type="button"
                  onClick={resetForm}
                  aria-label="Cancel address form"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="acc-addr-name"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Full Name *
                  </label>
                  <input
                    id="acc-addr-name"
                    required
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                    value={addressForm.fullName}
                    onChange={(e) => setAddressForm({ ...addressForm, fullName: e.target.value })}
                  />
                </div>
                <div>
                  <label
                    htmlFor="acc-addr-phone"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Mobile Phone *
                  </label>
                  <input
                    id="acc-addr-phone"
                    required
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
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
                  <label
                    htmlFor="acc-addr-line1"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Address Line 1 (Flat, House, Building, Street) *
                  </label>
                  <input
                    id="acc-addr-line1"
                    required
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                    value={addressForm.addressLine1}
                    onChange={(e) =>
                      setAddressForm({ ...addressForm, addressLine1: e.target.value })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <label
                    htmlFor="acc-addr-line2"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Address Line 2 (Area, Landmark - Optional)
                  </label>
                  <input
                    id="acc-addr-line2"
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                    value={addressForm.addressLine2}
                    onChange={(e) =>
                      setAddressForm({ ...addressForm, addressLine2: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label
                    htmlFor="acc-addr-city"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    City *
                  </label>
                  <input
                    id="acc-addr-city"
                    required
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
                    value={addressForm.city}
                    onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
                  />
                </div>
                <div>
                  <label
                    htmlFor="acc-addr-state"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    State *
                  </label>
                  <select
                    id="acc-addr-state"
                    required
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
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
                  <label
                    htmlFor="acc-addr-pin"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    PIN Code *
                  </label>
                  <input
                    id="acc-addr-pin"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric"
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

      {/* MY ORDERS & LIVE TRACKING SECTION */}
      {activeSection === "orders" && (
        <section aria-label="My Orders" className="stagger-reveal space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-heading text-xl font-bold uppercase tracking-wider text-foreground">
                My Orders
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Select any order to inspect itemized billing, delivery address, and live shipment
                milestones.
              </p>
            </div>
          </div>

          <MyOrdersWorkspace
            orders={orders}
            sessionToken={sessionToken}
            error={ordersError}
            onRetry={() => void loadData()}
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
