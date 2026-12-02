import {
  formatOrderDateTime,
  formatOrderStatusLabel,
  formatPaymentPresentation,
  type CustomerOrderSummaryDTO,
} from "@/lib/customer-orders";
import { formatINR } from "@/lib/pricing";

function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates an editorial, customer-safe printable HTML receipt for a customer order
 * and opens a print preview or downloads cleanly as an HTML receipt file.
 */
export function buildOrderInvoiceHtml(order: CustomerOrderSummaryDTO): string {
  const orderRef = escapeHtml(order.order_number || order.id.slice(0, 8).toUpperCase());
  const placedText = escapeHtml(formatOrderDateTime(order.created_at) || order.created_at);
  const statusText = escapeHtml(formatOrderStatusLabel(order.status));
  const payment = formatPaymentPresentation(
    order.payment_method,
    order.payment_status,
    order.razorpay_payment_id,
  );
  const addr = order.delivery_address;

  const itemRows = order.items
    .map((item) => {
      const variant = [item.size ? `Size ${item.size}` : null, item.color || null]
        .filter(Boolean)
        .join(" · ");
      return `<tr>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e7eb;">
          <div style="font-weight:600;color:#031323;">${escapeHtml(item.name)}</div>
          ${variant ? `<div style="font-size:12px;color:#526071;">${escapeHtml(variant)}</div>` : ""}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e7eb;text-align:center;">${item.qty}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;">${escapeHtml(formatINR(item.price))}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(formatINR(item.lineTotal))}</td>
      </tr>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>CAVENHUSRT Invoice #${orderRef}</title>
    <style>
      body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #031323; background: #fff; margin: 0; padding: 32px; }
      .sheet { max-width: 720px; margin: 0 auto; border: 1px solid #d7dfe8; border-radius: 12px; padding: 32px; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #031323; padding-bottom: 20px; margin-bottom: 24px; }
      .brand { font-size: 20px; font-weight: 700; letter-spacing: 0.22em; }
      .muted { font-size: 12px; color: #526071; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px; font-size: 13px; }
      .box { background: #f5f7fa; border: 1px solid #e1e7ef; border-radius: 8px; padding: 14px; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px; }
      th { text-align: left; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #526071; border-bottom: 1px solid #cbd5e1; padding: 8px; }
      .totals { max-width: 280px; margin-left: auto; font-size: 13px; }
      .totals-row { display: flex; justify-content: space-between; padding: 4px 0; }
      .grand { border-top: 2px solid #031323; margin-top: 8px; padding-top: 10px; font-size: 15px; font-weight: 700; }
      @media print { body { padding: 0; } .no-print { display: none; } }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div>
          <div class="brand">CAVENHUSRT</div>
          <div class="muted" style="margin-top:4px;">Official Order Receipt &amp; Summary</div>
        </div>
        <div style="text-align:right;">
          <div style="font-family:monospace;font-weight:700;font-size:15px;">#${orderRef}</div>
          <div class="muted">${placedText}</div>
          <div class="muted" style="margin-top:2px;">Status: ${statusText}</div>
        </div>
      </div>

      <div class="grid">
        <div class="box">
          <div class="muted" style="text-transform:uppercase;font-weight:700;font-size:11px;margin-bottom:6px;">Delivery Address</div>
          ${
            addr
              ? `<div><strong>${escapeHtml(addr.fullName)}</strong></div>
                 <div>${escapeHtml(addr.addressLine1)}${addr.addressLine2 ? `, ${escapeHtml(addr.addressLine2)}` : ""}</div>
                 ${addr.landmark ? `<div class="muted">Landmark: ${escapeHtml(addr.landmark)}</div>` : ""}
                 <div>${escapeHtml([addr.city, addr.state].filter(Boolean).join(", "))}${addr.postalCode ? ` - ${escapeHtml(addr.postalCode)}` : ""}</div>
                 ${addr.phone ? `<div class="muted" style="margin-top:4px;">Phone: ${escapeHtml(addr.phone)}</div>` : ""}`
              : `<div class="muted">Address on file</div>`
          }
        </div>
        <div class="box">
          <div class="muted" style="text-transform:uppercase;font-weight:700;font-size:11px;margin-bottom:6px;">Payment &amp; Dispatch</div>
          <div><strong>${escapeHtml(payment.methodLabel)}</strong></div>
          <div class="muted">${escapeHtml(payment.statusLabel)}</div>
          ${payment.referenceText ? `<div class="muted" style="font-family:monospace;margin-top:4px;">${escapeHtml(payment.referenceText)}</div>` : ""}
          ${order.courier_name || order.awb_code || order.awb_number ? `<div class="muted" style="margin-top:6px;">Courier: ${escapeHtml(order.courier_name || order.courier_partner || "Assigned")} ${order.awb_code || order.awb_number ? `· AWB ${escapeHtml(order.awb_code || order.awb_number)}` : ""}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Garment</th>
            <th style="text-align:center;">Qty</th>
            <th style="text-align:right;">Unit</th>
            <th style="text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>

      <div class="totals">
        <div class="totals-row"><span>Subtotal</span><span>${escapeHtml(formatINR(order.subtotal))}</span></div>
        ${order.discount > 0 ? `<div class="totals-row"><span>Discount</span><span>- ${escapeHtml(formatINR(order.discount))}</span></div>` : ""}
        <div class="totals-row"><span>Shipping</span><span>${order.shipping_fee > 0 ? escapeHtml(formatINR(order.shipping_fee)) : "Free"}</span></div>
        ${order.taxes > 0 ? `<div class="totals-row"><span>Taxes (Inclusive)</span><span>${escapeHtml(formatINR(order.taxes))}</span></div>` : ""}
        <div class="totals-row grand"><span>Total</span><span>${escapeHtml(formatINR(order.total))}</span></div>
      </div>

      <p class="muted" style="margin-top:28px;border-top:1px solid #e5e7eb;padding-top:14px;">
        Thank you for wearing CAVENHUSRT. For support, visit www.cavenhusrt.in/contact with reference #${orderRef}.
      </p>
    </div>
  </body>
</html>`;
}

export function downloadOrderInvoice(order: CustomerOrderSummaryDTO): void {
  if (typeof window === "undefined") return;
  const html = buildOrderInvoiceHtml(order);
  const orderRef = (order.order_number || order.id.slice(0, 8).toUpperCase()).replace(
    /[^a-zA-Z0-9_-]/g,
    "",
  );
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `CAVENHUSRT-Receipt-${orderRef}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
