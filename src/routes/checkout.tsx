import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { meta } from "@/components/site/InfoPage";
import { Summary } from "@/components/site/Summary";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingButton } from "@/components/ui/loading-button";
import { useStore } from "@/lib/store";
import {
  getProduct,
  getProductPriceIntegrity,
  imageFor,
  resolveProductAsset,
  setLiveProducts,
} from "@/lib/products";
import { calculateOrderPricingPaise, formatINR } from "@/lib/pricing";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { getStoreCatalogServerFn } from "@/server/catalog";
import {
  abandonPendingOnlineOrderServerFn,
  placeOrderServerFn,
  verifyPaymentServerFn,
  checkPincodeServiceabilityFn,
  validateCouponServerFn,
} from "@/server/orders";
import { getCustomerAddressesServerFn } from "@/server/customers";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, callback: (response: unknown) => void) => void;
    };
  }
}

interface SavedAddressOption {
  id: string;
  full_name: string | null;
  phone: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  is_default: boolean | null;
  address_type?: string | null;
}

export const Route = createFileRoute("/checkout")({
  validateSearch: (search: Record<string, unknown>): { mode?: "direct" | "cart" | undefined } => ({
    mode: search["mode"] === "direct" ? "direct" : search["mode"] === "cart" ? "cart" : undefined,
  }),
  loader: async () => {
    try {
      const catalog = await getStoreCatalogServerFn();
      if (catalog && catalog.length > 0) {
        setLiveProducts(catalog);
      }
      return { catalog: catalog || [] };
    } catch {
      return { catalog: [] };
    }
  },
  head: () =>
    meta("Checkout", "Secure checkout for CAVENHUSRT orders across India.", {
      path: "/checkout",
      noIndex: true,
    }),
  component: Checkout,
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

const METHODS = [
  { id: "online", label: "Secure Online Payment", sub: "UPI, Cards, NetBanking & Wallets" },
  { id: "cod", label: "Cash on Delivery", sub: "Pay in cash upon parcel delivery" },
] as const;

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false);
    if (window.Razorpay) return resolve(true);
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      // Remove stale script node from a prior failed load so retries can re-fetch cleanly
      existing.remove();
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function Checkout() {
  const { catalog } = Route.useLoaderData();
  if (catalog && catalog.length > 0) {
    setLiveProducts(catalog);
  }
  const search = Route.useSearch();

  const {
    cart,
    clear,
    coupon,
    couponRule,
    setCoupon,
    setQty,
    remove,
    directBuyItem,
    directBuyCoupon,
    directBuyCouponRule,
    setDirectBuyQty,
    setDirectBuyCoupon,
    clearDirectBuy,
  } = useStore();
  const { user, sessionToken } = useAuth();

  const isDirectBuy =
    search.mode === "direct" || (search.mode !== "cart" && Boolean(directBuyItem));
  const checkoutMode: "DIRECT_BUY" | "CART_CHECKOUT" = isDirectBuy ? "DIRECT_BUY" : "CART_CHECKOUT";

  const checkoutItems = useMemo(
    () => (isDirectBuy ? (directBuyItem ? [directBuyItem] : []) : cart),
    [isDirectBuy, directBuyItem, cart],
  );
  const activeCoupon = isDirectBuy ? directBuyCoupon : coupon;
  const activeCouponRule = isDirectBuy ? directBuyCouponRule : couponRule;
  const setActiveCoupon = isDirectBuy ? setDirectBuyCoupon : setCoupon;

  const checkoutPricedItems = useMemo(
    () =>
      checkoutItems.map((c) => {
        const p = getProduct(c.slug);
        return {
          price: p?.price ?? c.price ?? 0,
          qty: c.qty,
        };
      }),
    [checkoutItems],
  );

  const hasInvalidCheckoutItem = useMemo(
    () =>
      checkoutItems.some((c) => {
        const p = getProduct(c.slug);
        const unitPrice = p?.price ?? c.price ?? 0;
        const priceOk = getProductPriceIntegrity({ price: unitPrice, mrp: p?.mrp }).valid;
        const maxStock =
          p?.colorStock?.[c.color]?.[c.size] ?? p?.stock?.[c.size] ?? c.maxStock ?? 10;
        return !priceOk || maxStock <= 0 || c.qty <= 0 || c.qty > maxStock;
      }),
    [checkoutItems],
  );

  const [shippingInfo, setShippingInfo] = useState<{
    checking: boolean;
    serviceable?: boolean | null | undefined;
    providerStatus?: "connected" | "pending_credentials" | undefined;
    message?: string | undefined;
    courier?: string | undefined;
    courierCompanyId?: number | undefined;
    shippingCharge?: number | undefined;
    estimatedDays?: number | undefined;
    estimatedDelivery?: string | undefined;
    couriers?:
      | Array<{
          courierCompanyId: number;
          courierName: string;
          rate: number;
          etd: string;
          estimatedDeliveryDays: number | null;
        }>
      | undefined;
  }>({
    checking: false,
    serviceable: null,
  });

  const checkoutPricing = useMemo(
    () =>
      calculateOrderPricingPaise({
        items: checkoutPricedItems,
        couponCode: activeCoupon,
        couponRule: activeCouponRule,
      }),
    [checkoutPricedItems, activeCoupon, activeCouponRule],
  );

  const [couponInput, setCouponInput] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const [paymentMode, setPaymentMode] = useState<"online" | "cod">("online");
  const [busy, setBusy] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [releasingPending, setReleasingPending] = useState(false);
  const [pendingPaymentSession, setPendingPaymentSession] = useState<{
    orderId: string;
    orderNumber: string;
    razorpayOrderId: string;
    amountInPaise: number;
    currency: string;
    keyId: string;
  } | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<{
    orderNumber: string;
    isCod: boolean;
    awbNumber?: string | undefined;
    courierPartner?: string | undefined;
  } | null>(null);

  const [savedAddresses, setSavedAddresses] = useState<SavedAddressOption[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("new");
  const applyAddressRef = useRef<(addr: SavedAddressOption) => void>(() => {});

  const [f, setF] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    state: "",
    pin: "",
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof typeof f, string>>>({});

  // Prefill authenticated customer details and load saved address book
  useEffect(() => {
    if (user) {
      const metaData = user.user_metadata || {};
      const fullName = (metaData["full_name"] || metaData["name"] || "") as string;
      const phoneNum = (user.phone || metaData["phone"] || "") as string;
      const emailAddr = (user.email || "") as string;

      setF((prev) => ({
        ...prev,
        name: prev.name || fullName,
        phone: prev.phone || phoneNum.replace(/\D/g, "").slice(-10),
        email: prev.email || emailAddr,
      }));

      // Retrieve saved addresses from customer account
      getCustomerAddressesServerFn({
        data: { authToken: sessionToken || undefined },
      })
        .then((addrs) => {
          if (addrs && addrs.length > 0) {
            const list = addrs as unknown as SavedAddressOption[];
            setSavedAddresses(list);
            const defaultAddr = list.find((a) => a.is_default) || list[0];
            if (defaultAddr) {
              setSelectedAddressId(defaultAddr.id);
              applyAddressRef.current(defaultAddr);
            }
          }
        })
        .catch((err) => console.warn("[Checkout] Failed to load saved addresses:", err));
    }
  }, [user, sessionToken]);

  const applyAddress = (addr: SavedAddressOption) => {
    const fullStreet = [addr.address_line1, addr.address_line2].filter(Boolean).join(", ");
    setF((prev) => ({
      ...prev,
      name: addr.full_name || prev.name,
      phone: addr.phone || prev.phone,
      address: fullStreet || prev.address,
      city: addr.city || prev.city,
      state: addr.state || prev.state,
      pin: addr.postal_code || prev.pin,
    }));
    if (addr.postal_code && /^[1-9]\d{5}$/.test(addr.postal_code)) {
      void checkPincode(addr.postal_code, paymentMode === "cod" ? "cod" : "prepaid");
    }
  };
  applyAddressRef.current = applyAddress;

  const setField =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      let val = e.target.value;
      if (k === "phone") {
        val = val.replace(/\D/g, "").slice(-10);
      } else if (k === "pin") {
        val = val.replace(/\D/g, "").slice(0, 6);
      }
      setF((prev) => ({ ...prev, [k]: val }));
      setFieldErrors((prev) => {
        if (!prev[k]) return prev;
        const next = { ...prev };
        delete next[k];
        return next;
      });

      // Trigger serviceability check when a complete 6-digit pin is entered
      if (k === "pin" && /^[1-9]\d{5}$/.test(val)) {
        void checkPincode(val, paymentMode === "cod" ? "cod" : "prepaid");
      }
    };

  const checkPincode = async (
    pincode: string,
    mode: "prepaid" | "cod",
    selectedCourierId?: number,
  ) => {
    setShippingInfo((s) => ({ ...s, checking: true }));
    try {
      const res = await checkPincodeServiceabilityFn({
        data: {
          pincode,
          paymentMode: mode,
          items: checkoutItems.map((item) => ({
            slug: item.slug,
            name: item.name,
            size: item.size,
            color: item.color,
            qty: Math.max(1, item.qty),
          })),
          declaredValue: checkoutPricing.subtotal,
          courierCompanyId: selectedCourierId,
        },
      });
      setShippingInfo({
        checking: false,
        serviceable: res.serviceable,
        providerStatus: res.providerStatus,
        message: res.message,
        courier: res.courier || res.courierPartner,
        courierCompanyId: res.courierCompanyId,
        shippingCharge: res.shippingCharge,
        estimatedDays: res.estimatedDays,
        estimatedDelivery: res.estimatedDelivery,
        couriers: res.couriers,
      });
    } catch (err) {
      setShippingInfo({
        checking: false,
        serviceable: false,
        providerStatus: "connected",
        message: toCustomerErrorMessage(
          err,
          "shipping",
          "Could not verify delivery serviceability right now.",
        ),
      });
    }
  };

  const clearCompletedOrderSource = () => {
    attemptKeyRef.current = null;
    setPendingPaymentSession(null);
    if (isDirectBuy) {
      clearDirectBuy();
    } else {
      clear();
    }
  };

  const attemptKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  if (checkoutItems.length === 0 && !orderSuccess) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 font-sans">
        <h1 className="sr-only">Checkout</h1>
        <EmptyState
          icon={ShoppingBag}
          title={isDirectBuy ? "No direct checkout item" : "Your bag is empty"}
          description={
            isDirectBuy
              ? "Your Buy Now item is no longer active. Select a product or continue with your shopping bag."
              : "Add pieces from the collection to proceed with checkout."
          }
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/shop"
                className="inline-block rounded-md bg-primary px-8 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground shadow-lg transition-opacity hover:opacity-90"
              >
                Shop now
              </Link>
              {isDirectBuy && cart.length > 0 && (
                <Link
                  to="/checkout"
                  search={{ mode: "cart" }}
                  className="inline-block rounded-md border border-border px-6 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.14em] text-foreground transition-colors hover:bg-accent"
                >
                  Checkout Bag ({cart.reduce((sum, item) => sum + item.qty, 0)})
                </Link>
              )}
            </div>
          }
        />
      </div>
    );
  }

  // Order Confirmation State
  if (orderSuccess) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center font-sans">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
          <CheckCircle2 className="h-12 w-12" />
        </div>
        <h1 className="font-heading text-4xl sm:text-6xl font-bold uppercase tracking-tight text-foreground">
          Order Confirmed
        </h1>
        <p className="mt-3 font-heading text-lg sm:text-xl font-bold tracking-wider text-emerald-400">
          #{orderSuccess.orderNumber}
        </p>
        <p className="mt-4 text-sm sm:text-base text-muted-foreground leading-relaxed">
          Thank you for choosing CAVENHUSRT. Your order has been placed and is being prepared for
          dispatch from our logistics hub.
        </p>

        {(orderSuccess.awbNumber || orderSuccess.courierPartner) && (
          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-3 rounded-lg border border-border bg-card px-5 py-3.5 text-sm">
            {orderSuccess.courierPartner && (
              <span>
                <span className="text-muted-foreground">Courier: </span>
                <span className="font-semibold text-foreground">{orderSuccess.courierPartner}</span>
              </span>
            )}
            {orderSuccess.awbNumber && (
              <span>
                <span className="text-muted-foreground">AWB Reference: </span>
                <span className="font-mono font-bold text-foreground">
                  {orderSuccess.awbNumber}
                </span>
              </span>
            )}
          </div>
        )}

        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <Link
            to="/account/orders"
            search={{ order: orderSuccess.orderNumber }}
            className="rounded-md bg-primary px-8 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground shadow-lg transition hover:opacity-90"
          >
            View My Orders
          </Link>
          <Link
            to="/shop"
            className="rounded-md border border-border px-8 py-3.5 font-sans text-xs sm:text-sm font-bold uppercase tracking-[0.16em] transition hover:bg-accent"
          >
            Continue Shopping
          </Link>
        </div>
      </div>
    );
  }

  const openRazorpaySession = async (session: {
    orderId: string;
    orderNumber: string;
    razorpayOrderId: string;
    amountInPaise: number;
    currency: string;
    keyId: string;
  }) => {
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      const msg = "Could not load secure payment window. Please check your internet connection.";
      setPaymentError(msg);
      toast.error(msg);
      setBusy(false);
      return;
    }

    const options = {
      key: session.keyId,
      amount: session.amountInPaise,
      currency: session.currency || "INR",
      name: "CAVENHUSRT",
      description: `Order #${session.orderNumber}`,
      order_id: session.razorpayOrderId,
      prefill: {
        name: f.name,
        email: f.email,
        contact: f.phone,
      },
      theme: {
        color: "#0A1F3C", // CAVENHUSRT Midnight Navy
      },
      modal: {
        ondismiss: () => {
          setBusy(false);
          const dismissMsg = isDirectBuy
            ? "Payment cancelled. Your Buy Now item remains reserved briefly — retry payment or release it below."
            : "Payment cancelled. Your items remain in your cart — retry payment or switch to Cash on Delivery.";
          setPaymentError(dismissMsg);
          toast.info(dismissMsg);
        },
      },
      handler: async (response: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => {
        setVerifyingPayment(true);
        try {
          toast.loading("Verifying payment security...", { id: "pay-verify" });

          const verifyRes = await verifyPaymentServerFn({
            data: {
              authToken: sessionToken || undefined,
              orderId: session.orderId,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            },
          });

          toast.dismiss("pay-verify");

          if (verifyRes.success) {
            setPaymentError(null);
            clearCompletedOrderSource();
            setOrderSuccess({
              orderNumber: verifyRes.orderNumber,
              isCod: false,
              awbNumber: verifyRes.awbNumber,
              courierPartner: verifyRes.courierPartner,
            });
            toast.success(`Payment verified! Order #${verifyRes.orderNumber} confirmed.`);
          } else {
            const msg = "Payment verification failed. Please retry or contact support.";
            setPaymentError(msg);
            toast.error(msg);
          }
        } catch (err) {
          toast.dismiss("pay-verify");
          const msg = toCustomerErrorMessage(
            err,
            "payment",
            "Payment verification failed. Please retry.",
          );
          setPaymentError(msg);
          toast.error(msg);
        } finally {
          setVerifyingPayment(false);
          setBusy(false);
        }
      },
    };

    const rzp = new window.Razorpay(options);
    if (typeof rzp.on === "function") {
      rzp.on("payment.failed", (failedResp: unknown) => {
        setBusy(false);
        const errObj = failedResp as { error?: { description?: string } };
        const msg = toCustomerErrorMessage(
          errObj?.error?.description,
          "payment",
          "Payment could not be completed. You can retry safely without duplicate charges.",
        );
        setPaymentError(msg);
        toast.error(msg);
      });
    }
    rzp.open();
  };

  const releasePendingOrder = async (showToast = true) => {
    if (!pendingPaymentSession) return;
    const target = pendingPaymentSession;
    setReleasingPending(true);
    try {
      await abandonPendingOnlineOrderServerFn({
        data: {
          authToken: sessionToken || undefined,
          orderId: target.orderId,
          razorpayOrderId: target.razorpayOrderId,
        },
      });
      setPendingPaymentSession(null);
      attemptKeyRef.current = null;
      setPaymentError(null);
      if (showToast) {
        toast.info("Pending online payment released. You can retry or pay via Cash on Delivery.");
      }
    } catch (err) {
      if (showToast) {
        toast.error(toCustomerErrorMessage(err, "order", "Could not release pending payment."));
      }
    } finally {
      setReleasingPending(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (hasInvalidCheckoutItem) {
      toast.error(
        "Your checkout contains an item that is out of stock or unavailable due to pricing verification.",
      );
      return;
    }

    const nextErrors: Partial<Record<keyof typeof f, string>> = {};
    if (f.name.trim().length < 2) {
      nextErrors.name = "Please enter your full name.";
    }
    if (!/^[6-9]\d{9}$/.test(f.phone.replace(/\D/g, ""))) {
      nextErrors.phone = "Please enter a valid 10-digit Indian mobile number.";
    }
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) {
      nextErrors.email = "Please enter a valid email address.";
    }
    if (!f.address.trim()) {
      nextErrors.address = "Please enter your street or building address.";
    }
    if (!f.city.trim()) {
      nextErrors.city = "Please enter your city or district.";
    }
    if (!f.state.trim()) {
      nextErrors.state = "Please select your state or union territory.";
    }
    if (!/^[1-9]\d{5}$/.test(f.pin.trim())) {
      nextErrors.pin = "Please enter a valid 6-digit PIN code.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      const firstError = Object.values(nextErrors)[0];
      if (firstError) toast.error(firstError);
      return;
    }

    setFieldErrors({});
    setPaymentError(null);
    setBusy(true);

    try {
      const attemptFingerprint = `${checkoutMode}|${JSON.stringify(
        checkoutItems.map((item) => [item.slug, item.size, item.color, item.qty]),
      )}|${activeCoupon || ""}|${paymentMode}|${f.name.trim()}|${f.phone.trim()}|${f.email.trim()}|${f.address.trim()}|${f.city.trim()}|${f.state.trim()}|${f.pin.trim()}|${shippingInfo.courierCompanyId || ""}`;

      if (
        paymentMode === "online" &&
        pendingPaymentSession &&
        attemptKeyRef.current?.fingerprint === attemptFingerprint
      ) {
        await openRazorpaySession(pendingPaymentSession);
        return;
      }

      if (!attemptKeyRef.current || attemptKeyRef.current.fingerprint !== attemptFingerprint) {
        const key =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        attemptKeyRef.current = { fingerprint: attemptFingerprint, key };
      }

      // Step 1: Place Order through secure server function (derives customer identity from session)
      const orderRes = await placeOrderServerFn({
        data: {
          authToken: sessionToken || undefined,
          customer: f,
          cart: checkoutItems,
          coupon: activeCoupon,
          paymentMethod: paymentMode,
          checkoutMode,
          idempotencyKey: attemptKeyRef.current.key,
          courierCompanyId: shippingInfo.courierCompanyId,
        },
      });

      // Handle Cash on Delivery (COD)
      if (paymentMode === "cod") {
        clearCompletedOrderSource();
        setOrderSuccess({
          orderNumber: orderRes.orderNumber,
          isCod: true,
          awbNumber: orderRes.awbNumber,
          courierPartner: orderRes.courierPartner,
        });
        toast.success(`Order #${orderRes.orderNumber} placed successfully via Cash on Delivery!`);
        setBusy(false);
        return;
      }

      // Handle Online Payment
      if (paymentMode === "online") {
        const checkoutKeyId = (orderRes.keyId || import.meta.env["VITE_RAZORPAY_KEY_ID"] || "")
          .trim()
          .replace(/^["']|["']$/g, "");
        if (!orderRes.razorpayOrderId || !checkoutKeyId) {
          const msg =
            "Secure online payment is temporarily unavailable. Please choose Cash on Delivery.";
          setPaymentError(msg);
          toast.error(msg);
          setBusy(false);
          return;
        }

        const session = {
          orderId: orderRes.orderId,
          orderNumber: orderRes.orderNumber,
          razorpayOrderId: orderRes.razorpayOrderId,
          amountInPaise: orderRes.amountInPaise,
          currency: orderRes.currency || "INR",
          keyId: checkoutKeyId,
        };
        setPendingPaymentSession(session);
        await openRazorpaySession(session);
      }
    } catch (err) {
      const msg = toCustomerErrorMessage(err, "order", "Failed to place order. Please try again.");
      setPaymentError(msg);
      toast.error(msg);
      setBusy(false);
    }
  };

  const inputClass =
    "w-full rounded-md border border-input bg-transparent px-3 py-3 text-sm transition focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric";

  return (
    <>
      {verifyingPayment && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-md px-4"
        >
          <div className="glass-panel max-w-sm w-full rounded-2xl border border-border p-8 text-center shadow-2xl">
            <Loader2 className="mx-auto mb-4 h-9 w-9 animate-spin motion-reduce:animate-none text-electric" />
            <h2 className="font-heading text-xl font-bold uppercase tracking-tight text-foreground">
              Confirming Payment
            </h2>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              We&apos;re verifying your transaction and preparing your dispatch. Please keep this
              window open.
            </p>
          </div>
        </div>
      )}
      <form
        noValidate
        onSubmit={submit}
        className="mx-auto grid max-w-7xl gap-10 px-4 py-12 lg:grid-cols-[1fr_400px]"
      >
        <div className="min-w-0 space-y-8">
          <div>
            <h1 className="font-heading text-4xl sm:text-6xl font-bold uppercase tracking-tight text-foreground leading-none">
              Checkout
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-silver font-medium">
              Official CAVENHUSRT store · Dispatched from our Andhra Pradesh Hub (521212)
            </p>
          </div>

          {/* Contact Information */}
          <section>
            <h2 className="mb-4 font-heading text-sm sm:text-base font-bold uppercase tracking-wider text-foreground">
              1. CONTACT INFORMATION
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <label htmlFor="checkout-name" className="text-xs font-semibold text-silver">
                  Full Name *
                </label>
                <input
                  id="checkout-name"
                  required
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? "checkout-name-error" : undefined}
                  className={cn(inputClass, fieldErrors.name && "border-red-400")}
                  placeholder="Full name *"
                  value={f.name}
                  onChange={setField("name")}
                />
                {fieldErrors.name && (
                  <p id="checkout-name-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="checkout-phone" className="text-xs font-semibold text-silver">
                  Mobile Number (10 digits) *
                </label>
                <input
                  id="checkout-phone"
                  required
                  type="tel"
                  inputMode="numeric"
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? "checkout-phone-error" : undefined}
                  className={cn(inputClass, fieldErrors.phone && "border-red-400")}
                  placeholder="Mobile number (10 digits) *"
                  value={f.phone}
                  onChange={setField("phone")}
                />
                {fieldErrors.phone && (
                  <p id="checkout-phone-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <label htmlFor="checkout-email" className="text-xs font-semibold text-silver">
                  Email Address *
                </label>
                <input
                  id="checkout-email"
                  required
                  type="email"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "checkout-email-error" : undefined}
                  className={cn(inputClass, fieldErrors.email && "border-red-400")}
                  placeholder="Email address for order receipt *"
                  value={f.email}
                  onChange={setField("email")}
                />
                {fieldErrors.email && (
                  <p id="checkout-email-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.email}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Shipping Address */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-heading text-sm sm:text-base font-bold uppercase tracking-wider text-foreground">
                2. DELIVERY ADDRESS
              </h2>
              <span className="flex items-center gap-1 text-xs text-silver">
                <Truck className="h-3.5 w-3.5" aria-hidden="true" /> India-wide delivery
              </span>
            </div>

            {savedAddresses.length > 0 && (
              <div className="mb-4">
                <p className="text-xs font-semibold text-silver uppercase tracking-wider mb-2">
                  Saved Address Book
                </p>
                <div className="grid gap-2 sm:grid-cols-2 mb-4">
                  {savedAddresses.map((a) => {
                    const isSel = selectedAddressId === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setSelectedAddressId(a.id);
                          applyAddress(a);
                        }}
                        className={cn(
                          "text-left p-3 rounded-lg border text-xs transition",
                          isSel
                            ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                            : "border-border bg-card text-muted-foreground hover:border-silver/40",
                        )}
                      >
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>{a.full_name}</span>
                          {a.is_default && (
                            <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded font-mono">
                              DEFAULT
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-1">{a.address_line1}</p>
                        <p>
                          {a.city}, {a.state} - {a.postal_code}
                        </p>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAddressId("new");
                      setF((prev) => ({
                        ...prev,
                        address: "",
                        city: "",
                        state: "",
                        pin: "",
                      }));
                      setShippingInfo({ checking: false, serviceable: null });
                    }}
                    className={cn(
                      "text-left p-3 rounded-lg border text-xs flex items-center justify-center font-semibold transition py-4",
                      selectedAddressId === "new"
                        ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                        : "border-dashed border-border text-muted-foreground hover:border-silver/40",
                    )}
                  >
                    + Deliver to a different address
                  </button>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5 sm:col-span-2">
                <label htmlFor="checkout-address" className="text-xs font-semibold text-silver">
                  Street / Building Address *
                </label>
                <input
                  id="checkout-address"
                  required
                  aria-invalid={Boolean(fieldErrors.address)}
                  aria-describedby={fieldErrors.address ? "checkout-address-error" : undefined}
                  className={cn(inputClass, fieldErrors.address && "border-red-400")}
                  placeholder="House / Flat / Building / Street *"
                  value={f.address}
                  onChange={setField("address")}
                />
                {fieldErrors.address && (
                  <p id="checkout-address-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.address}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="checkout-city" className="text-xs font-semibold text-silver">
                  City / District *
                </label>
                <input
                  id="checkout-city"
                  required
                  aria-invalid={Boolean(fieldErrors.city)}
                  aria-describedby={fieldErrors.city ? "checkout-city-error" : undefined}
                  className={cn(inputClass, fieldErrors.city && "border-red-400")}
                  placeholder="City / District *"
                  value={f.city}
                  onChange={setField("city")}
                />
                {fieldErrors.city && (
                  <p id="checkout-city-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.city}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="checkout-state" className="text-xs font-semibold text-silver">
                  State / Union Territory *
                </label>
                <select
                  id="checkout-state"
                  required
                  aria-invalid={Boolean(fieldErrors.state)}
                  aria-describedby={fieldErrors.state ? "checkout-state-error" : undefined}
                  className={cn(inputClass, "bg-background", fieldErrors.state && "border-red-400")}
                  value={f.state}
                  onChange={setField("state")}
                >
                  <option value="">Select State *</option>
                  {STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {fieldErrors.state && (
                  <p id="checkout-state-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.state}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <label htmlFor="checkout-pin" className="text-xs font-semibold text-silver">
                  PIN Code (6 digits) *
                </label>
                <input
                  id="checkout-pin"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  aria-invalid={Boolean(fieldErrors.pin)}
                  aria-describedby={fieldErrors.pin ? "checkout-pin-error" : undefined}
                  className={cn(inputClass, fieldErrors.pin && "border-red-400")}
                  placeholder="PIN Code (6 digits) *"
                  value={f.pin}
                  onChange={setField("pin")}
                />
                {fieldErrors.pin && (
                  <p id="checkout-pin-error" role="alert" className="text-xs text-red-400">
                    {fieldErrors.pin}
                  </p>
                )}
                {shippingInfo.checking && (
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />{" "}
                    Verifying delivery availability...
                  </p>
                )}
                {shippingInfo.serviceable === true &&
                  shippingInfo.providerStatus === "connected" && (
                    <div className="mt-2 space-y-2">
                      <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-500">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          Serviceable via {shippingInfo.courier || "Express Courier"}
                          {shippingInfo.estimatedDelivery
                            ? ` · Est. delivery ${shippingInfo.estimatedDelivery}`
                            : shippingInfo.estimatedDays
                              ? ` · Est. delivery in ${shippingInfo.estimatedDays} days`
                              : ""}
                          {checkoutPricing.shipping === 0
                            ? " · Free Shipping"
                            : ` · Shipping ${formatINR(checkoutPricing.shipping)}`}
                        </span>
                      </p>
                      {shippingInfo.couriers && shippingInfo.couriers.length > 1 && (
                        <select
                          aria-label="Select courier partner"
                          value={shippingInfo.courierCompanyId || ""}
                          onChange={(e) => {
                            const cid = Number(e.target.value);
                            const match = shippingInfo.couriers?.find(
                              (c) => c.courierCompanyId === cid,
                            );
                            if (match) {
                              setShippingInfo((prev) => ({
                                ...prev,
                                courier: match.courierName,
                                courierCompanyId: match.courierCompanyId,
                                shippingCharge: Math.round(match.rate),
                                estimatedDays: match.estimatedDeliveryDays ?? undefined,
                                estimatedDelivery: match.etd || undefined,
                              }));
                            }
                          }}
                          className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs outline-none focus:border-electric"
                        >
                          {shippingInfo.couriers.map((c) => (
                            <option key={c.courierCompanyId} value={c.courierCompanyId}>
                              {c.courierName}
                              {c.etd ? ` (${c.etd})` : ""} —{" "}
                              {checkoutPricing.shipping === 0
                                ? "Free"
                                : formatINR(checkoutPricing.shipping)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                {shippingInfo.providerStatus === "pending_credentials" && (
                  <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-emerald-500">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Valid 6-digit Indian PIN code · Live courier rates &amp; delivery estimate will
                    update once dispatch scheduling is active
                  </p>
                )}
                {shippingInfo.serviceable === false &&
                  shippingInfo.providerStatus !== "pending_credentials" && (
                    <p className="mt-2 text-xs font-semibold text-amber-300">
                      {toCustomerErrorMessage(
                        shippingInfo.message,
                        "shipping",
                        "This delivery pincode is currently unavailable for courier service.",
                      )}
                    </p>
                  )}
              </div>
            </div>
          </section>

          {/* Payment Method */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-heading text-sm sm:text-base font-bold uppercase tracking-wider text-foreground">
                3. PAYMENT OPTION
              </h2>
              <span className="flex items-center gap-1 text-xs text-silver">
                <ShieldCheck className="h-3.5 w-3.5" /> 256-bit SSL encrypted
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {METHODS.map(({ id, label, sub }) => (
                <label
                  key={id}
                  className={cn(
                    "flex cursor-pointer flex-col gap-1 rounded-lg border border-border p-4 transition",
                    paymentMode === id && "border-electric bg-secondary font-bold shadow-sm",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMode"
                      checked={paymentMode === id}
                      onChange={() => {
                        setPaymentMode(id);
                        setPaymentError(null);
                        if (id === "cod" && pendingPaymentSession) {
                          void releasePendingOrder(true);
                        }
                        if (/^[1-9]\d{5}$/.test(f.pin)) {
                          void checkPincode(f.pin, id === "cod" ? "cod" : "prepaid");
                        }
                      }}
                    />
                    <span className="text-sm font-semibold">{label}</span>
                  </div>
                  <span className="ml-6 text-xs text-muted-foreground">{sub}</span>
                </label>
              ))}
            </div>

            <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {paymentMode === "online"
                  ? "Online payments are encrypted and processed securely (UPI, Credit/Debit Cards, NetBanking)."
                  : "Pay in cash to the courier executive upon parcel arrival."}
              </span>
            </div>
          </section>
        </div>

        {/* Order Summary Aside */}
        <aside className="h-fit rounded-xl border border-border bg-card p-6 lg:sticky lg:top-24">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-brand">YOUR ORDER</h2>
                <span
                  className={cn(
                    "rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider",
                    isDirectBuy
                      ? "bg-electric/20 text-electric border border-electric/30"
                      : "bg-secondary text-silver",
                  )}
                >
                  {isDirectBuy ? "Buy Now" : "Bag"}
                </span>
              </div>
            </div>
            {isDirectBuy && checkoutItems[0] ? (
              <Link
                to="/product/$slug"
                params={{ slug: checkoutItems[0].slug }}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3 w-3" /> Back to item
              </Link>
            ) : (
              <Link
                to="/cart"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3 w-3" /> Edit bag
              </Link>
            )}
          </div>

          <ul className="mb-5 space-y-3">
            {checkoutItems.map((c, idx) => {
              const p = getProduct(c.slug);
              const itemName = p?.name || c.name;
              if (!itemName) return null;
              const itemPrice = p?.price ?? c.price ?? 0;
              const priceCheck = getProductPriceIntegrity({ price: itemPrice, mrp: p?.mrp });
              const itemImage = resolveProductAsset(c.image) || (p ? imageFor(p, c.color) : "");
              const maxStock =
                p?.colorStock?.[c.color]?.[c.size] ?? p?.stock?.[c.size] ?? c.maxStock ?? 10;
              const isItemBlocked = !priceCheck.valid || maxStock <= 0;
              return (
                <li
                  key={`${c.slug}-${c.size}-${c.color}`}
                  className="flex gap-3 rounded-lg border border-border/60 bg-background/40 p-2.5 text-sm"
                >
                  {itemImage ? (
                    <img
                      src={itemImage}
                      alt={itemName}
                      width={64}
                      height={80}
                      loading="lazy"
                      decoding="async"
                      className="h-20 w-16 rounded object-cover"
                    />
                  ) : (
                    <div className="h-20 w-16 rounded bg-muted flex items-center justify-center text-[10px] text-muted-foreground">
                      CAV
                    </div>
                  )}
                  <div className="flex flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold leading-snug">{itemName}</p>
                      <button
                        type="button"
                        aria-label={`Remove ${itemName}`}
                        onClick={() => {
                          if (isDirectBuy) {
                            clearDirectBuy();
                          } else {
                            remove(idx);
                          }
                        }}
                        className="text-muted-foreground transition hover:text-foreground"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {c.color} · Size {c.size}
                    </p>
                    {isItemBlocked && (
                      <p className="mt-1 text-[11px] font-semibold text-red-400">
                        {!priceCheck.valid
                          ? "Pricing verification required — remove to continue."
                          : "Currently out of stock."}
                      </p>
                    )}
                    <div className="mt-auto flex items-center justify-between pt-2">
                      <div className="flex items-center rounded border border-border">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          disabled={c.qty <= 1 || isItemBlocked}
                          onClick={() => {
                            if (isDirectBuy) setDirectBuyQty(c.qty - 1);
                            else setQty(idx, c.qty - 1);
                          }}
                          className="px-2 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
                        >
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <span className="w-6 text-center text-xs font-semibold">{c.qty}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          disabled={isItemBlocked || c.qty >= maxStock}
                          onClick={() => {
                            if (c.qty >= maxStock) {
                              toast.error(`Only ${maxStock} left in ${c.size}`);
                              return;
                            }
                            if (isDirectBuy) setDirectBuyQty(c.qty + 1);
                            else setQty(idx, c.qty + 1);
                          }}
                          className="px-2 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="font-bold">
                        {priceCheck.valid ? formatINR(itemPrice * c.qty) : "Price Review"}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mb-4 flex gap-2">
            <label htmlFor="checkout-coupon-input" className="sr-only">
              Promo code
            </label>
            <input
              id="checkout-coupon-input"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void (async () => {
                    const k = couponInput.trim().toUpperCase();
                    if (!k) return;
                    setApplyingCoupon(true);
                    try {
                      const res = await validateCouponServerFn({
                        data: { code: k, subtotalRupees: checkoutPricing.subtotal },
                      });
                      if (res.valid && res.rule) {
                        setActiveCoupon(res.rule.code, res.rule);
                        setCouponInput("");
                        toast.success(res.message);
                      } else {
                        toast.error(res.message || "Invalid coupon code");
                      }
                    } catch (err) {
                      toast.error(toCustomerErrorMessage(err, "order", "Could not verify coupon"));
                    } finally {
                      setApplyingCoupon(false);
                    }
                  })();
                }
              }}
              placeholder="Promo code (e.g. CAVEN10)"
              disabled={applyingCoupon}
              className="min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-xs uppercase font-bold tracking-wider focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric disabled:opacity-60"
            />
            <LoadingButton
              type="button"
              variant="secondary"
              size="sm"
              loading={applyingCoupon}
              loadingText="Applying"
              onClick={async () => {
                const k = couponInput.trim().toUpperCase();
                if (!k) {
                  toast.error("Enter a coupon code");
                  return;
                }
                setApplyingCoupon(true);
                try {
                  const res = await validateCouponServerFn({
                    data: { code: k, subtotalRupees: checkoutPricing.subtotal },
                  });
                  if (res.valid && res.rule) {
                    setActiveCoupon(res.rule.code, res.rule);
                    setCouponInput("");
                    toast.success(res.message);
                  } else {
                    toast.error(res.message || "Invalid coupon code");
                  }
                } catch (err) {
                  toast.error(toCustomerErrorMessage(err, "order", "Could not verify coupon"));
                } finally {
                  setApplyingCoupon(false);
                }
              }}
              className="px-3.5 text-xs font-bold uppercase tracking-wider"
            >
              Apply
            </LoadingButton>
          </div>

          {activeCoupon && (
            <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {checkoutPricing.couponRejectionReason
                  ? `Coupon pending minimum order: ${activeCoupon}`
                  : `Coupon applied: ${activeCoupon}`}
              </span>
              <button
                type="button"
                onClick={() => setActiveCoupon(null, null)}
                className="underline hover:text-foreground"
              >
                Remove
              </button>
            </div>
          )}

          <Summary
            items={checkoutPricedItems}
            couponCodeOverride={activeCoupon}
            couponRuleOverride={activeCouponRule}
            courierLabel={
              shippingInfo.providerStatus === "connected" && shippingInfo.courier
                ? shippingInfo.courier
                : undefined
            }
          />

          {paymentError && (
            <div
              role="alert"
              className="mt-4 space-y-3 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-3 text-xs font-medium text-amber-100"
            >
              <p>{paymentError}</p>
              {pendingPaymentSession && (
                <div className="flex flex-wrap gap-2">
                  <LoadingButton
                    type="button"
                    size="sm"
                    loading={busy}
                    loadingText="Opening…"
                    onClick={() => {
                      setBusy(true);
                      void openRazorpaySession(pendingPaymentSession);
                    }}
                    className="gap-1.5 text-[11px] font-bold uppercase tracking-wider"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Secure Payment
                  </LoadingButton>
                  <LoadingButton
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={releasingPending}
                    loadingText="Switching…"
                    onClick={async () => {
                      await releasePendingOrder(false);
                      setPaymentMode("cod");
                      if (/^[1-9]\d{5}$/.test(f.pin)) {
                        void checkPincode(f.pin, "cod");
                      }
                      toast.info("Switched to Cash on Delivery. Your previous hold was released.");
                    }}
                    className="text-[11px] font-semibold"
                  >
                    Switch to Cash on Delivery
                  </LoadingButton>
                </div>
              )}
            </div>
          )}

          <LoadingButton
            type="submit"
            loading={busy}
            loadingText="Processing order…"
            disabled={
              busy ||
              verifyingPayment ||
              shippingInfo.checking ||
              hasInvalidCheckoutItem ||
              (shippingInfo.providerStatus === "connected" && shippingInfo.serviceable === false)
            }
            className="mt-6 w-full py-6 text-xs sm:text-sm font-bold uppercase tracking-[0.14em]"
          >
            {paymentMode === "online"
              ? `Pay ${formatINR(checkoutPricing.total)} Securely`
              : `Confirm COD Order (${formatINR(checkoutPricing.total)})`}
          </LoadingButton>

          <p className="mt-4 text-center text-xs text-muted-foreground">
            By placing your order, you agree to our{" "}
            <Link to="/terms" className="underline hover:text-foreground">
              Terms
            </Link>
            ,{" "}
            <Link to="/privacy" className="underline hover:text-foreground">
              Privacy Policy
            </Link>
            , and{" "}
            <Link to="/shipping-returns" className="underline hover:text-foreground">
              Shipping &amp; Returns
            </Link>
            .
          </p>
        </aside>
      </form>
    </>
  );
}
