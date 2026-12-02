import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { InfoPage, meta } from "@/components/site/InfoPage";
import { LoadingButton } from "@/components/ui/loading-button";
import { useAuth } from "@/lib/auth";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { submitContactMessageServerFn } from "@/server/customers";

export const Route = createFileRoute("/contact")({
  validateSearch: (search: Record<string, unknown>): { order?: string } => {
    const raw = search["order"];
    if (typeof raw === "string" && raw.trim()) {
      return { order: raw.trim().slice(0, 48) };
    }
    return {};
  },
  head: () =>
    meta(
      "Contact Us",
      "Get in touch with CAVENHUSRT customer care for orders, sizing, shipping, and support.",
      { path: "/contact" },
    ),
  component: Contact,
});

function Contact() {
  const { order } = Route.useSearch();
  const { user, sessionToken } = useAuth();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const profileName = (user?.user_metadata?.full_name || user?.user_metadata?.name || "").trim();
  const profileEmail = (user?.email || user?.user_metadata?.email || "").trim();
  const defaultOrderMessage = order ? `Order Reference: #${order}\n\n` : "";

  const name = nameInput ?? profileName;
  const email = emailInput ?? profileEmail;
  const message = messageInput ?? defaultOrderMessage;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) {
      toast.error("Please sign in to send a message");
      return;
    }
    setBusy(true);
    try {
      await submitContactMessageServerFn({
        data: {
          authToken: sessionToken ?? undefined,
          name: name.trim(),
          email: email.trim(),
          message: message.trim(),
        },
      });
      toast.success("Thanks — we'll get back to you within 24 hours.");
      setMessageInput(order ? `Order Reference: #${order}\n\n` : "");
    } catch (err) {
      toast.error(
        toCustomerErrorMessage(err, "generic", "Couldn't send your message. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  };
  const field =
    "rounded-md border border-input bg-transparent px-4 py-3 text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:border-electric focus-visible:ring-1 focus-visible:ring-electric";
  return (
    <InfoPage eyebrow="SUPPORT" title="Contact us">
      <p>Email: support@cavenhusrt.in · Mon–Sat, 10am–7pm IST</p>
      {order && (
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-electric">
          Order Inquiry · #{order}
        </p>
      )}
      {!user && (
        <div
          role="note"
          className="rounded-lg border border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground"
        >
          Please{" "}
          <Link
            to="/login"
            search={{ returnTo: "/contact" }}
            className="font-semibold text-electric underline hover:opacity-80"
          >
            sign in
          </Link>{" "}
          to send an inquiry from this form, or email{" "}
          <a
            href="mailto:support@cavenhusrt.in"
            className="font-semibold text-foreground underline"
          >
            support@cavenhusrt.in
          </a>{" "}
          directly.
        </div>
      )}
      <form className="grid gap-3" onSubmit={submit}>
        <div className="grid gap-1.5">
          <label
            htmlFor="contact-name"
            className="text-xs font-semibold uppercase tracking-wider text-silver"
          >
            Name *
          </label>
          <input
            id="contact-name"
            name="name"
            required
            maxLength={100}
            placeholder="Your full name"
            value={name}
            onChange={(e) => setNameInput(e.target.value)}
            className={field}
          />
        </div>
        <div className="grid gap-1.5">
          <label
            htmlFor="contact-email"
            className="text-xs font-semibold uppercase tracking-wider text-silver"
          >
            Email *
          </label>
          <input
            id="contact-email"
            name="email"
            required
            type="email"
            maxLength={255}
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmailInput(e.target.value)}
            className={field}
          />
        </div>
        <div className="grid gap-1.5">
          <label
            htmlFor="contact-message"
            className="text-xs font-semibold uppercase tracking-wider text-silver"
          >
            Message *
          </label>
          <textarea
            id="contact-message"
            name="message"
            required
            maxLength={2000}
            rows={5}
            placeholder="How can we help?"
            value={message}
            onChange={(e) => setMessageInput(e.target.value)}
            className={field}
          />
        </div>
        <LoadingButton
          type="submit"
          loading={busy}
          loadingText="Sending…"
          className="w-fit rounded-md bg-primary px-6 py-3 font-bold uppercase tracking-[0.14em] text-xs text-primary-foreground"
        >
          Send message
        </LoadingButton>
      </form>
    </InfoPage>
  );
}
