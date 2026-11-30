import { useState } from "react";
import { formatINR } from "@/lib/pricing";
import { sanitizeCarrierUrl } from "@/lib/tracking";
import {
  X,
  Truck,
  CreditCard,
  User,
  MapPin,
  RotateCcw,
  Ban,
  History,
  FileText,
  CalendarClock,
  RefreshCw,
  ClipboardList,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import {
  updateAdminOrderStatusServerFn,
  cancelAdminOrderServerFn,
  createAdminShipmentServerFn,
  assignAdminAwbServerFn,
  generateAdminLabelServerFn,
  scheduleAdminPickupServerFn,
  generateAdminManifestServerFn,
  cancelAdminShipmentServerFn,
  refreshAdminTrackingServerFn,
  initiateAdminRefundServerFn,
} from "@/server/admin";

export interface OrderStatusHistoryItem {
  id: string;
  status: string;
  comment?: string | null | undefined;
  changed_by?: string | null | undefined;
  created_at: string;
}

export interface ShipmentTrackingEventItem {
  id?: string | undefined;
  status: string;
  location?: string | null | undefined;
  details?: string | null | undefined;
  event_time?: string | null | undefined;
}

export interface OrderDetailsOrder {
  id: string;
  order_number?: string | null | undefined;
  created_at: string;
  status: string;
  shipment_status?: string | null | undefined;
  payment_method?: string | null | undefined;
  payment_status: string;
  razorpay_payment_id?: string | null | undefined;
  razorpay_order_id?: string | null | undefined;
  shiprocket_order_id?: string | null | undefined;
  shiprocket_shipment_id?: string | null | undefined;
  courier_partner?: string | null | undefined;
  courier_name?: string | null | undefined;
  awb_number?: string | null | undefined;
  awb_code?: string | null | undefined;
  shipping_charge?: number | null | undefined;
  package_weight?: number | null | undefined;
  pickup_status?: string | null | undefined;
  label_url?: string | null | undefined;
  manifest_url?: string | null | undefined;
  tracking_url?: string | null | undefined;
  customer_name?: string | null | undefined;
  customer_email?: string | null | undefined;
  customer_phone?: string | null | undefined;
  subtotal?: number | null | undefined;
  discount?: number | null | undefined;
  shipping_fee?: number | null | undefined;
  taxes?: number | null | undefined;
  total: number;
}

export interface OrderDetailsItem {
  id?: string | undefined;
  name: string;
  size: string;
  color: string;
  qty: number;
  price: number;
  product_id?: string | null | undefined;
}

export interface OrderDetailsAddress {
  full_name?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  address_line1?: string | null | undefined;
  address_line2?: string | null | undefined;
  city?: string | null | undefined;
  state?: string | null | undefined;
  pincode?: string | null | undefined;
  country?: string | null | undefined;
}

export interface OrderDetailsPayment {
  id?: string | undefined;
  payment_id?: string | undefined;
  razorpay_payment_id?: string | null | undefined;
  razorpay_order_id?: string | null | undefined;
  amount?: number | undefined;
  currency?: string | undefined;
  status?: string | undefined;
  payment_method?: string | null | undefined;
  created_at?: string | undefined;
}

export interface OrderDetailsShipment {
  id?: string | undefined;
  shiprocket_order_id?: string | null | undefined;
  shiprocket_shipment_id?: string | null | undefined;
  courier_partner?: string | null | undefined;
  courier_name?: string | null | undefined;
  awb_number?: string | null | undefined;
  awb_code?: string | null | undefined;
  status?: string | null | undefined;
  shipment_status?: string | null | undefined;
  pickup_status?: string | null | undefined;
  shipping_charge?: number | null | undefined;
  package_weight?: number | null | undefined;
  shipping_label_url?: string | null | undefined;
  label_url?: string | null | undefined;
  manifest_url?: string | null | undefined;
  tracking_url?: string | null | undefined;
}

export interface OrderDetailsRefund {
  id: string;
  razorpay_refund_id?: string | null | undefined;
  amount: number;
  status: string;
  reason?: string | null | undefined;
  created_at?: string | undefined;
}

export interface OrderDetailsProps {
  order: OrderDetailsOrder;
  items: OrderDetailsItem[];
  address?: OrderDetailsAddress | null | undefined;
  payment?: OrderDetailsPayment | null | undefined;
  shipment?: OrderDetailsShipment | null | undefined;
  refunds: OrderDetailsRefund[];
  history?: OrderStatusHistoryItem[] | undefined;
  tracking?: ShipmentTrackingEventItem[] | undefined;
  authToken?: string | undefined;
  onClose: () => void;
  onUpdated: () => void;
}

export function OrderDetailsDialog({
  order,
  items,
  address,
  payment,
  shipment,
  refunds,
  history = [],
  tracking = [],
  authToken,
  onClose,
  onUpdated,
}: OrderDetailsProps) {
  const [loading, setLoading] = useState(false);
  const [newStatus, setNewStatus] = useState(order.status || "processing");
  const [newShipmentStatus, setNewShipmentStatus] = useState(
    order.shipment_status || "unfulfilled",
  );
  const [refundAmount, setRefundAmount] = useState<string>(String(order.total || 0));
  const [refundReason, setRefundReason] = useState("");
  const [showRefundForm, setShowRefundForm] = useState(false);

  const handleUpdateStatus = async () => {
    setLoading(true);
    try {
      await updateAdminOrderStatusServerFn({
        data: {
          authToken,
          orderId: order.id,
          status: newStatus,
          shipmentStatus: newShipmentStatus,
        },
      });
      toast.success("Order status updated successfully.");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update order status");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!window.confirm("Are you sure you want to cancel this order and restock items?")) return;
    setLoading(true);
    try {
      await cancelAdminOrderServerFn({
        data: {
          authToken,
          orderId: order.id,
          reason: "Cancelled by administrator via operations portal",
        },
      });
      toast.success("Order cancelled and inventory successfully restocked.");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cancellation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateShipment = async () => {
    setLoading(true);
    try {
      const res = await createAdminShipmentServerFn({
        data: {
          authToken,
          orderId: order.id,
        },
      });
      toast.success(
        `Shipment created: AWB ${res.result.awbCode || res.result.awbNumber || "Pending"} via ${res.result.courierName || res.result.courierPartner || "Shiprocket"}`,
      );
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to dispatch shipment");
    } finally {
      setLoading(false);
    }
  };

  const handleAssignAwb = async () => {
    setLoading(true);
    try {
      const res = await assignAdminAwbServerFn({ data: { authToken, orderId: order.id } });
      toast.success(`AWB generated: ${res.awbCode || "Assigned"}`);
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to assign AWB");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateLabel = async () => {
    setLoading(true);
    try {
      const res = await generateAdminLabelServerFn({ data: { authToken, orderId: order.id } });
      toast.success("Shiprocket label generated.");
      if (res.labelUrl && typeof window !== "undefined") {
        window.open(res.labelUrl, "_blank", "noopener,noreferrer");
      }
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Label generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSchedulePickup = async () => {
    setLoading(true);
    try {
      const res = await scheduleAdminPickupServerFn({ data: { authToken, orderId: order.id } });
      toast.success(
        `Courier pickup scheduled${res.pickupTokenNumber ? ` (${res.pickupTokenNumber})` : ""}.`,
      );
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pickup scheduling failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateManifest = async () => {
    setLoading(true);
    try {
      const res = await generateAdminManifestServerFn({ data: { authToken, orderId: order.id } });
      toast.success("Manifest generated.");
      if (res.manifestUrl && typeof window !== "undefined") {
        window.open(res.manifestUrl, "_blank", "noopener,noreferrer");
      }
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Manifest generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshTracking = async () => {
    const query =
      shipment?.awb_code ||
      shipment?.awb_number ||
      order.awb_code ||
      order.awb_number ||
      order.order_number;
    if (!query) {
      toast.error("No AWB or Order Number found for tracking sync.");
      return;
    }
    setLoading(true);
    try {
      const res = await refreshAdminTrackingServerFn({ data: { authToken, query } });
      toast.success(`Tracking updated: ${res.trackingStageLabel || "Synced"}`);
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tracking refresh failed");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelShipment = async () => {
    if (!window.confirm("Cancel Shiprocket shipment for this order?")) return;
    setLoading(true);
    try {
      const res = await cancelAdminShipmentServerFn({ data: { authToken, orderId: order.id } });
      toast.success(res.message || "Shipment cancelled.");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel shipment");
    } finally {
      setLoading(false);
    }
  };

  const handleProcessRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(refundAmount);
    if (!amount || amount <= 0 || amount > order.total) {
      toast.error(`Refund amount must be between ₹1 and ₹${order.total}`);
      return;
    }

    setLoading(true);
    try {
      const res = await initiateAdminRefundServerFn({
        data: {
          authToken,
          orderId: order.id,
          amountInRupees: amount,
          reason: refundReason || "Customer refund requested",
        },
      });
      toast.success(`Refund initiated successfully on Razorpay (ID: ${res.refundId})`);
      setShowRefundForm(false);
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Refund initiation failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-4xl rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-2xl space-y-6 my-8 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="font-heading text-xs uppercase tracking-wider text-silver">
                ORDER DETAILS
              </span>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                {order.order_number || order.id.slice(0, 8)}
              </span>
            </div>
            <h2 className="mt-1 font-heading text-xl sm:text-2xl font-bold uppercase tracking-tight text-foreground">
              Order Fulfillment & Payment Docket
            </h2>
            <p className="text-xs text-muted-foreground">
              Placed on {new Date(order.created_at).toLocaleString()}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 2-Column Overview */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Customer & Address */}
          <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-silver uppercase tracking-brand">
              <User className="h-4 w-4 text-electric" /> Customer Profile
            </div>
            <div className="text-xs space-y-1">
              <p className="font-bold text-sm text-foreground">
                {address?.full_name || order.customer_name || "Guest Customer"}
              </p>
              <p className="text-muted-foreground">
                Email: {address?.email || order.customer_email || "Not provided"}
              </p>
              <p className="text-muted-foreground">
                Phone: {address?.phone || order.customer_phone || "Not provided"}
              </p>
            </div>

            <div className="pt-2 border-t border-border/50">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-silver mb-1">
                <MapPin className="h-3.5 w-3.5 text-amber-500" /> Shipping Destination
              </div>
              {address ? (
                <div className="text-xs text-muted-foreground leading-relaxed">
                  <p>{address.address_line1}</p>
                  {address.address_line2 && <p>{address.address_line2}</p>}
                  <p>
                    {address.city}, {address.state} — {address.pincode}
                  </p>
                  <p>{address.country}</p>
                </div>
              ) : (
                <p className="text-xs italic text-muted-foreground">No physical address stored.</p>
              )}
            </div>
          </div>

          {/* Payment & Logistics Status */}
          <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-silver uppercase tracking-brand">
              <CreditCard className="h-4 w-4 text-emerald-500" /> Financial & Shipping State
            </div>
            <div className="text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Payment Method:</span>
                <span className="font-mono font-bold uppercase">
                  {order.payment_method === "cod" ? "Cash On Delivery" : "Razorpay Online"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Payment Status:</span>
                <span
                  className={`font-mono font-bold uppercase ${
                    order.payment_status === "paid" ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {order.payment_status}
                </span>
              </div>
              {(order.razorpay_payment_id || payment?.razorpay_payment_id) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">Razorpay Payment ID:</span>
                  <span className="font-mono text-[11px] break-all select-all">
                    {order.razorpay_payment_id || payment?.razorpay_payment_id}
                  </span>
                </div>
              )}
              {(order.razorpay_order_id || payment?.razorpay_order_id) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">Razorpay Order ID:</span>
                  <span className="font-mono text-[11px] break-all select-all">
                    {order.razorpay_order_id || payment?.razorpay_order_id}
                  </span>
                </div>
              )}
              {payment?.status && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Gateway State:</span>
                  <span className="font-mono text-[11px] uppercase text-silver">
                    {payment.status}
                    {payment.currency ? ` (${payment.currency})` : ""}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-border/50">
                <span className="text-muted-foreground">Shipment Courier:</span>
                <span className="font-semibold">
                  {order.courier_name ||
                    order.courier_partner ||
                    shipment?.courier_name ||
                    shipment?.courier_partner ||
                    "Unassigned"}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">AWB Tracking Number:</span>
                <span className="font-mono font-bold text-electric break-all">
                  {order.awb_code ||
                    order.awb_number ||
                    shipment?.awb_code ||
                    shipment?.awb_number ||
                    "None"}
                </span>
              </div>
              {(order.shiprocket_order_id || shipment?.shiprocket_order_id) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">Shiprocket Order / Ship ID:</span>
                  <span className="font-mono text-[11px] break-all">
                    {order.shiprocket_order_id || shipment?.shiprocket_order_id} /{" "}
                    {order.shiprocket_shipment_id || shipment?.shiprocket_shipment_id || "—"}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Pickup Status:</span>
                <span className="font-mono text-[11px] uppercase">
                  {order.pickup_status || shipment?.pickup_status || "unscheduled"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Shipping Charge / Weight:</span>
                <span className="font-mono text-[11px]">
                  {formatINR(
                    Number(
                      order.shipping_charge ?? shipment?.shipping_charge ?? order.shipping_fee ?? 0,
                    ),
                  )}{" "}
                  · {order.package_weight ?? shipment?.package_weight ?? 0.5} kg
                </span>
              </div>
              {(() => {
                const labelHref = sanitizeCarrierUrl(
                  order.label_url || shipment?.label_url || shipment?.shipping_label_url,
                );
                const manifestHref = sanitizeCarrierUrl(
                  order.manifest_url || shipment?.manifest_url,
                );
                const trackingHref = sanitizeCarrierUrl(
                  order.tracking_url || shipment?.tracking_url,
                );
                if (!labelHref && !manifestHref && !trackingHref) return null;
                return (
                  <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                    {labelHref && (
                      <a
                        href={labelHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-electric hover:underline font-medium"
                      >
                        <FileText className="h-3 w-3" /> Label PDF
                      </a>
                    )}
                    {manifestHref && (
                      <a
                        href={manifestHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-electric hover:underline font-medium"
                      >
                        <ClipboardList className="h-3 w-3" /> Manifest PDF
                      </a>
                    )}
                    {trackingHref && (
                      <a
                        href={trackingHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-silver hover:underline font-medium"
                      >
                        <ExternalLink className="h-3 w-3" /> Live Track
                      </a>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Itemized Products Table */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-brand text-silver">
            Purchased Garments ({items.length})
          </h3>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 font-mono text-muted-foreground border-b border-border">
                <tr>
                  <th className="p-3">Garment</th>
                  <th className="p-3">Size</th>
                  <th className="p-3">Colour</th>
                  <th className="p-3 text-center">Qty</th>
                  <th className="p-3 text-right">Price</th>
                  <th className="p-3 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center italic text-muted-foreground">
                      No order items recorded in database.
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-accent/20">
                      <td className="p-3 font-medium text-foreground">{item.name}</td>
                      <td className="p-3 font-mono">{item.size}</td>
                      <td className="p-3">{item.color}</td>
                      <td className="p-3 text-center font-mono">{item.qty}</td>
                      <td className="p-3 text-right font-mono">{formatINR(item.price)}</td>
                      <td className="p-3 text-right font-mono font-bold">
                        {formatINR(item.price * item.qty)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Totals Breakdown */}
        <div className="flex justify-end">
          <div className="w-full sm:w-72 space-y-1.5 rounded-xl border border-border bg-background/50 p-4 text-xs">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal:</span>
              <span className="font-mono">{formatINR(order.subtotal || order.total)}</span>
            </div>
            {Boolean(order.discount) && (
              <div className="flex justify-between text-emerald-400">
                <span>Promotional Discount:</span>
                <span className="font-mono">-{formatINR(order.discount || 0)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>Shipping Fee:</span>
              <span className="font-mono">
                {order.shipping_fee ? formatINR(order.shipping_fee) : "Free"}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Taxes (GST Included):</span>
              <span className="font-mono">{formatINR(order.taxes || 0)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold border-t border-border pt-2 text-foreground">
              <span>Total Amount:</span>
              <span className="font-mono text-emerald-400">{formatINR(order.total)}</span>
            </div>
          </div>
        </div>

        {/* Existing Refunds */}
        {refunds && refunds.length > 0 && (
          <div className="rounded-xl border border-[#243d5c] bg-[#081c32] p-4 space-y-2">
            <span className="text-xs font-bold uppercase tracking-brand text-white">
              Processed Refunds
            </span>
            {refunds.map((r, i) => (
              <div
                key={i}
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
              >
                <span>Refund ID: {r.razorpay_refund_id || r.id}</span>
                <span className="font-mono font-bold text-white">
                  {formatINR(r.amount)} ({r.status})
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Order Lifecycle & Audit History */}
        <div className="space-y-3 rounded-xl border border-border bg-background/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-brand text-silver">
              <History className="h-4 w-4 text-electric" /> Order Lifecycle & Audit Trail (
              {history.length})
            </div>
            {order.awb_number && tracking.length > 0 && (
              <span className="text-[11px] font-mono text-muted-foreground">
                AWB: {order.awb_number} ({tracking.length} tracking checkpoints)
              </span>
            )}
          </div>

          {history.length === 0 ? (
            <p className="text-xs italic text-muted-foreground">
              No historical status transitions recorded yet.
            </p>
          ) : (
            <div className="relative pl-4 space-y-3 before:absolute before:left-1.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
              {history.map((h, idx) => (
                <div key={h.id || idx} className="relative flex items-start gap-3 text-xs">
                  <div className="absolute -left-[14px] top-1.5 h-2 w-2 rounded-full bg-electric ring-4 ring-card" />
                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                        {h.status}
                      </span>
                      <span className="text-[11px] text-muted-foreground font-mono">
                        {new Date(h.created_at).toLocaleString()}
                      </span>
                      {h.changed_by && (
                        <span className="text-[10px] rounded bg-muted px-1.5 py-0.2 text-muted-foreground">
                          by: {h.changed_by}
                        </span>
                      )}
                    </div>
                    {h.comment && (
                      <p className="text-muted-foreground leading-relaxed">{h.comment}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Carrier Tracking Scans */}
          {tracking && tracking.length > 0 && (
            <div className="mt-4 pt-3 border-t border-border/60 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-silver">
                <Truck className="h-3.5 w-3.5 text-electric" /> Carrier Live Scans
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {tracking.map((t, idx) => (
                  <div
                    key={t.id || idx}
                    className="rounded-lg border border-border/70 bg-card/60 p-2 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between font-mono font-bold text-foreground">
                      <span>{t.status}</span>
                      <span className="text-muted-foreground text-[10px]">
                        {t.event_time ? new Date(t.event_time).toLocaleDateString() : ""}
                      </span>
                    </div>
                    {t.location && <p className="text-muted-foreground">{t.location}</p>}
                    {t.details && (
                      <p className="text-muted-foreground italic text-[10px]">{t.details}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="border-t border-border pt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Status Modifiers */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-silver">Order Status:</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value)}
                className="max-w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs outline-none focus:border-electric"
              >
                <option value="pending_payment">Pending Payment</option>
                <option value="confirmed">Confirmed</option>
                <option value="processing">Processing</option>
                <option value="packed">Packed</option>
                <option value="ready_to_ship">Ready to Ship</option>
                <option value="shipped">Shipped</option>
                <option value="in_transit">In Transit</option>
                <option value="out_for_delivery">Out for Delivery</option>
                <option value="delivered">Delivered</option>
                <option value="return_requested">Return Requested</option>
                <option value="returned">Returned</option>
                <option value="rto">RTO</option>
                <option value="cancelled">Cancelled</option>
                <option value="refunded">Refunded</option>
              </select>

              <label className="text-xs font-semibold text-silver sm:ml-2">Logistics:</label>
              <select
                value={newShipmentStatus}
                onChange={(e) => setNewShipmentStatus(e.target.value)}
                className="max-w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs outline-none focus:border-electric"
              >
                <option value="unfulfilled">Unfulfilled</option>
                <option value="created">Created</option>
                <option value="ready_to_ship">Ready to Ship</option>
                <option value="shipped">Shipped</option>
                <option value="in_transit">In Transit</option>
                <option value="out_for_delivery">Out for Delivery</option>
                <option value="delivered">Delivered</option>
                <option value="rto_initiated">RTO Initiated</option>
                <option value="rto_delivered">RTO Delivered</option>
              </select>

              <button
                onClick={handleUpdateStatus}
                disabled={loading}
                className="rounded-md bg-secondary px-3 py-1.5 text-xs font-semibold hover:bg-accent transition"
              >
                Apply Status
              </button>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {!(order.shiprocket_shipment_id || shipment?.shiprocket_shipment_id) &&
                !(order.awb_code || order.awb_number) &&
                order.status !== "cancelled" && (
                  <button
                    onClick={handleCreateShipment}
                    disabled={loading}
                    className="flex items-center gap-1.5 rounded-md bg-electric/20 border border-electric/40 px-3 py-1.5 text-xs font-bold text-electric hover:bg-electric/30 transition"
                  >
                    <Truck className="h-3.5 w-3.5" /> Dispatch with Shiprocket
                  </button>
                )}

              {(order.shiprocket_shipment_id || shipment?.shiprocket_shipment_id) &&
                !(
                  order.awb_code ||
                  order.awb_number ||
                  shipment?.awb_code ||
                  shipment?.awb_number
                ) &&
                order.status !== "cancelled" && (
                  <button
                    onClick={handleAssignAwb}
                    disabled={loading}
                    className="flex items-center gap-1.5 rounded-md bg-electric/20 border border-electric/40 px-3 py-1.5 text-xs font-bold text-electric hover:bg-electric/30 transition"
                  >
                    <Truck className="h-3.5 w-3.5" /> Assign AWB
                  </button>
                )}

              {(order.shiprocket_shipment_id || shipment?.shiprocket_shipment_id) &&
                order.status !== "cancelled" && (
                  <>
                    <button
                      onClick={handleGenerateLabel}
                      disabled={loading}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent transition"
                    >
                      <FileText className="h-3.5 w-3.5 text-electric" /> Label
                    </button>
                    <button
                      onClick={handleSchedulePickup}
                      disabled={loading}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent transition"
                    >
                      <CalendarClock className="h-3.5 w-3.5 text-electric" /> Pickup
                    </button>
                    <button
                      onClick={handleGenerateManifest}
                      disabled={loading}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent transition"
                    >
                      <ClipboardList className="h-3.5 w-3.5 text-electric" /> Manifest
                    </button>
                    <button
                      onClick={handleRefreshTracking}
                      disabled={loading}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent transition"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-electric" /> Track
                    </button>
                    <button
                      onClick={handleCancelShipment}
                      disabled={loading}
                      className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/10 transition"
                    >
                      <Ban className="h-3.5 w-3.5" /> Cancel Shipment
                    </button>
                  </>
                )}

              {order.payment_status === "paid" && order.razorpay_payment_id && (
                <button
                  onClick={() => setShowRefundForm(!showRefundForm)}
                  className="flex items-center gap-1.5 rounded-md border border-[#2b4564] bg-[#122741] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1a3454] transition"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-white" /> Razorpay Refund
                </button>
              )}

              {order.status !== "cancelled" && (
                <button
                  onClick={handleCancelOrder}
                  disabled={loading}
                  className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-white transition"
                >
                  <Ban className="h-3.5 w-3.5 text-white" /> Cancel & Restock
                </button>
              )}
            </div>
          </div>

          {/* Refund Inline Form */}
          {showRefundForm && (
            <form
              onSubmit={handleProcessRefund}
              className="rounded-xl border border-[#243d5c] bg-[#081c32] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white uppercase tracking-brand">
                  Execute Official Razorpay API Refund
                </span>
                <button
                  type="button"
                  onClick={() => setShowRefundForm(false)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Dismiss
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-silver mb-1">Refund Amount (₹)</label>
                  <input
                    type="number"
                    max={order.total}
                    min={1}
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs font-mono outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs text-silver mb-1">Administrative Reason</label>
                  <input
                    type="text"
                    placeholder="Customer cancellation or return"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-white py-2 text-xs font-bold text-[#031323] hover:bg-slate-200 transition"
              >
                {loading ? "Transmitting to Razorpay Gateway..." : "Confirm & Issue Refund"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
