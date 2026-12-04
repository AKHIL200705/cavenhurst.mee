import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/privacy")({
  head: () =>
    meta(
      "Privacy Policy",
      "How CAVENHUSRT collects, uses, and protects your personal information.",
      {
        path: "/privacy",
      },
    ),
  component: () => (
    <InfoPage eyebrow="LEGAL" title="Privacy Policy">
      <p>
        CAVENHUSRT collects only the personal information required to process your account, orders,
        and nationwide Indian deliveries — such as your name, email address, phone number, and
        shipping address.
      </p>
      <h2>Payments, Shipping &amp; Authentication</h2>
      <p>
        Online card and UPI transactions are processed securely by Razorpay; CAVENHUSRT never stores
        raw card numbers or UPI PINs. Order fulfillment and courier tracking are shared with
        Shiprocket strictly to deliver your parcel. Sign-in sessions and verification emails rely on
        Supabase Auth, Google OAuth, and EmailJS.
      </p>
      <h2>Cookies &amp; Local Browser Storage</h2>
      <p>
        We use essential HttpOnly session cookies for secure sign-in (`cavenhusrt_session`), session
        hints, and local browser storage for your shopping bag and saved wishlist so your selections
        remain intact across visits.
      </p>
      <h2>Data Access &amp; Deletion</h2>
      <p>
        We never sell or rent customer data. To request an export, correction, or deletion of your
        account information, email{" "}
        <a href="mailto:support@cavenhusrt.in" className="font-semibold text-foreground underline">
          support@cavenhusrt.in
        </a>
        .
      </p>
    </InfoPage>
  ),
});
