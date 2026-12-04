import { createFileRoute } from "@tanstack/react-router";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { InfoPage, meta } from "@/components/site/InfoPage";
import { faqJsonLd } from "@/lib/seo";

const faqs: [string, string][] = [
  [
    "Are all CAVENHURST garments men's T-shirts?",
    "Yes. CAVENHURST focuses exclusively on men's T-shirts crafted in 200, 210, and 240 GSM combed cotton.",
  ],
  [
    "How long does delivery take?",
    "Orders are delivered across India in 3–7 business days via Shiprocket courier partners.",
  ],
  [
    "Is shipping free?",
    "Yes, standard shipping across India is ₹0 (completely free) on all orders.",
  ],
  [
    "What is your return & refund policy?",
    "Easy 7-day returns and exchanges on unworn T-shirts with original tags attached. Approved refunds are processed within 5–7 business days after pickup.",
  ],
  [
    "Do you offer Cash on Delivery?",
    "Cash on Delivery (COD) is available on eligible Indian PIN codes checked at checkout.",
  ],
  [
    "How do I find my size?",
    "Use the interactive Size Guide on each product page. Oversized fits carry relaxed drop-shoulder proportions — size down if you prefer a closer fit.",
  ],
];

export const Route = createFileRoute("/faqs")({
  head: () =>
    meta(
      "FAQs",
      "Answers to common questions about CAVENHURST men's T-shirts, Indian delivery, COD, and 7-day returns.",
      {
        path: "/faqs",
        jsonLd: faqJsonLd(faqs),
      },
    ),
  component: () => (
    <InfoPage eyebrow="HELP" title="FAQs">
      <Accordion type="single" collapsible className="text-foreground">
        {faqs.map(([q, a]) => (
          <AccordionItem key={q} value={q}>
            <AccordionTrigger>{q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </InfoPage>
  ),
});
