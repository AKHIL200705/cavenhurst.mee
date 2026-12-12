import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/about")({
  head: () =>
    meta(
      "About CAVENHUSRT",
      "Discover CAVENHUSRT (cavenhusrt.in), founded by Abbireddi Akhil Sai — an Indian men's clothing brand crafted exclusively in 200, 210, and 240 GSM combed cotton men's T-shirts.",
      { path: "/about" },
    ),
  component: () => (
    <InfoPage eyebrow="OUR STORY" title="About CAVENHUSRT — Exclusively Men's T-Shirts">
      <p>
        Founded by Abbireddi Akhil Sai, CAVENHUSRT (official website:{" "}
        <a href="https://cavenhusrt.in" className="underline text-foreground">
          cavenhusrt.in
        </a>
        ) is an Indian menswear brand dedicated exclusively to men&apos;s T-shirts — engineered for
        balanced proportions, breathable comfort, and repeat daily wear.
      </p>

      <h2>Founder</h2>
      <p>
        <strong className="text-foreground">Abbireddi Akhil Sai</strong> — Founder of CAVENHUSRT,
        focused on building one everyday menswear staple with clear fabric specifications, honest
        INR pricing, and direct customer accountability.
      </p>

      <h2>Fabrics &amp; Proportions</h2>
      <p>
        Instead of spreading thin across unrelated apparel categories, every piece in our lineup
        focuses on T-shirt construction across calibrated GSM weights: lightweight 200 GSM combed
        cotton staples, 220 GSM regular and crest cuts, a 230 GSM cotton-poly sport panel
        silhouette, and structured 240 GSM heavyweight oversized tees. Each product page lists exact
        Chest, Length, and Shoulder garment measurements across men&apos;s sizes S to XL, along with
        size-by-size garment weight specs.
      </p>

      <h2>India Fulfillment &amp; Accountability</h2>
      <p>
        All orders ship across serviceable Indian PIN codes from our dispatch hub in Andhra Pradesh
        (PIN 521212) via Shiprocket logistics partners, with free shipping on orders of ₹1,699 and
        above (₹99 below ₹1,699) and typical delivery in 3–7 business days. Checkout supports
        prepaid online payments via Razorpay as well as Cash on Delivery, with inclusive tax
        pricing, 7-day returns and size exchanges on unworn items with original tags,
        verified-buyer-only product reviews, and dedicated customer care at{" "}
        <a href="mailto:support@cavenhusrt.in" className="underline text-foreground">
          support@cavenhusrt.in
        </a>{" "}
        (Mon–Sat, 10am–7pm IST).
      </p>
    </InfoPage>
  ),
});
