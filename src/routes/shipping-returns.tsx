import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/shipping-returns")({
  head: () =>
    meta(
      "Shipping, Return & Refund Policy",
      "CAVENHUSRT India shipping policy (free on orders ₹1,699+, ₹99 flat shipping below ₹1,699; 3–7 business days), 7-day return & exchange policy, and 5–7 day refund timeline.",
      { path: "/shipping-returns" },
    ),
  component: () => (
    <InfoPage eyebrow="SUPPORT" title="Shipping & Returns">
      <h2>Shipping across India</h2>
      <p>
        CAVENHUSRT ships exclusively within India from our Indian fulfillment hub (PIN 521212) via
        Shiprocket courier partners, with parcels typically arriving in 3–7 business days. Standard
        shipping is ₹0 (free) on orders of ₹1,699 and above (after applicable discounts), and a flat
        ₹99 fee for orders below ₹1,699. Cash on Delivery (COD) is available on serviceable Indian
        PIN codes.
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
