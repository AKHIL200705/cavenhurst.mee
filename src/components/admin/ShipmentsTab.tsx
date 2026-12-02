import { useState } from "react";
import {
  AlertTriangle,
  Truck,
  RefreshCw,
  FileText,
  CalendarClock,
  Ban,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Search,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import { formatINR } from "@/lib/pricing";
import { sanitizeCarrierUrl } from "@/lib/tracking";
import {
  assignAdminAwbServerFn,
  generateAdminLabelServerFn,
  scheduleAdminPickupServerFn,
  generateAdminManifestServerFn,
  cancelAdminShipmentServerFn,
  refreshAdminTrackingServerFn,
  syncAllAdminShipmentsTrackingServerFn,
  handleAdminNdrActionServerFn,
  updateAdminCodRemittanceServerFn,
} from "@/server/admin";

export interface AdminShipmentItem {
  id: string;
  order_id?: string | null | undefined;
  order_number?: string | null | undefined;
  provider?: string | null | undefined;
  shiprocket_order_id?: string | null | undefined;
  shiprocket_shipment_id?: string | null | undefined;
  awb_number?: string | null | undefined;
  awb_code?: string | null | undefined;
  courier_partner?: string | null | undefined;
  courier_name?: string | null | undefined;
  payment_mode?: string | null | undefined;
  pickup_pincode?: string | null | undefined;
  delivery_pincode?: string | null | undefined;
  shiprocket_origin?: string | null | undefined;
  shiprocket_destination?: string | null | undefined;
  current_tracking_location?: string | null | undefined;
  package_weight_grams?: number | null | undefined;
  package_weight?: number | null | undefined;
  volumetric_weight?: number | null | undefined;
  chargeable_weight?: number | null | undefined;
  shipping_charge?: number | null | undefined;
  pickup_status?: string | null | undefined;
  status: string;
  shipment_status?: string | null | undefined;
  shipping_label_url?: string | null | undefined;
  label_url?: string | null | undefined;
  manifest_url?: string | null | undefined;
  tracking_url?: string | null | undefined;
  estimated_delivery?: string | null | undefined;
  last_tracking_synced_at?: string | null | undefined;
  ndr_status?: string | null | undefined;
  ndr_reason?: string | null | undefined;
  ndr_attempts?: number | null | undefined;
  cod_remittance_status?: string | null | undefined;
  cod_remittance_reference?: string | null | undefined;
}

interface ShipmentsTabProps {
  shipments: AdminShipmentItem[];
  loading: boolean;
  authToken?: string | undefined;
  onRefresh: () => void;
}

export function ShipmentsTab({ shipments, loading, authToken, onRefresh }: ShipmentsTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const filteredShipments = shipments.filter((s) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return [
      s.order_number,
      s.awb_code,
      s.awb_number,
      s.courier_name,
      s.courier_partner,
      s.shiprocket_order_id,
      s.shiprocket_shipment_id,
      s.delivery_pincode,
    ]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const handleAssignAwb = async (s: AdminShipmentItem) => {
    setBusyId(`awb:${s.id}`);
    try {
      const res = await assignAdminAwbServerFn({
        data: { authToken, shipmentId: s.id, orderId: s.order_id || undefined },
      });
      toast.success(
        `AWB assigned: ${res.awbCode || "Generated"} (${res.courierName || "Shiprocket"})`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to assign AWB");
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateLabel = async (s: AdminShipmentItem) => {
    setBusyId(`label:${s.id}`);
    try {
      const res = await generateAdminLabelServerFn({
        data: { authToken, shipmentId: s.id, orderId: s.order_id || undefined },
      });
      toast.success("Shipping label generated successfully.");
      if (res.labelUrl && typeof window !== "undefined") {
        window.open(res.labelUrl, "_blank", "noopener,noreferrer");
      }
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate label");
    } finally {
      setBusyId(null);
    }
  };

  const handleSchedulePickup = async (s: AdminShipmentItem) => {
    setBusyId(`pickup:${s.id}`);
    try {
      const res = await scheduleAdminPickupServerFn({
        data: { authToken, shipmentId: s.id, orderId: s.order_id || undefined },
      });
      toast.success(
        `Pickup scheduled${res.pickupTokenNumber ? ` (Token: ${res.pickupTokenNumber})` : ""}.`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to schedule pickup");
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateManifest = async (s: AdminShipmentItem) => {
    setBusyId(`manifest:${s.id}`);
    try {
      const res = await generateAdminManifestServerFn({
        data: { authToken, shipmentId: s.id, orderId: s.order_id || undefined },
      });
      toast.success("Manifest generated successfully.");
      if (res.manifestUrl && typeof window !== "undefined") {
        window.open(res.manifestUrl, "_blank", "noopener,noreferrer");
      }
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate manifest");
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshTracking = async (s: AdminShipmentItem) => {
    const query = s.awb_code || s.awb_number || s.order_number;
    if (!query) {
      toast.error("No AWB or Order Number available to refresh tracking.");
      return;
    }
    setBusyId(`track:${s.id}`);
    try {
      const res = await refreshAdminTrackingServerFn({
        data: { authToken, query },
      });
      toast.success(
        `Tracking synced: ${res.trackingStageLabel || res.shipment?.status || "Updated"}`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to refresh tracking");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelShipment = async (s: AdminShipmentItem) => {
    if (
      !window.confirm(
        `Cancel Shiprocket shipment for order ${s.order_number || s.id}? This cancels the carrier pickup/AWB if supported.`,
      )
    ) {
      return;
    }
    setBusyId(`cancel:${s.id}`);
    try {
      const res = await cancelAdminShipmentServerFn({
        data: {
          authToken,
          shipmentId: s.id,
          orderId: s.order_id || undefined,
          awbNumber: s.awb_code || s.awb_number || undefined,
        },
      });
      toast.success(res.message || "Shipment cancelled.");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel shipment");
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchSyncTracking = async () => {
    setBusyId("batch-sync");
    try {
      const res = await syncAllAdminShipmentsTrackingServerFn({
        data: { authToken, limit: 25 },
      });
      toast.success(
        `Synced ${res.syncedCount} shipments (${res.updatedCount} updated${res.failedCount ? `, ${res.failedCount} failed` : ""}).`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to batch sync shipments");
    } finally {
      setBusyId(null);
    }
  };

  const handleNdrAction = async (s: AdminShipmentItem, action: "re-attempt" | "return") => {
    const awb = s.awb_code || s.awb_number;
    if (!awb) {
      toast.error("AWB required to submit NDR resolution.");
      return;
    }
    setBusyId(`ndr:${s.id}`);
    try {
      const res = await handleAdminNdrActionServerFn({
        data: {
          authToken,
          shipmentId: s.id,
          orderId: s.order_id || undefined,
          awb,
          action,
        },
      });
      toast.success(res.message);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit NDR action");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkCodRemitted = async (s: AdminShipmentItem) => {
    if (!s.order_id) return;
    setBusyId(`cod:${s.id}`);
    try {
      const res = await updateAdminCodRemittanceServerFn({
        data: {
          authToken,
          orderId: s.order_id,
          codRemittanceStatus: "remitted",
        },
      });
      toast.success(res.message);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to mark COD remitted");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg sm:text-xl font-bold uppercase tracking-tight text-foreground">
            Shiprocket Logistics & Fulfillment Registry
          </h2>
          <p className="text-xs text-muted-foreground font-sans">
            Dispatch control panel for AWBs, shipping charges, courier pickups, labels, manifests,
            NDR/RTO resolution, COD remittance, and live Shiprocket tracking sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter order, AWB, courier..."
              className="rounded-md border border-input bg-card px-3 py-1.5 pr-8 text-xs outline-none focus:border-electric"
            />
            <Search className="absolute right-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <button
            type="button"
            onClick={() => void handleBatchSyncTracking()}
            disabled={loading || busyId !== null}
            className="flex items-center gap-1.5 rounded-md border border-electric/40 bg-electric/15 px-3 py-1.5 text-xs font-bold text-electric hover:bg-electric/25 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyId === "batch-sync" ? "animate-spin" : ""}`} />
            Batch Sync Active
          </button>
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 font-mono text-muted-foreground border-b border-border">
              <tr>
                <th className="p-3.5">Order / Shiprocket IDs</th>
                <th className="p-3.5">AWB & Courier</th>
                <th className="p-3.5">Mode & COD</th>
                <th className="p-3.5">Route & Location</th>
                <th className="p-3.5">Shipment & Sync</th>
                <th className="p-3.5">Documents & Track</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredShipments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground italic">
                    No active shipments queued in logistics registry yet.
                  </td>
                </tr>
              ) : (
                filteredShipments.map((s) => {
                  const awb = s.awb_code || s.awb_number;
                  const courier = s.courier_name || s.courier_partner;
                  const shipStatus = s.shipment_status || s.status;
                  const labelUrl = sanitizeCarrierUrl(s.label_url || s.shipping_label_url);
                  const manifestUrl = sanitizeCarrierUrl(s.manifest_url);
                  const trackingUrl = sanitizeCarrierUrl(s.tracking_url);
                  const hasShiprocketRecord = Boolean(s.shiprocket_shipment_id);
                  const weightKg =
                    s.package_weight != null
                      ? Number(s.package_weight)
                      : Number(((s.package_weight_grams || 500) / 1000).toFixed(2));
                  const isCancelled = shipStatus === "cancelled" || s.status === "cancelled";

                  return (
                    <tr key={s.id} className="hover:bg-accent/20 transition align-top">
                      <td className="p-3.5 space-y-1">
                        <span className="font-mono font-bold text-foreground block">
                          {s.order_number || "Order Ref"}
                        </span>
                        {s.shiprocket_order_id && (
                          <span className="block font-mono text-[10px] text-muted-foreground">
                            SR Order: {s.shiprocket_order_id}
                          </span>
                        )}
                        {s.shiprocket_shipment_id && (
                          <span className="block font-mono text-[10px] text-muted-foreground">
                            SR Ship: {s.shiprocket_shipment_id}
                          </span>
                        )}
                        {!hasShiprocketRecord && s.provider !== "shiprocket" && (
                          <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-[9px] font-mono text-muted-foreground uppercase">
                            Legacy archive
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 space-y-1">
                        {awb ? (
                          <span className="font-mono font-bold text-electric block">{awb}</span>
                        ) : (
                          <span className="font-mono text-amber-400 text-[11px] block">
                            AWB Unassigned
                          </span>
                        )}
                        <span className="text-muted-foreground block">
                          {courier || "Shiprocket Network"}
                        </span>
                        {s.estimated_delivery && (
                          <span className="text-[10px] text-muted-foreground block">
                            ETD: {s.estimated_delivery}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 font-mono space-y-1">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            s.payment_mode === "cod"
                              ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                              : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          }`}
                        >
                          {s.payment_mode || "prepaid"}
                        </span>
                        <span className="block text-[11px] text-foreground">
                          {s.shipping_charge != null ? formatINR(Number(s.shipping_charge)) : "—"}
                        </span>
                        {s.payment_mode === "cod" && (
                          <span
                            className={`block text-[9px] uppercase ${
                              s.cod_remittance_status === "remitted"
                                ? "text-emerald-400"
                                : "text-amber-300/80"
                            }`}
                          >
                            COD: {s.cod_remittance_status || "pending"}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 font-mono text-[11px] space-y-1">
                        <span className="block text-foreground">
                          {s.shiprocket_origin || s.pickup_pincode || "521212"} →{" "}
                          {s.shiprocket_destination || s.delivery_pincode || "—"}
                        </span>
                        <span className="block text-muted-foreground">
                          Actual: {weightKg} kg
                          {s.volumetric_weight != null ? ` · Vol: ${s.volumetric_weight} kg` : ""}
                        </span>
                        {s.current_tracking_location && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-electric">
                            <MapPin className="h-2.5 w-2.5 shrink-0" />
                            {s.current_tracking_location}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 space-y-1">
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-foreground">
                          <Truck className="h-3 w-3 text-electric" /> {shipStatus}
                        </span>
                        <span className="block text-[10px] font-mono text-muted-foreground uppercase">
                          Pickup: {s.pickup_status || "unscheduled"}
                        </span>
                        {s.ndr_status && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-mono text-amber-300">
                            <AlertTriangle className="h-2.5 w-2.5" /> NDR:{" "}
                            {s.ndr_status.replace(/_/g, " ")}
                          </span>
                        )}
                        {s.last_tracking_synced_at && (
                          <span className="block text-[9px] font-mono text-muted-foreground">
                            Sync:{" "}
                            {new Date(s.last_tracking_synced_at).toLocaleString("en-IN", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 space-y-1">
                        {labelUrl && (
                          <a
                            href={labelUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-electric hover:underline font-medium text-[11px] mr-2"
                          >
                            <FileText className="h-3 w-3" /> Label
                          </a>
                        )}
                        {manifestUrl && (
                          <a
                            href={manifestUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-electric hover:underline font-medium text-[11px] mr-2"
                          >
                            <ClipboardList className="h-3 w-3" /> Manifest
                          </a>
                        )}
                        {trackingUrl && (
                          <a
                            href={trackingUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-silver hover:underline font-medium text-[11px]"
                          >
                            <ExternalLink className="h-3 w-3" /> Track
                          </a>
                        )}
                        {!labelUrl && !manifestUrl && !trackingUrl && (
                          <span className="text-muted-foreground text-[11px]">No links yet</span>
                        )}
                      </td>

                      <td className="p-3.5">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {!awb && s.shiprocket_shipment_id && !isCancelled && (
                            <button
                              type="button"
                              onClick={() => void handleAssignAwb(s)}
                              disabled={busyId !== null}
                              className="inline-flex items-center gap-1 rounded border border-electric/40 bg-electric/15 px-2 py-1 text-[10px] font-bold text-electric hover:bg-electric/25 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Assign AWB
                            </button>
                          )}
                          {s.shiprocket_shipment_id && !isCancelled && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleGenerateLabel(s)}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-semibold hover:bg-accent disabled:opacity-50"
                              >
                                <FileText className="h-3 w-3" /> Label
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSchedulePickup(s)}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-semibold hover:bg-accent disabled:opacity-50"
                              >
                                <CalendarClock className="h-3 w-3" /> Pickup
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleGenerateManifest(s)}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-semibold hover:bg-accent disabled:opacity-50"
                              >
                                <ClipboardList className="h-3 w-3" /> Manifest
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleRefreshTracking(s)}
                            disabled={busyId !== null}
                            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-semibold hover:bg-accent disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${busyId === `track:${s.id}` ? "animate-spin" : ""}`}
                            />{" "}
                            Track
                          </button>
                          {s.ndr_status && awb && !isCancelled && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleNdrAction(s, "re-attempt")}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                              >
                                Re-attempt
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleNdrAction(s, "return")}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                              >
                                Request RTO
                              </button>
                            </>
                          )}
                          {s.payment_mode === "cod" &&
                            shipStatus === "delivered" &&
                            s.cod_remittance_status !== "remitted" &&
                            s.order_id && (
                              <button
                                type="button"
                                onClick={() => void handleMarkCodRemitted(s)}
                                disabled={busyId !== null}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                              >
                                Mark COD Remitted
                              </button>
                            )}
                          {!isCancelled && hasShiprocketRecord && (
                            <button
                              type="button"
                              onClick={() => void handleCancelShipment(s)}
                              disabled={busyId !== null}
                              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                            >
                              <Ban className="h-3 w-3" /> Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
