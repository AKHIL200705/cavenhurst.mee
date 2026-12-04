import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDb } from "@/server/db";
import { isSupportedCatalogSize } from "@/lib/products";
import { getAuthenticatedCustomerId, resolveIsActiveAdmin } from "./auth-helpers";
import {
  cancelAuthenticatedCustomerOrder,
  fetchAuthenticatedCustomerOrderDetails,
  listAuthenticatedCustomerOrders,
} from "./customer-orders";

function postgrestLiteral(val: string): string {
  return `"${val.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Server Function: Get customer addresses
 */
export const getCustomerAddressesServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) {
      return [];
    }

    const sql = getDb();
    if (sql) {
      try {
        const custUuid =
          auth.customerUuid &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
            ? auth.customerUuid
            : null;
        const rows = await sql`
          SELECT * FROM public.customer_addresses
          WHERE customer_auth_uid = ${auth.id}
             OR (${custUuid ? sql`customer_id = ${custUuid}::uuid` : sql`false`})
          ORDER BY is_default DESC, created_at DESC
        `;
        return Array.from(rows || []);
      } catch (dbErr) {
        console.warn("[Customer Addresses] Direct DB notice, falling back to REST:", dbErr);
      }
    }

    const { data: addresses, error } = await supabaseAdmin
      .from("customer_addresses")
      .select("*")
      .or(
        auth.customerUuid
          ? `customer_id.eq.${postgrestLiteral(auth.customerUuid)},customer_auth_uid.eq.${postgrestLiteral(auth.id)}`
          : `customer_auth_uid.eq.${postgrestLiteral(auth.id)}`,
      )
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[Customer Addresses] Fetch error:", error);
      return [];
    }

    return addresses || [];
  });

/**
 * Server Function: Get authenticated customer's orders with pricing, delivery address,
 * and latest shipment status/ETD metadata for instant order details rendering.
 */
export const getCustomerOrdersServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) {
      throw new Error("Authentication required to view your orders.");
    }
    return listAuthenticatedCustomerOrders(auth);
  });

/**
 * Server Function: Get full details & Shiprocket tracking timeline for a single
 * customer-owned order (strictly rejects unauthenticated callers & non-owners).
 */
export const getCustomerOrderDetailsServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: {
      authToken?: string | undefined;
      orderId: string;
      syncTracking?: boolean | undefined;
      forceSync?: boolean | undefined;
    }) => params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    return fetchAuthenticatedCustomerOrderDetails(auth, {
      orderId: data.orderId,
      syncTracking: data.syncTracking,
      forceSync: data.forceSync,
    });
  });

/**
 * Server Function: Customer-initiated cancellation for eligible pre-dispatch orders.
 */
export const cancelCustomerOrderServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: { authToken?: string | undefined; orderId: string; reason?: string | undefined }) =>
      params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    return cancelAuthenticatedCustomerOrder(auth, {
      orderId: data.orderId,
      reason: data.reason,
    });
  });

/**
 * Server Function: Add or update customer address
 */
export const saveCustomerAddressServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: {
      authToken?: string | undefined;
      id?: string | undefined;
      fullName: string;
      phone: string;
      addressLine1: string;
      addressLine2?: string | undefined;
      city: string;
      state: string;
      postalCode: string;
      country?: string | undefined;
      addressType?: string | undefined;
      isDefault?: boolean | undefined;
    }) => params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      throw new Error("Authentication required to manage addresses.");
    }

    if (!data.fullName.trim() || !data.phone.trim() || !data.addressLine1.trim()) {
      throw new Error("Full name, phone, and address line 1 are required.");
    }
    if (!/^[1-9]\d{5}$/.test(data.postalCode.trim())) {
      throw new Error("Valid 6-digit postal PIN code required.");
    }

    // Ensure customer UUID exists in public.customers
    const sql = getDb();
    if (sql) {
      try {
        let customerUuid =
          auth.customerUuid &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
            ? auth.customerUuid
            : undefined;
        if (!customerUuid) {
          const [newCust] = await sql<{ id: string }[]>`
            INSERT INTO public.customers (auth_provider_uid, full_name, email, phone, account_status, updated_at)
            VALUES (${auth.id}, ${data.fullName.trim()}, ${auth.email || null}, ${data.phone.trim()}, 'active', now())
            ON CONFLICT (auth_provider_uid) DO UPDATE SET
              full_name = EXCLUDED.full_name,
              phone = EXCLUDED.phone,
              updated_at = now()
            RETURNING id
          `;
          customerUuid = newCust?.id;
        }

        if (data.isDefault && customerUuid) {
          await sql`
            UPDATE public.customer_addresses
            SET is_default = false, updated_at = now()
            WHERE customer_id = ${customerUuid}::uuid OR customer_auth_uid = ${auth.id}
          `;
        } else if (data.isDefault) {
          await sql`
            UPDATE public.customer_addresses
            SET is_default = false, updated_at = now()
            WHERE customer_auth_uid = ${auth.id}
          `;
        }

        if (data.id) {
          await sql`
            UPDATE public.customer_addresses
            SET full_name = ${data.fullName.trim()},
                phone = ${data.phone.trim()},
                address_line1 = ${data.addressLine1.trim()},
                address_line2 = ${data.addressLine2?.trim() || null},
                city = ${data.city.trim()},
                state = ${data.state.trim()},
                postal_code = ${data.postalCode.trim()},
                country = ${data.country?.trim() || "India"},
                address_type = ${data.addressType || "shipping"},
                is_default = ${Boolean(data.isDefault)},
                updated_at = now()
            WHERE id = ${data.id}::uuid
              AND (customer_auth_uid = ${auth.id} OR (${customerUuid ? sql`customer_id = ${customerUuid}::uuid` : sql`false`}))
          `;
          return { success: true, id: data.id };
        } else {
          const [inserted] = await sql<{ id: string }[]>`
            INSERT INTO public.customer_addresses (
              customer_id, customer_auth_uid, full_name, phone, address_line1, address_line2,
              city, state, postal_code, country, address_type, is_default
            ) VALUES (
              ${customerUuid ? sql`${customerUuid}::uuid` : null},
              ${auth.id},
              ${data.fullName.trim()},
              ${data.phone.trim()},
              ${data.addressLine1.trim()},
              ${data.addressLine2?.trim() || null},
              ${data.city.trim()},
              ${data.state.trim()},
              ${data.postalCode.trim()},
              ${data.country?.trim() || "India"},
              ${data.addressType || "shipping"},
              ${Boolean(data.isDefault)}
            ) RETURNING id
          `;
          if (!inserted) throw new Error("Failed to save customer address.");
          return { success: true, id: inserted.id };
        }
      } catch (dbErr) {
        console.warn("[Save Customer Address] Direct DB notice, falling back to REST:", dbErr);
      }
    }

    let customerUuid = auth.customerUuid;
    if (!customerUuid) {
      const { data: newCust } = await supabaseAdmin
        .from("customers")
        .upsert(
          {
            auth_provider_uid: auth.id,
            full_name: data.fullName.trim(),
            email: auth.email || null,
            phone: data.phone.trim(),
            account_status: "active",
          },
          { onConflict: "auth_provider_uid" },
        )
        .select("id")
        .single();
      customerUuid = newCust?.id;
    }

    // If marked default, unset existing default
    if (data.isDefault && customerUuid) {
      await supabaseAdmin
        .from("customer_addresses")
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq("customer_id", customerUuid);
    }

    if (data.id) {
      // Update existing address
      const { error } = await supabaseAdmin
        .from("customer_addresses")
        .update({
          full_name: data.fullName.trim(),
          phone: data.phone.trim(),
          address_line1: data.addressLine1.trim(),
          address_line2: data.addressLine2?.trim() || null,
          city: data.city.trim(),
          state: data.state.trim(),
          postal_code: data.postalCode.trim(),
          country: data.country?.trim() || "India",
          address_type: data.addressType || "shipping",
          is_default: Boolean(data.isDefault),
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id)
        .or(
          customerUuid
            ? `customer_id.eq.${postgrestLiteral(customerUuid)},customer_auth_uid.eq.${postgrestLiteral(auth.id)}`
            : `customer_auth_uid.eq.${postgrestLiteral(auth.id)}`,
        );

      if (error) {
        console.error("[Customer Address] Update error:", error);
        throw new Error("Unable to update your saved address right now.");
      }
      return { success: true, id: data.id };
    } else {
      // Insert new address
      const { data: inserted, error } = await supabaseAdmin
        .from("customer_addresses")
        .insert({
          customer_id: customerUuid || null,
          customer_auth_uid: auth.id,
          full_name: data.fullName.trim(),
          phone: data.phone.trim(),
          address_line1: data.addressLine1.trim(),
          address_line2: data.addressLine2?.trim() || null,
          city: data.city.trim(),
          state: data.state.trim(),
          postal_code: data.postalCode.trim(),
          country: data.country?.trim() || "India",
          address_type: data.addressType || "shipping",
          is_default: Boolean(data.isDefault),
        })
        .select("id")
        .single();

      if (error) {
        console.error("[Customer Address] Insert error:", error);
        throw new Error("Unable to save your address right now.");
      }
      return { success: true, id: inserted.id };
    }
  });

/**
 * Server Function: Delete customer address
 */
export const deleteCustomerAddressServerFn = createServerFn({ method: "POST" })
  .validator((params: { authToken?: string | undefined; addressId: string }) => params)
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) throw new Error("Authentication required.");

    const sql = getDb();
    if (sql) {
      try {
        const custUuid =
          auth.customerUuid &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
            ? auth.customerUuid
            : null;
        await sql`
          DELETE FROM public.customer_addresses
          WHERE id = ${data.addressId}::uuid
            AND (customer_auth_uid = ${auth.id} OR (${custUuid ? sql`customer_id = ${custUuid}::uuid` : sql`false`}))
        `;
        return { success: true };
      } catch (dbErr) {
        console.warn("[Delete Customer Address] Direct DB notice, falling back to REST:", dbErr);
      }
    }

    const { error } = await supabaseAdmin
      .from("customer_addresses")
      .delete()
      .eq("id", data.addressId)
      .or(
        auth.customerUuid
          ? `customer_id.eq.${postgrestLiteral(auth.customerUuid)},customer_auth_uid.eq.${postgrestLiteral(auth.id)}`
          : `customer_auth_uid.eq.${postgrestLiteral(auth.id)}`,
      );

    if (error) {
      console.error("[Customer Address] Delete error:", error);
      throw new Error("Unable to remove this address right now.");
    }
    return { success: true };
  });

export interface CustomerProfileData {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  mobileNumber: string | null;
  avatarUrl: string | null;
  profileCompleted: boolean;
  sizePreference?: string | null;
}

export interface CustomerCouponOffer {
  code: string;
  discountType: string;
  discountValue: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
  expiresAt: string | null;
}

/**
 * Server Function: Check customer profile completion status
 */
export const checkProfileCompletionServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) {
      return {
        authenticated: false,
        userId: null,
        email: null,
        fullName: null,
        mobileNumber: null,
        profileCompleted: false,
        isAdmin: false,
      };
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.id);
    const authUuid = isUuid ? auth.id : null;
    const cleanEmail = auth.email?.toLowerCase().trim() || null;

    const sql = getDb();
    let profile: Record<string, unknown> | null = null;

    const loadProfilePromise = (async () => {
      if (sql) {
        try {
          if (authUuid) {
            const [p] = await sql`
              SELECT id, full_name, email, mobile_number, phone, profile_completed
              FROM public.profiles
              WHERE id = ${authUuid}::uuid
              LIMIT 1
            `;
            if (p) return p;
          }

          if (cleanEmail) {
            const [p] = await sql`
              SELECT id, full_name, email, mobile_number, phone, profile_completed
              FROM public.profiles
              WHERE lower(email) = ${cleanEmail}
              LIMIT 1
            `;
            if (p) return p;
          }
        } catch (dbErr) {
          console.warn("[checkProfileCompletion] DB query note:", dbErr);
        }
      }

      try {
        const { data: p } = await supabaseAdmin
          .from("profiles")
          .select("id, full_name, email, mobile_number, phone, profile_completed")
          .eq(authUuid ? "id" : "email", authUuid || cleanEmail || "")
          .maybeSingle();
        if (p) return p as unknown as Record<string, unknown>;
      } catch {
        /* ignore */
      }
      return null;
    })();

    const [loadedProfile, isAdmin] = await Promise.all([
      loadProfilePromise,
      resolveIsActiveAdmin(auth.id, auth.email),
    ]);
    profile = loadedProfile;

    const fullName = (profile?.["full_name"] as string | null)?.trim() || null;
    const rawMobile =
      (profile?.["mobile_number"] as string | null) ||
      (profile?.["phone"] as string | null) ||
      null;
    const cleanMobile = rawMobile ? rawMobile.replace(/\D/g, "").slice(-10) : null;
    const hasValidName = Boolean(
      fullName && fullName.length >= 2 && fullName.toLowerCase() !== "customer",
    );
    const hasValidMobile = Boolean(cleanMobile && cleanMobile.length === 10);
    const isCompleted = Boolean(profile?.["profile_completed"] || (hasValidName && hasValidMobile));

    return {
      authenticated: true,
      userId: auth.id,
      email: auth.email || null,
      fullName,
      mobileNumber: cleanMobile,
      profileCompleted: isCompleted,
      isAdmin,
    };
  });

/**
 * Server Function: Complete mandatory customer profile (full_name and 10-digit mobile number)
 */
export const completeCustomerProfileServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: {
      authToken?: string | undefined;
      fullName: string;
      mobileNumber: string;
      countryCode?: string | undefined;
    }) => params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      throw new Error("Authentication required. Please sign in to complete your profile.");
    }

    const trimmedName = data.fullName.trim();
    if (!trimmedName || trimmedName.length < 2) {
      throw new Error("Please enter your full legal name (minimum 2 characters).");
    }

    // Normalize mobile number to exactly 10 digits
    const cleanDigits = data.mobileNumber.replace(/\D/g, "");
    const normalizedPhone = cleanDigits.length > 10 ? cleanDigits.slice(-10) : cleanDigits;

    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      throw new Error(
        "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
      );
    }

    const sql = getDb();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.id);
    const authUuid = isUuid ? auth.id : null;
    const cleanEmail = auth.email?.toLowerCase().trim() || null;

    // 1. Enforce unique mobile number constraint across other customer accounts
    if (sql) {
      try {
        const existingDuplicate = await sql`
          SELECT id, email FROM public.profiles
          WHERE (mobile_number = ${normalizedPhone} OR phone = ${normalizedPhone})
            AND (${authUuid ? sql`id != ${authUuid}::uuid` : sql`true`})
            AND (${cleanEmail ? sql`lower(email) != ${cleanEmail}` : sql`true`})
          LIMIT 1
        `;
        if (existingDuplicate && existingDuplicate.length > 0) {
          throw new Error(
            "This mobile number is already registered with another CAVENHURST account. Please enter your unique 10-digit mobile number.",
          );
        }
      } catch (dupErr) {
        if (dupErr instanceof Error && dupErr.message.includes("already registered")) {
          throw dupErr;
        }
      }
    }

    // 2. Persist to public.profiles
    let profileSaved = false;
    if (sql && authUuid) {
      try {
        await sql`
          INSERT INTO public.profiles (
            id, email, full_name, mobile_number, phone, profile_completed, updated_at
          ) VALUES (
            ${authUuid}::uuid, ${cleanEmail}, ${trimmedName}, ${normalizedPhone}, ${normalizedPhone}, true, now()
          )
          ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            mobile_number = EXCLUDED.mobile_number,
            phone = EXCLUDED.phone,
            profile_completed = true,
            updated_at = now();
        `;
        profileSaved = true;
      } catch (err: unknown) {
        const pgErr = err as { code?: string; message?: string };
        if (
          pgErr?.code === "23505" ||
          pgErr?.message?.includes("idx_profiles_mobile_number_unique")
        ) {
          throw new Error(
            "This mobile number is already registered with another CAVENHURST account. Please enter your unique 10-digit mobile number.",
          );
        }
        console.warn("[completeCustomerProfile] SQL profiles upsert notice:", err);
      }
    }

    if (!profileSaved) {
      const { error: upsertErr } = await supabaseAdmin.from("profiles").upsert({
        id: authUuid || auth.id,
        email: cleanEmail,
        full_name: trimmedName,
        mobile_number: normalizedPhone,
        phone: normalizedPhone,
        profile_completed: true,
        updated_at: new Date().toISOString(),
      });

      if (upsertErr) {
        if (upsertErr.code === "23505" || upsertErr.message.includes("unique")) {
          throw new Error(
            "This mobile number is already registered with another CAVENHURST account. Please enter your unique 10-digit mobile number.",
          );
        }
        throw new Error(upsertErr.message || "Failed to save profile record.");
      }
    }

    // 3. Mirror into public.customers for seamless order and address book synchronization
    let customerMirrored = false;
    if (sql) {
      try {
        await sql`
          INSERT INTO public.customers (auth_provider_uid, full_name, email, phone, account_status, updated_at)
          VALUES (${auth.id}, ${trimmedName}, ${cleanEmail}, ${normalizedPhone}, 'active', now())
          ON CONFLICT (auth_provider_uid) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = COALESCE(EXCLUDED.email, public.customers.email),
            phone = EXCLUDED.phone,
            account_status = 'active',
            updated_at = now()
        `;
        customerMirrored = true;
      } catch (custErr) {
        console.warn("[completeCustomerProfile] SQL customers sync notice:", custErr);
      }
    }
    if (!customerMirrored) {
      try {
        await supabaseAdmin.from("customers").upsert(
          {
            auth_provider_uid: auth.id,
            full_name: trimmedName,
            email: cleanEmail,
            phone: normalizedPhone,
            account_status: "active",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "auth_provider_uid" },
        );
      } catch (custErr) {
        console.warn("[completeCustomerProfile] customers sync notice:", custErr);
      }
    }

    // 4. Update auth.users metadata if authenticated via Supabase GoTrue
    if (sql && authUuid) {
      try {
        await sql`
          UPDATE auth.users SET
            updated_at = now(),
            raw_user_meta_data = (
              CASE WHEN pg_catalog.jsonb_typeof(raw_user_meta_data) = 'object' THEN raw_user_meta_data ELSE '{}'::jsonb END
            ) || ${sql.json({
              full_name: trimmedName,
              name: trimmedName,
              phone: normalizedPhone,
              mobile_number: normalizedPhone,
              profile_completed: true,
            })}
          WHERE id = ${authUuid}::uuid
        `;
      } catch {
        /* ignore */
      }
    }

    return {
      success: true,
      profile: {
        id: auth.id,
        fullName: trimmedName,
        mobileNumber: normalizedPhone,
        email: cleanEmail,
        profileCompleted: true,
      },
    };
  });

/**
 * Server Function: Get customer profile
 */
export const getCustomerProfileServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }): Promise<CustomerProfileData | null> => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) return null;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.id);
    const authUuid = isUuid ? auth.id : null;
    const cleanEmail = auth.email?.toLowerCase().trim() || null;

    const sql = getDb();
    if (sql) {
      try {
        let profile = null;
        if (authUuid) {
          const [p] = await sql`
            SELECT p.id, p.full_name, p.email, p.phone, p.mobile_number, p.avatar_url, p.profile_completed
            FROM public.profiles p
            WHERE p.id = ${authUuid}::uuid
            LIMIT 1
          `;
          profile = p;
        }

        if (!profile && cleanEmail) {
          const [p] = await sql`
            SELECT p.id, p.full_name, p.email, p.phone, p.mobile_number, p.avatar_url, p.profile_completed
            FROM public.profiles p
            WHERE lower(p.email) = ${cleanEmail}
            LIMIT 1
          `;
          profile = p;
        }

        let sizePreference: string | null = null;
        try {
          const customerUuidLookup =
            auth.customerUuid &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              auth.customerUuid,
            )
              ? auth.customerUuid
              : null;
          const [metaRow] = await sql<{ size_pref: string | null }[]>`
            SELECT metadata->>'size_preference' AS size_pref
            FROM public.customers c
            WHERE (${customerUuidLookup ? sql`c.id = ${customerUuidLookup}::uuid` : sql`false`}
               OR c.auth_provider_uid = ${auth.id}
               OR (${cleanEmail ? sql`lower(c.email) = ${cleanEmail}` : sql`false`}))
            LIMIT 1
          `;
          if (metaRow?.size_pref && isSupportedCatalogSize(metaRow.size_pref)) {
            sizePreference = metaRow.size_pref.trim();
          }
        } catch {
          /* non-fatal metadata read */
        }

        if (profile) {
          const fn = (profile["full_name"] as string | null) ?? null;
          const mob =
            (profile["mobile_number"] as string | null) ??
            (profile["phone"] as string | null) ??
            null;
          const cleanMob = mob ? mob.replace(/\D/g, "").slice(-10) : null;
          const isDone = Boolean(
            profile["profile_completed"] ||
            (fn && fn.length >= 2 && fn !== "Customer" && cleanMob && cleanMob.length === 10),
          );

          return {
            id: profile["id"] as string,
            fullName: fn,
            email: (profile["email"] as string | null) ?? null,
            phone: cleanMob,
            mobileNumber: cleanMob,
            avatarUrl: (profile["avatar_url"] as string | null) ?? null,
            profileCompleted: isDone,
            sizePreference,
          };
        }

        const customerUuid =
          auth.customerUuid &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
            ? auth.customerUuid
            : null;

        const [cust] = await sql`
          SELECT c.id, c.full_name, c.email, c.phone, c.profile_image, c.metadata
          FROM public.customers c
          WHERE (${customerUuid ? sql`c.id = ${customerUuid}::uuid` : sql`false`}
             OR c.auth_provider_uid = ${auth.id}
             OR (${cleanEmail ? sql`lower(c.email) = ${cleanEmail}` : sql`false`}))
          LIMIT 1
        `;
        if (cust) {
          const cfn = (cust["full_name"] as string | null) ?? null;
          const cmob = (cust["phone"] as string | null) ?? null;
          const cleanCmob = cmob ? cmob.replace(/\D/g, "").slice(-10) : null;
          const isDone = Boolean(
            cfn && cfn.length >= 2 && cfn !== "Customer" && cleanCmob && cleanCmob.length === 10,
          );
          const custMeta =
            cust["metadata"] && typeof cust["metadata"] === "object"
              ? (cust["metadata"] as Record<string, unknown>)
              : null;
          const metaSizePref =
            typeof custMeta?.["size_preference"] === "string" &&
            isSupportedCatalogSize(custMeta["size_preference"])
              ? custMeta["size_preference"].trim()
              : sizePreference;

          return {
            id: cust["id"] as string,
            fullName: cfn,
            email: (cust["email"] as string | null) ?? null,
            phone: cleanCmob,
            mobileNumber: cleanCmob,
            avatarUrl: (cust["profile_image"] as string | null) ?? null,
            profileCompleted: isDone,
            sizePreference: metaSizePref ?? null,
          };
        }
      } catch (dbErr) {
        console.warn("[getCustomerProfileServerFn] DB notice:", dbErr);
      }
    }

    return {
      id: auth.id,
      fullName: null,
      email: auth.email || null,
      phone: null,
      mobileNumber: null,
      avatarUrl: null,
      profileCompleted: false,
    };
  });

/**
 * Server Function: Update customer profile details
 */
export const updateCustomerProfileServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: {
      authToken?: string | undefined;
      fullName?: string | undefined;
      email?: string | undefined;
      phone?: string | undefined;
      mobileNumber?: string | undefined;
      sizePreference?: string | null | undefined;
    }) => params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) throw new Error("Authentication required.");

    const sql = getDb();
    if (!sql) throw new Error("Unable to access your account details right now.");

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.id);
    const authUuid = isUuid ? auth.id : null;
    const currentAuthEmail = auth.email?.toLowerCase().trim() || null;
    const requestedEmail = data.email?.toLowerCase().trim() || null;
    if (requestedEmail && !/^\S+@\S+\.\S+$/.test(requestedEmail)) {
      throw new Error("Please enter a valid email address.");
    }
    if (requestedEmail && currentAuthEmail && requestedEmail !== currentAuthEmail) {
      throw new Error("Your verified account email cannot be replaced without re-verification.");
    }
    const cleanEmail = currentAuthEmail || requestedEmail || null;
    const cleanName = data.fullName?.trim() || null;
    const rawPhone = data.mobileNumber || data.phone;
    const cleanPhone = rawPhone ? rawPhone.replace(/\D/g, "").slice(-10) : null;
    const hasSizePrefUpdate = data.sizePreference !== undefined;
    const cleanSizePreference =
      typeof data.sizePreference === "string" && data.sizePreference.trim()
        ? data.sizePreference.trim()
        : null;

    if (cleanSizePreference && !isSupportedCatalogSize(cleanSizePreference)) {
      throw new Error("Please select a valid size preference.");
    }

    if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      throw new Error(
        "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
      );
    }

    // Prevent binding an email that already belongs to another customer account
    if (requestedEmail && requestedEmail !== currentAuthEmail) {
      const dupEmail = await sql<{ id: string }[]>`
        SELECT id FROM public.profiles
        WHERE lower(email) = ${requestedEmail}
          AND (${authUuid ? sql`id != ${authUuid}::uuid` : sql`true`})
        LIMIT 1
      `;
      if (dupEmail && dupEmail.length > 0) {
        throw new Error(
          "This email address is already associated with another CAVENHURST account.",
        );
      }
    }

    // Check duplicate mobile if changing phone
    if (cleanPhone && sql) {
      const dup = await sql`
        SELECT id FROM public.profiles
        WHERE (mobile_number = ${cleanPhone} OR phone = ${cleanPhone})
          AND (${authUuid ? sql`id != ${authUuid}::uuid` : sql`true`})
          AND (${cleanEmail ? sql`lower(email) != ${cleanEmail}` : sql`true`})
        LIMIT 1
      `;
      if (dup && dup.length > 0) {
        throw new Error(
          "This mobile number is already registered with another CAVENHURST account.",
        );
      }
    }

    let updatedAny = false;

    // 1. Update public.profiles
    try {
      if (authUuid) {
        await sql`
          UPDATE public.profiles SET
            email = COALESCE(${cleanEmail}, email),
            full_name = COALESCE(${cleanName}, full_name),
            mobile_number = COALESCE(${cleanPhone}, mobile_number),
            phone = COALESCE(${cleanPhone}, phone),
            updated_at = now()
          WHERE id = ${authUuid}::uuid
        `;
        updatedAny = true;
      } else if (cleanEmail) {
        await sql`
          UPDATE public.profiles SET
            full_name = COALESCE(${cleanName}, full_name),
            mobile_number = COALESCE(${cleanPhone}, mobile_number),
            phone = COALESCE(${cleanPhone}, phone),
            updated_at = now()
          WHERE lower(email) = ${cleanEmail}
        `;
        updatedAny = true;
      }
    } catch (err) {
      console.warn("[updateProfile] profiles update note:", err);
    }

    // 2. Update public.customers
    try {
      const customerUuid =
        auth.customerUuid &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.customerUuid)
          ? auth.customerUuid
          : null;

      await sql`
        UPDATE public.customers SET
          email = COALESCE(${cleanEmail}, email),
          full_name = COALESCE(${cleanName}, full_name),
          phone = COALESCE(${cleanPhone}, phone),
          metadata = CASE
            WHEN ${hasSizePrefUpdate} THEN (
              CASE WHEN pg_catalog.jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END
            ) || ${sql.json({ size_preference: cleanSizePreference })}
            ELSE metadata
          END,
          updated_at = now()
        WHERE (${customerUuid ? sql`id = ${customerUuid}::uuid` : sql`false`}
           OR auth_provider_uid = ${auth.id}
           OR (${cleanEmail ? sql`lower(email) = ${cleanEmail}` : sql`false`}))
      `;
      updatedAny = true;
    } catch (err) {
      console.warn("[updateProfile] customers update note:", err);
    }

    // 3. Update auth.users metadata (never reassign an existing verified auth email here)
    try {
      const emailToAssignOnAuth = !currentAuthEmail && cleanEmail ? cleanEmail : null;
      if (authUuid && (emailToAssignOnAuth || cleanName || cleanPhone)) {
        await sql`
          UPDATE auth.users SET
            email = COALESCE(${emailToAssignOnAuth}, email),
            updated_at = now(),
            raw_user_meta_data = raw_user_meta_data || ${sql.json({
              ...(emailToAssignOnAuth ? { email: emailToAssignOnAuth } : {}),
              ...(cleanName ? { full_name: cleanName, name: cleanName } : {}),
              ...(cleanPhone ? { phone: cleanPhone, mobile_number: cleanPhone } : {}),
            })}
          WHERE id = ${authUuid}::uuid
        `;
      }
    } catch (err) {
      console.warn("[updateProfile] auth.users update note:", err);
    }

    if (!updatedAny) {
      throw new Error("Unable to locate profile record to update.");
    }

    return { success: true };
  });

/**
 * Server Function: Read immutable customer welcome status from public.customer_welcome.
 */
export const getWelcomeStatusServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }): Promise<{ seen: boolean }> => {
    try {
      const auth = await getAuthenticatedCustomerId(data?.authToken);
      if (!auth) {
        // If unauthenticated or token expired, do not throw fatal error — allow safe fallback
        return { seen: true };
      }

      const sql = getDb();
      if (sql) {
        try {
          const [row] = await sql<{ welcome_seen_at: string | null }[]>`
            SELECT welcome_seen_at FROM public.customer_welcome WHERE user_id = ${auth.id} LIMIT 1
          `;
          return { seen: Boolean(row?.welcome_seen_at) };
        } catch (dbErr) {
          console.warn("[getWelcomeStatusServerFn] Direct DB query fallback to REST:", dbErr);
        }
      }

      const { data: row, error } = await supabaseAdmin
        .from("customer_welcome")
        .select("welcome_seen_at")
        .eq("user_id", auth.id)
        .maybeSingle();

      if (error) {
        console.warn("[getWelcomeStatusServerFn] Supabase REST check note:", error.message);
        return { seen: true };
      }

      return { seen: Boolean(row?.welcome_seen_at) };
    } catch (err) {
      console.warn("[getWelcomeStatusServerFn] Handled fallback for welcome state:", err);
      return { seen: true };
    }
  });

/**
 * Server Function: Record immutable customer welcome completion for verified user.
 */
export const completeWelcomeServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) {
      return { success: true };
    }

    const sql = getDb();
    if (sql) {
      try {
        await sql`
          INSERT INTO public.customer_welcome (user_id, welcome_seen_at)
          VALUES (${auth.id}, now())
          ON CONFLICT (user_id) DO NOTHING
        `;
        return { success: true };
      } catch (dbErr) {
        console.warn("[completeWelcomeServerFn] Direct DB insert fallback to REST:", dbErr);
      }
    }

    const { error } = await supabaseAdmin
      .from("customer_welcome")
      .upsert({ user_id: auth.id }, { onConflict: "user_id", ignoreDuplicates: true });

    if (error) {
      console.warn("[completeWelcomeServerFn] Supabase REST insert note:", error.message);
    }

    return { success: true };
  });

/**
 * Server Function: Authenticated contact support message submission.
 */
export const submitContactMessageServerFn = createServerFn({ method: "POST" })
  .validator(
    (params: { authToken?: string | undefined; name: string; email: string; message: string }) =>
      params,
  )
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      throw new Error("Please sign in to send a message.");
    }

    const name = data.name.trim().slice(0, 100);
    const email = data.email.trim().slice(0, 255);
    const message = data.message.trim().slice(0, 2000);
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || !message) {
      throw new Error("Please enter valid name, email, and message details.");
    }

    const sql = getDb();
    if (sql) {
      try {
        await sql`
          INSERT INTO public.contact_messages (user_id, name, email, message)
          VALUES (${auth.id}, ${name}, ${email}, ${message})
        `;
        return { success: true };
      } catch (dbErr) {
        console.warn("[Contact Message] Direct DB notice, falling back to REST:", dbErr);
      }
    }

    const { error } = await supabaseAdmin.from("contact_messages").insert({
      user_id: auth.id,
      name,
      email,
      message,
    });
    if (error) throw new Error("Couldn't send your message. Please try again.");
    return { success: true };
  });

/**
 * Server Function: Authenticated newsletter subscription.
 */
export const subscribeNewsletterServerFn = createServerFn({ method: "POST" })
  .validator((params: { authToken?: string | undefined; email: string }) => params)
  .handler(async ({ data }) => {
    const auth = await getAuthenticatedCustomerId(data.authToken);
    if (!auth) {
      throw new Error("Please sign in to subscribe.");
    }

    const email = data.email.trim().toLowerCase().slice(0, 255);
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      throw new Error("Enter a valid email address.");
    }

    const sql = getDb();
    if (sql) {
      try {
        await sql`
          INSERT INTO public.newsletter_subscribers (email, user_id)
          VALUES (${email}, ${auth.id})
          ON CONFLICT DO NOTHING
        `;
        return { success: true };
      } catch (dbErr) {
        const pgErr = dbErr as { code?: string };
        if (pgErr?.code === "23505") return { success: true };
        console.warn("[Newsletter] Direct DB notice, falling back to REST:", dbErr);
      }
    }

    const { error } = await supabaseAdmin
      .from("newsletter_subscribers")
      .insert({ email, user_id: auth.id });
    if (error && error.code !== "23505") {
      throw new Error("Couldn't subscribe right now. Please try again.");
    }
    return { success: true };
  });

/**
 * Server Function: Read active customer promotional coupon codes from public.coupons.
 */
export const getActiveCustomerCouponsServerFn = createServerFn({ method: "POST" })
  .validator((params?: { authToken?: string | undefined }) => params || {})
  .handler(async ({ data }): Promise<CustomerCouponOffer[]> => {
    const auth = await getAuthenticatedCustomerId(data?.authToken);
    if (!auth) return [];

    const mapCoupon = (row: Record<string, unknown>): CustomerCouponOffer => ({
      code: String(row["code"] || "").toUpperCase(),
      discountType: String(row["discount_type"] || "percentage"),
      discountValue: Number(row["discount_value"]) || 0,
      minOrderValue:
        row["min_order_value"] !== null && row["min_order_value"] !== undefined
          ? Number(row["min_order_value"])
          : null,
      maxDiscount:
        row["max_discount"] !== null && row["max_discount"] !== undefined
          ? Number(row["max_discount"])
          : null,
      expiresAt: typeof row["expires_at"] === "string" ? row["expires_at"] : null,
    });

    const sql = getDb();
    if (sql) {
      try {
        const rows = await sql<Record<string, unknown>[]>`
          SELECT code, discount_type, discount_value, min_order_value, max_discount, expires_at
          FROM public.coupons
          WHERE is_active = true
            AND (expires_at IS NULL OR expires_at > now())
          ORDER BY created_at DESC
        `;
        return Array.from(rows || [])
          .map(mapCoupon)
          .filter((c) => Boolean(c.code));
      } catch (dbErr) {
        console.warn("[getActiveCustomerCouponsServerFn] Direct DB fallback note:", dbErr);
      }
    }

    try {
      const { data: rows, error } = await supabaseAdmin
        .from("coupons")
        .select("code, discount_type, discount_value, min_order_value, max_discount, expires_at")
        .eq("is_active", true);

      if (error || !rows) return [];
      const nowMs = Date.now();
      return rows
        .map((r) => mapCoupon(r as unknown as Record<string, unknown>))
        .filter((c) => {
          if (!c.code) return false;
          if (!c.expiresAt) return true;
          const exp = new Date(c.expiresAt).getTime();
          return Number.isNaN(exp) || exp > nowMs;
        });
    } catch {
      return [];
    }
  });
