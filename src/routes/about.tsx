import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, meta } from "@/components/site/InfoPage";

export const Route = createFileRoute("/about")({
  head: () =>
    meta(
      "About CAVENHUSRT",
      "Discover CAVENHUSRT (cavenhusrt.in) — an Indian men's clothing brand crafted exclusively in 200, 210, and 240 GSM combed cotton men's T-shirts.",
      { path: "/about" },
    ),
  component: () => (
    <InfoPage eyebrow="OUR STORY" title="About CAVENHUSRT — Exclusively Men's T-Shirts">
      <p>
        CAVENHUSRT (official website: cavenhusrt.in) is an Indian menswear brand dedicated
        exclusively to men&apos;s T-shirts — built for clean proportion, breathable everyday
        comfort, and dependable repeat wear.
      </p>
      <p>
        Rather than chasing disposable seasonal outerwear, every garment begins with combed cotton
        jersey in curated 200, 210, and 240 GSM weights, tailored strictly around men&apos;s regular
        and oversized silhouettes.
      </p>
      <h2>What we stand for</h2>
      <p>
        One garment perfected: honest INR pricing, verified quality checks before dispatch across
        India, and customer support backed by real order accountability.
      </p>
    </InfoPage>
  ),
});
