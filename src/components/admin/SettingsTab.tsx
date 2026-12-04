import { useState, useEffect, useCallback } from "react";
import { Save, RefreshCw, Mail, Send, CheckCircle2, AlertTriangle, Globe } from "lucide-react";
import { toast } from "sonner";
import {
  updateAdminSettingsServerFn,
  getAdminEmailDiagnosticsServerFn,
  testAdminEmailDeliveryServerFn,
  getAdminSocialSettingsServerFn,
  saveAdminSocialSettingsServerFn,
} from "@/server/admin";

export interface AdminSettingsData {
  pickup_pincode?: string | null | undefined;
  pickup_address_name?: string | null | undefined;
  pickup_address_line1?: string | null | undefined;
  pickup_address_city?: string | null | undefined;
  pickup_address_state?: string | null | undefined;
  pickup_phone?: string | null | undefined;
  shiprocket_pickup_location?: string | null | undefined;
  default_package_weight_grams?: number | null | undefined;
  packaging_weight_grams?: number | null | undefined;
  default_length_cm?: number | null | undefined;
  default_breadth_cm?: number | null | undefined;
  default_height_cm?: number | null | undefined;
  package_type?: string | null | undefined;
  cod_enabled?: boolean | null | undefined;
}

interface SettingsTabProps {
  settings: AdminSettingsData | null | undefined;
  authToken?: string | undefined;
  onRefresh: () => void;
}

