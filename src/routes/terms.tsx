import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/terms")({
  head: () =>
    meta("Terms and Conditions", "Terms of use and sale for shopping at CAVENHUSRT.", {
      path: "/terms",
    }),
  component: () => (
    <InfoPage eyebrow="LEGAL" title="Terms & Conditions">
      <p>
        By accessing or placing an order on CAVENHUSRT (https://cavenhusrt.in), you agree to these
        terms. CAVENHUSRT operates exclusively within India and sells men&apos;s T-shirts priced in
        Indian Rupees (INR), inclusive of applicable taxes.
      </p>
      <h2>Orders &amp; Pricing Verification</h2>
      <p>
        All prepaid orders are confirmed only after server-side Razorpay payment signature
        verification, and Cash on Delivery (COD) orders remain subject to courier PIN-code
        serviceability. CAVENHUSRT reserves the right to cancel an order in the event of a pricing
        anomaly or unexpected inventory shortage, issuing a full refund where payment was captured.
      </p>
      <h2>Returns, Refunds &amp; Inquiries</h2>
      <p>
        Eligible unworn T-shirts with original tags may be returned or exchanged within 7 days of
        delivery under our{" "}
        <a href="/shipping-returns" className="font-semibold text-foreground underline">
          Shipping &amp; Returns Policy
        </a>
        . For assistance, contact{" "}
        <a href="mailto:support@cavenhusrt.in" className="font-semibold text-foreground underline">
          support@cavenhusrt.in
        </a>
        .
      </p>
    </InfoPage>
  ),
});
