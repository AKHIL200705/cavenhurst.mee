import { createFileRoute } from "@tanstack/react-router";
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
    "rounded-md border border-input bg-transparent px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-electric";
  return (
    <InfoPage eyebrow="SUPPORT" title="Contact us">
      <p>Email: support@cavenhusrt.in · Mon–Sat, 10am–7pm IST</p>
      {order && (
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-electric">
          Order Inquiry · #{order}
        </p>
      )}
      <form className="grid gap-3" onSubmit={submit}>
        <input
          name="name"
          required
          maxLength={100}
          placeholder="Name"
          value={name}
          onChange={(e) => setNameInput(e.target.value)}
          className={field}
        />
        <input
          name="email"
          required
          type="email"
          maxLength={255}
          placeholder="Email"
          value={email}
          onChange={(e) => setEmailInput(e.target.value)}
          className={field}
        />
        <textarea
          name="message"
          required
          maxLength={2000}
          rows={5}
          placeholder="How can we help?"
          value={message}
          onChange={(e) => setMessageInput(e.target.value)}
          className={field}
        />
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