export function SettingsTab({ settings, authToken, onRefresh }: SettingsTabProps) {
  const [pickupPincode, setPickupPincode] = useState("521212");
  const [pickupAddressName, setPickupAddressName] = useState("CAVENHURST Dispatch Hub");
  const [pickupAddressLine1, setPickupAddressLine1] = useState("");
  const [pickupAddressCity, setPickupAddressCity] = useState("");
  const [pickupAddressState, setPickupAddressState] = useState("");
  const [pickupPhone, setPickupPhone] = useState("");
  const [shiprocketPickupLocation, setShiprocketPickupLocation] = useState("");
  const [defaultWeight, setDefaultWeight] = useState("500");
  const [packagingWeight, setPackagingWeight] = useState("20");
  const [defaultLength, setDefaultLength] = useState("30");
  const [defaultBreadth, setDefaultBreadth] = useState("25");
  const [defaultHeight, setDefaultHeight] = useState("4");
  const [packageType, setPackageType] = useState("One packed T-shirt");
  const [codEnabled, setCodEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [socialInstagram, setSocialInstagram] = useState("");
  const [socialFacebook, setSocialFacebook] = useState("");
  const [socialYoutube, setSocialYoutube] = useState("");
  const [socialX, setSocialX] = useState("");
  const [savingSocial, setSavingSocial] = useState(false);

  const [testEmail, setTestEmail] = useState("");
  const [testingEmail, setTestingEmail] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    httpStatus?: number | undefined;
    errorCategory?: string | undefined;
  } | null>(null);
  const [emailDiagnostics, setEmailDiagnostics] = useState<
    Array<{
      id: string;
      recipient_masked: string;
      purpose: string;
      emailjs_status: string | null;
      emailjs_http_status: number | null;
      error_category: string | null;
      diagnostic_message: string | null;
      created_at: string;
    }>
  >([]);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);

  const loadEmailDiagnostics = useCallback(async () => {
    setLoadingDiagnostics(true);
    try {
      const rows = await getAdminEmailDiagnosticsServerFn({ data: { authToken } });
      setEmailDiagnostics(rows || []);
    } catch {
      /* ignore transient fetch failure */
    } finally {
      setLoadingDiagnostics(false);
    }
  }, [authToken]);

  useEffect(() => {
    void loadEmailDiagnostics();
  }, [loadEmailDiagnostics]);

  useEffect(() => {
    let active = true;
    Promise.resolve(getAdminSocialSettingsServerFn({ data: { authToken } }))
      .then((res) => {
        if (!active || !res) return;
        setSocialInstagram(res.instagram || "");
        setSocialFacebook(res.facebook || "");
        setSocialYoutube(res.youtube || "");
        setSocialX(res.x || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authToken]);

  const handleSaveSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSocial(true);
    try {
      const res = await saveAdminSocialSettingsServerFn({
        data: {
          authToken,
          links: {
            instagram: socialInstagram,
            facebook: socialFacebook,
            youtube: socialYoutube,
            x: socialX,
          },
        },
      });
      setSocialInstagram(res.links.instagram || "");
      setSocialFacebook(res.links.facebook || "");
      setSocialYoutube(res.links.youtube || "");
      setSocialX(res.links.x || "");
      toast.success("Official social media links saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save social settings");
    } finally {
      setSavingSocial(false);
    }
  };

  const handleTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testEmail.trim()) {
      toast.error("Enter a test recipient email address.");
      return;
    }
    setTestingEmail(true);
    setTestResult(null);
    try {
      const res = await testAdminEmailDeliveryServerFn({
        data: { authToken, testEmail: testEmail.trim() },
      });
      setTestResult(res);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
      await loadEmailDiagnostics();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to run EmailJS delivery test.";
      setTestResult({ success: false, message });
      toast.error(message);
    } finally {
      setTestingEmail(false);
    }
  };

  useEffect(() => {
    if (settings) {
      setPickupPincode(settings.pickup_pincode || "521212");
      setPickupAddressName(settings.pickup_address_name || "CAVENHURST Dispatch Hub");
      setPickupAddressLine1(settings.pickup_address_line1 || "");
      setPickupAddressCity(settings.pickup_address_city || "");
      setPickupAddressState(settings.pickup_address_state || "");
      setPickupPhone(settings.pickup_phone || "");
      setShiprocketPickupLocation(settings.shiprocket_pickup_location || "");
      setDefaultWeight(String(settings.default_package_weight_grams || 500));
      setPackagingWeight(
        String(
          settings.packaging_weight_grams !== undefined && settings.packaging_weight_grams !== null
            ? settings.packaging_weight_grams
            : 20,
        ),
      );
      setDefaultLength(String(settings.default_length_cm || 30));
      setDefaultBreadth(String(settings.default_breadth_cm || 25));
      setDefaultHeight(String(settings.default_height_cm || 4));
      setPackageType(settings.package_type || "One packed T-shirt");
      setCodEnabled(settings.cod_enabled ?? true);
    }
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await updateAdminSettingsServerFn({
        data: {
          authToken,
          settings: {
            pickup_pincode: pickupPincode.trim(),
            pickup_address_name: pickupAddressName.trim(),
            pickup_address_line1: pickupAddressLine1.trim(),
            pickup_address_city: pickupAddressCity.trim(),
            pickup_address_state: pickupAddressState.trim(),
            pickup_phone: pickupPhone.trim(),
            shiprocket_pickup_location: shiprocketPickupLocation.trim() || undefined,
            default_package_weight_grams: Number(defaultWeight) || 500,
            packaging_weight_grams: Math.max(0, Number(packagingWeight) || 0),
            default_length_cm: Number(defaultLength) || 30,
            default_breadth_cm: Number(defaultBreadth) || 25,
            default_height_cm: Number(defaultHeight) || 4,
            package_type: packageType.trim(),
            cod_enabled: codEnabled,
          },
        },
      });

      toast.success("Shipping and dispatch configurations saved successfully.");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update settings");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="font-heading text-lg sm:text-xl font-bold uppercase tracking-tight text-foreground">
          Store Logistics & Dispatch Hub Settings
        </h2>
        <p className="text-xs text-muted-foreground font-sans">
          Origin coordinates and package dimensions used by Shiprocket to compute live courier
          serviceability, shipping charges, and schedule courier pickups.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-xl border border-border bg-card p-6 shadow-sm text-xs"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block font-semibold text-silver mb-1.5">Origin Pickup Pincode</label>
            <input
              type="text"
              required
              value={pickupPincode}
              onChange={(e) => setPickupPincode(e.target.value)}
              placeholder="521212"
              className="w-full rounded-md border border-input bg-background p-2 font-mono text-sm outline-none focus:border-gold"
            />
          </div>

          <div>
            <label className="block font-semibold text-silver mb-1.5">
              Dispatch Hub / Warehouse Name
            </label>
            <input
              type="text"
              required
              value={pickupAddressName}
              onChange={(e) => setPickupAddressName(e.target.value)}
              placeholder="CAVENHURST Dispatch Hub"
              className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
            />
          </div>
        </div>

        <div>
          <label className="block font-semibold text-silver mb-1.5">Hub Street Address Line</label>
          <input
            type="text"
            value={pickupAddressLine1}
            onChange={(e) => setPickupAddressLine1(e.target.value)}
            placeholder="Enter verified warehouse or dispatch street address"
            className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block font-semibold text-silver mb-1.5">City</label>
            <input
              type="text"
              value={pickupAddressCity}
              onChange={(e) => setPickupAddressCity(e.target.value)}
              placeholder="City"
              className="w-full rounded-md border border-input bg-background p-2 outline-none"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">State</label>
            <input
              type="text"
              value={pickupAddressState}
              onChange={(e) => setPickupAddressState(e.target.value)}
              placeholder="Andhra Pradesh"
              className="w-full rounded-md border border-input bg-background p-2 outline-none"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">Dispatch Phone</label>
            <input
              type="text"
              value={pickupPhone}
              onChange={(e) => setPickupPhone(e.target.value)}
              placeholder="+91 9XXXXXXXXX"
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 pt-2 border-t border-border">
          <div>
            <label className="block font-semibold text-silver mb-1.5">
              Shiprocket Pickup Location Nickname
            </label>
            <input
              type="text"
              value={shiprocketPickupLocation}
              onChange={(e) => setShiprocketPickupLocation(e.target.value)}
              placeholder="Primary"
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">
              Actual Packaging Weight (grams)
            </label>
            <input
              type="number"
              min={0}
              max={5000}
              step={5}
              required
              value={packagingWeight}
              onChange={(e) => setPackagingWeight(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none focus:border-gold"
            />
            <span className="mt-1 block text-[10px] text-muted-foreground">
              Added once per parcel to the sum of GSM/variant garment weights.
            </span>
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">
              Fallback Item Weight (grams)
            </label>
            <input
              type="number"
              min={100}
              step={10}
              required
              value={defaultWeight}
              onChange={(e) => setDefaultWeight(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none"
            />
            <span className="mt-1 block text-[10px] text-muted-foreground">
              Used only if an item lacks both variant weight and fabric GSM.
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div className="sm:col-span-1">
            <label className="block font-semibold text-silver mb-1.5">Length (cm)</label>
            <input
              type="number"
              min={1}
              step={1}
              value={defaultLength}
              onChange={(e) => setDefaultLength(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block font-semibold text-silver mb-1.5">Breadth (cm)</label>
            <input
              type="number"
              min={1}
              step={1}
              value={defaultBreadth}
              onChange={(e) => setDefaultBreadth(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block font-semibold text-silver mb-1.5">Height (cm)</label>
            <input
              type="number"
              min={1}
              step={1}
              value={defaultHeight}
              onChange={(e) => setDefaultHeight(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 font-mono outline-none"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block font-semibold text-silver mb-1.5">Package Packaging Type</label>
            <input
              type="text"
              required
              value={packageType}
              onChange={(e) => setPackageType(e.target.value)}
              placeholder="One packed T-shirt"
              className="w-full rounded-md border border-input bg-background p-2 outline-none"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-border">
          <label className="flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={codEnabled}
              onChange={(e) => setCodEnabled(e.target.checked)}
              className="rounded border-input text-gold"
            />
            <span>Enable Cash on Delivery (COD) Checkout in Storefront</span>
          </label>
        </div>

        <div className="flex justify-end pt-4 border-t border-border">
          <button
            type="submit"
            disabled={submitting}
            className="flex items-center gap-2 rounded-md bg-primary px-6 py-2.5 font-bold text-primary-foreground hover:opacity-90 transition disabled:opacity-50"
          >
            {submitting ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Configuration
          </button>
        </div>
      </form>

      {/* EmailJS OTP Delivery Test & Diagnostics */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-sm text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-heading text-base font-bold uppercase tracking-tight text-foreground">
              <Mail className="h-4 w-4 text-electric" /> EmailJS OTP Delivery Test & Diagnostics
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Verify live EmailJS API acceptance and inspect recent OTP dispatch results. If EmailJS
              returns HTTP 200 without appearing in your inbox, check Spam/Promotions, your
              connected Gmail Sent/Inbox for bounces, and EmailJS Dashboard History.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadEmailDiagnostics()}
            disabled={loadingDiagnostics}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 font-semibold hover:bg-accent"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingDiagnostics ? "animate-spin" : ""}`} />{" "}
            Refresh Logs
          </button>
        </div>

        <form onSubmit={handleTestEmail} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            required
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="recipient@example.com"
            className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-xs outline-none focus:border-electric"
          />
          <button
            type="submit"
            disabled={testingEmail}
            className="flex items-center justify-center gap-1.5 rounded-md bg-secondary px-4 py-2 font-bold uppercase tracking-wider text-foreground hover:bg-secondary/80 disabled:opacity-50"
          >
            {testingEmail ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send Test OTP
          </button>
        </form>

        {testResult && (
          <div
            className={`flex items-start gap-2 rounded-lg border p-3 ${
              testResult.success
                ? "border-[#2b4564] bg-[#122741] text-white"
                : "border-[#233b56] bg-[#08192e] text-[#cbd5e1]"
            }`}
          >
            {testResult.success ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{testResult.message}</p>
              {testResult.errorCategory && testResult.errorCategory !== "NONE" && (
                <p className="mt-0.5 font-mono text-[10px]">Category: {testResult.errorCategory}</p>
              )}
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left">
            <thead className="border-b border-border bg-muted/40 font-mono text-[11px] text-muted-foreground">
              <tr>
                <th className="p-2.5">Timestamp</th>
                <th className="p-2.5">Recipient</th>
                <th className="p-2.5">Purpose</th>
                <th className="p-2.5">HTTP / Status</th>
                <th className="p-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-[11px]">
              {emailDiagnostics.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-center text-muted-foreground italic">
                    No EmailJS delivery attempts recorded yet.
                  </td>
                </tr>
              ) : (
                emailDiagnostics.slice(0, 12).map((row) => (
                  <tr key={row.id} className="hover:bg-accent/20">
                    <td className="p-2.5 text-muted-foreground whitespace-nowrap">
                      {new Date(row.created_at).toLocaleString()}
                    </td>
                    <td className="p-2.5">{row.recipient_masked}</td>
                    <td className="p-2.5 uppercase">{row.purpose}</td>
                    <td className="p-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          row.emailjs_status === "SUCCESS"
                            ? "border border-[#2b4564] bg-[#122741] text-white"
                            : "border border-[#233b56] bg-[#08192e] text-[#9fb2c9]"
                        }`}
                      >
                        {row.emailjs_http_status || "-"} {row.emailjs_status}
                      </span>
                    </td>
                    <td className="p-2.5 text-muted-foreground max-w-xs truncate">
                      {row.diagnostic_message || row.error_category || "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Official Social Media Profiles Card */}
      <form
        onSubmit={handleSaveSocial}
        className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-4 text-xs"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-4 w-4 text-electric" />
            <div>
              <h3 className="font-heading text-base font-bold uppercase tracking-wider text-foreground">
                Official Social Media Profiles
              </h3>
              <p className="text-muted-foreground font-sans mt-0.5">
                Only verified https:// URLs entered here appear in the storefront footer and Contact
                page. Blank fields stay hidden cleanly.
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block font-semibold text-silver mb-1.5">Instagram URL</label>
            <input
              type="url"
              value={socialInstagram}
              onChange={(e) => setSocialInstagram(e.target.value)}
              placeholder="https://instagram.com/..."
              className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">Facebook URL</label>
            <input
              type="url"
              value={socialFacebook}
              onChange={(e) => setSocialFacebook(e.target.value)}
              placeholder="https://facebook.com/..."
              className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">YouTube URL</label>
            <input
              type="url"
              value={socialYoutube}
              onChange={(e) => setSocialYoutube(e.target.value)}
              placeholder="https://youtube.com/..."
              className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
            />
          </div>
          <div>
            <label className="block font-semibold text-silver mb-1.5">X (Twitter) URL</label>
            <input
              type="url"
              value={socialX}
              onChange={(e) => setSocialX(e.target.value)}
              placeholder="https://x.com/..."
              className="w-full rounded-md border border-input bg-background p-2 outline-none focus:border-gold"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={savingSocial}
            className="flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50 transition shadow"
          >
            <Save className="h-4 w-4" />
            {savingSocial ? "Saving..." : "Save Social Links"}
          </button>
        </div>
      </form>
    </div>
  );
}
