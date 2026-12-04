import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/shipping-returns")({
  head: () =>
    meta(
      "Shipping, Return & Refund Policy",
      "CAVENHURST India shipping policy (free ₹0 shipping across India, 3–7 business days), 7-day return & exchange policy, and 5–7 day refund timeline.",
      { path: "/shipping-returns" },
    ),
  component: () => (
    <InfoPage eyebrow="SUPPORT" title="Shipping & Returns">
      <h2>Shipping across India</h2>
      <p>
        CAVENHURST ships exclusively within India with ₹0 free standard shipping on all orders.
        Parcels are packed and dispatched from our Indian fulfillment hub (PIN 521212) via
        Shiprocket courier partners, typically arriving in 3–7 business days. Cash on Delivery (COD)
        is available on serviceable Indian PIN codes.
      </p>
      <h2>7-Day Returns &amp; Exchanges</h2>
      <p>
        You can request a return or size exchange on unworn men&apos;s T-shirts with original tags
        and packaging within 7 days of delivery from your Account Orders page or by contacting{" "}
        <a href="mailto:support@cavenhusrt.in" className="font-semibold text-foreground underline">
          support@cavenhusrt.in
        </a>
        .
      </p>
      <h2>Refund Timeline</h2>
      <p>
        Once the reverse pickup passes inspection, refunds are processed within 5–7 business days —
        automatically to the original Razorpay UPI/card/netbanking method for prepaid orders, or via
        verified UPI / bank transfer for Cash on Delivery orders.
      </p>
    </InfoPage>
  ),
});
