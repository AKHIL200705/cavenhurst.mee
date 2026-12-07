import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Copy, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InfoPage, meta } from "@/components/site/InfoPage";
import { LoadingButton } from "@/components/ui/loading-button";
import { useAuth } from "@/lib/auth";
import { toCustomerErrorMessage } from "@/lib/safe-error";
import { getPublicSiteSocialConfigServerFn, type PublicSocialLinks } from "@/server/catalog";
import { submitContactMessageServerFn } from "@/server/customers";

export const Route = createFileRoute("/contact")({
  validateSearch: (search: Record<string, unknown>): { order?: string } => {
    const raw = search["order"];
    if (typeof raw === "string" && raw.trim()) {
      return { order: raw.trim().slice(0, 48) };
    }
    return {};
  },
  head: (ctx) => {
    const hasOrderParam = Boolean((ctx?.match?.search as { order?: string } | undefined)?.order);
    return meta(
      "Contact Us",
      "Get in touch with CAVENHUSRT customer care for orders, sizing, shipping, and support.",
      { path: "/contact", noIndex: hasOrderParam },
    );
  },
  component: Contact,
});

function Contact() {
  const { order } = Route.useSearch();
  const { user, ready, sessionToken } = useAuth();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [socialLinks, setSocialLinks] = useState<PublicSocialLinks>({});

  useEffect(() => {
    let active = true;
    Promise.resolve(getPublicSiteSocialConfigServerFn())
      .then((res) => {
        if (active && res) setSocialLinks(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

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
  const configuredSocials = [
    { key: "instagram", label: "Instagram", href: socialLinks.instagram },
    { key: "facebook", label: "Facebook", href: socialLinks.facebook },
    { key: "youtube", label: "YouTube", href: socialLinks.youtube },
    { key: "x", label: "X", href: socialLinks.x },
  ].filter((item): item is { key: string; label: string; href: string } => Boolean(item.href));

  const mailtoHref = order
    ? `mailto:support@cavenhusrt.in?subject=${encodeURIComponent(`Order Inquiry #${order}`)}`
    : "mailto:support@cavenhusrt.in";
  const contactReturnTo = order ? `/contact?order=${encodeURIComponent(order)}` : "/contact";

  const copySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText("support@cavenhusrt.in");
      setCopiedEmail(true);
      toast.success("Copied support@cavenhusrt.in");
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      toast.error("Please email support@cavenhusrt.in directly.");
    }
  };

  return (
    <InfoPage eyebrow="SUPPORT" title="Contact us">
      <p>
        Customer Support:{" "}
        <a href={mailtoHref} className="font-semibold text-foreground underline">
          support@cavenhusrt.in
        </a>{" "}
        · Mon–Sat, 10am–7pm IST
        <br />
        Fulfillment Hub: PIN 521212, India
      </p>
      {configuredSocials.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold uppercase tracking-wider text-muted-foreground">
            Official Channels:
          </span>
          {configuredSocials.map((item) => (
            <a
              key={item.key}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-silver underline-offset-4 hover:text-foreground hover:underline"
            >
              {item.label}
            </a>
          ))}
        </div>
      )}
      {order && (
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-electric">
          Order Inquiry · #{order}
        </p>
      )}
      {!ready ? (
        <div
          aria-live="polite"
          className="rounded-xl border border-border bg-card/60 px-5 py-6 text-xs text-muted-foreground"
        >
          Checking account status…
        </div>
      ) : !user ? (
        <div
          data-testid="contact-guest-panel"
          className="grid gap-4 rounded-xl border border-border bg-card/70 p-5"
        >
          <div>
            <h2 className="font-heading text-lg font-bold uppercase tracking-wide text-foreground">
              Reach Customer Care
            </h2>
            <p className="mt-1.5 text-sm text-silver leading-relaxed">
              In-account inquiry forms require signing in so your message stays linked to your order
              history. You can still reach our team directly by email anytime without signing in —
              we reply within 24 hours on business days.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={mailtoHref}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-primary-foreground hover:opacity-90 transition-opacity"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Email Support
            </a>
            <button
              type="button"
              onClick={() => void copySupportEmail()}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-background/60 px-4 py-2.5 text-xs font-semibold text-foreground hover:border-silver/60 transition-colors cursor-pointer"
            >
              {copiedEmail ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-silver" aria-hidden="true" />
              )}
              {copiedEmail ? "Email Copied" : "Copy Email Address"}
            </button>
            <Link
              to="/login"
              search={{ returnTo: contactReturnTo }}
              data-testid="contact-signin-link"
              className="inline-flex items-center rounded-md border border-silver/30 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-electric hover:border-silver/60 transition-colors"
            >
              Sign in for In-App Form
            </Link>
          </div>
        </div>
      ) : (
        <form data-testid="contact-auth-form" className="grid gap-3" onSubmit={submit}>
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
      )}
    </InfoPage>
  );
}
