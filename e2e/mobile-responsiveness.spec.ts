import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { cleanupE2eUser, closeE2eSql, getE2eSql, signE2eSessionToken } from "./helpers/e2e-db";

test.describe("Mobile Responsiveness, Live PIN Serviceability & Bag Variant Updates", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("renders without horizontal overflow on mobile and supports live PIN check & cart variant switching", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    async function assertNoHorizontalOverflow() {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    }

    // 1. Homepage mobile layout check
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: /Urban\s*Motion/i })).toBeVisible({
      timeout: 20_000,
    });
    await assertNoHorizontalOverflow();

    // 2. Shop catalog mobile layout check
    await page.goto("/shop");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: /Shop All/i })).toBeVisible();
    await assertNoHorizontalOverflow();

    // 3. Product detail mobile check + server PIN serviceability on healthy purchasable tee
    await page.locator('a[href="/product/fan-edition-18-tee"]').first().click();
    await page.waitForURL(/\/product\/fan-edition-18-tee/, { timeout: 20_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow();

    await page.getByPlaceholder("Enter PIN code").fill("521212");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(
      page.getByText(/Delivery to 521212|pending merchant credentials|currently unavailable/i),
    ).toBeVisible({
      timeout: 15_000,
    });

    // 4. Add size M -> switch variant cleanly in mobile /cart
    await page.getByRole("button", { name: "M", exact: true }).click();
    await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
    await expect(page.getByText(/Added to bag/i)).toBeVisible({ timeout: 10_000 });

    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow();

    const sizeSelect = page.locator('select[aria-label^="Size for "]').first();
    await expect(sizeSelect).toBeVisible();
    await sizeSelect.selectOption("L");
    await expect(sizeSelect).toHaveValue("L");

    // 5. Guest Proceed to Checkout -> redirects cleanly to mobile /login?returnTo=... without overflow
    await page.getByRole("link", { name: /Proceed to Checkout/i }).click();
    await page.waitForURL(/\/login\?returnTo=/, { timeout: 15_000 });
    await assertNoHorizontalOverflow();

    // 6. Open Search page on mobile -> verify filter chips & zero horizontal overflow
    await page.goto("/search");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: /^Search$/i })).toBeVisible();
    await assertNoHorizontalOverflow();

    expect(pageErrors).toEqual([]);
  });

  test("renders cleanly without horizontal overflow across small mobile (320px) and tablet (768px)", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const viewports = [
      { width: 320, height: 568 },
      { width: 768, height: 1024 },
    ];
    const routes = [
      "/",
      "/shop",
      "/product/signature-oversized-tee",
      "/cart",
      "/wishlist",
      "/login",
      "/complete-profile",
      "/admin/login",
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const route of routes) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(() => {
          const sw = document.documentElement.scrollWidth;
          const iw = window.innerWidth;
          const culprits =
            sw > iw + 1
              ? [...document.querySelectorAll("*")]
                  .filter((el) => {
                    if (el === document.documentElement || el === document.body) return false;
                    let par = el.parentElement;
                    while (par) {
                      const ps = getComputedStyle(par);
                      if (
                        ps.overflowX === "auto" ||
                        ps.overflowX === "scroll" ||
                        ps.overflowX === "hidden"
                      ) {
                        return false;
                      }
                      par = par.parentElement;
                    }
                    const r = el.getBoundingClientRect();
                    return r.right > iw + 0.5 || r.left < -0.5 || el.scrollWidth > iw + 0.5;
                  })
                  .slice(0, 12)
                  .map((el) => ({
                    tag: el.tagName,
                    cls: String(el.className || "").slice(0, 60),
                    l: Math.round(el.getBoundingClientRect().left),
                    r: Math.round(el.getBoundingClientRect().right),
                    sw: el.scrollWidth,
                    txt: (el.textContent || "").trim().slice(0, 25),
                  }))
              : [];
          return { scrollWidth: sw, innerWidth: iw, route: location.pathname, culprits };
        });
        expect(overflow.scrollWidth, JSON.stringify(overflow)).toBeLessThanOrEqual(
          overflow.innerWidth + 1,
        );
        const headerOverlap = await page.evaluate(() => {
          const header = document.querySelector("header");
          if (!header) return false;
          const logo = header.querySelector('a[aria-label*="home"] span');
          const searchLink = header.querySelector('a[aria-label="Search"]');
          const menuBtn = header.querySelector('button[aria-label="Open menu"]');
          if (!logo || !searchLink || !menuBtn) return false;
          const lr = logo.getBoundingClientRect();
          const sr = searchLink.getBoundingClientRect();
          const mr = menuBtn.getBoundingClientRect();
          return mr.right > lr.left + 1 || lr.right > sr.left + 1;
        });
        expect(headerOverlap).toBe(false);
      }

      await page.goto("/product/signature-oversized-tee");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("footer")).toHaveCount(0);
      await page.getByRole("button", { name: "M", exact: true }).click();
      await expect(page.getByTestId("garment-measurement-line")).toContainText(
        "GARMENT: Chest 42in · Length 29in · Shoulder 20in",
      );
      await page.getByRole("button", { name: /Size Chart/i }).click();
      await expect(page.getByRole("heading", { name: /^Size Chart$/i })).toBeVisible();
      const modalOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(modalOverflow.scrollWidth).toBeLessThanOrEqual(modalOverflow.innerWidth + 1);
      await page
        .getByRole("button", { name: /^Close$/i })
        .first()
        .click();

      await page.goto("/shop");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("footer")).toHaveCount(0);

      await page.goto("/wishlist");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("footer")).toHaveCount(0);

      await page.goto("/checkout");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("footer")).toHaveCount(0);
    }

    expect(pageErrors).toEqual([]);
  });
});

test.describe("Authenticated Account Redesign & Account-Only Footer Rule", () => {
  const userId = crypto.randomUUID();
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const customerEmail = `e2e-account-${suffix}@cavenhusrt-test.local`;
  const customerPhone = `94${suffix.slice(-8)}`;
  const customerName = "Aarav Mehta";

  test.beforeAll(async () => {
    const sql = getE2eSql();
    await sql`
      INSERT INTO auth.users (
        id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at
      ) VALUES (
        ${userId}::uuid,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        ${customerEmail},
        crypt('E2eAccountPass#1', gen_salt('bf')),
        now(),
        ${sql.json({ provider: "google", providers: ["google"] })},
        ${sql.json({ email: customerEmail, full_name: customerName, phone: customerPhone, profile_completed: true })},
        false,
        now(),
        now()
      )
    `;
    await sql`
      INSERT INTO public.profiles (id, email, full_name, phone, mobile_number, auth_provider, account_status, profile_completed)
      VALUES (${userId}::uuid, ${customerEmail}, ${customerName}, ${customerPhone}, ${customerPhone}, 'google', 'active', true)
      ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        phone = EXCLUDED.phone,
        mobile_number = EXCLUDED.mobile_number,
        profile_completed = true
    `;
    await sql`
      INSERT INTO public.customers (id, auth_provider_uid, full_name, email, phone, account_status)
      VALUES (${userId}::uuid, ${userId}, ${customerName}, ${customerEmail}, ${customerPhone}, 'active')
      ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone
    `;
    await sql`
      INSERT INTO public.customer_welcome (user_id)
      VALUES (${userId})
      ON CONFLICT (user_id) DO NOTHING
    `;
  });

  test.afterAll(async () => {
    const sql = getE2eSql();
    await cleanupE2eUser(customerEmail);
    await sql`DELETE FROM public.customer_welcome WHERE user_id = ${userId}`.catch(() => {});
    await sql`DELETE FROM public.customers WHERE id = ${userId}::uuid`.catch(() => {});
    await sql`DELETE FROM public.profiles WHERE id = ${userId}::uuid`.catch(() => {});
    await closeE2eSql();
  });

  test("displays redesigned Account cards & shows Footer exclusively on /account across mobile, tablet, and desktop", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const token = signE2eSessionToken({
      sub: userId,
      email: customerEmail,
      name: customerName,
      isAdmin: false,
    });

    await page.addInitScript(
      ({ authUser, authToken }) => {
        localStorage.setItem(
          "cavenhusrt_google_session",
          JSON.stringify({ user: authUser, sessionToken: authToken }),
        );
      },
      {
        authUser: {
          id: userId,
          email: customerEmail,
          phone: customerPhone,
          user_metadata: {
            full_name: customerName,
            name: customerName,
            phone: customerPhone,
            mobile_number: customerPhone,
            profile_completed: true,
          },
          app_metadata: { provider: "google" },
          isAdmin: false,
        },
        authToken: token,
      },
    );

    const viewports = [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);

      await page.goto("/shop");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("footer")).toHaveCount(0);
      await expect(page.locator('a[href="/wishlist"]:visible')).toHaveCount(1);

      await page.goto("/account");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Aarav Mehta")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("heading", { name: /^My Profile$/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /My Orders/i })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /Personal Details/i })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /Saved Addresses/i })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /Sign Out/i })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /Wishlist/i })).toHaveCount(0);
      await expect(page.getByText(/Rewards & Coupons|\bCoupons\b/i)).toHaveCount(0);
      await expect(page.getByText(/Private Client Dashboard/i)).toHaveCount(0);
      await expect(page.getByText(/Saved Bag/i)).toHaveCount(0);
      await expect(page.getByText(/Total Orders/i)).toHaveCount(0);
      await expect(page.getByText(/Admin Console/i)).toHaveCount(0);
      await expect(page.locator("footer")).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    }

    // Authenticated dedicated Wishlist workflow: save -> access via dedicated nav -> Add to Cart -> persist on reload -> remove
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/shop");
    await page.waitForLoadState("networkidle");
    await page
      .locator(".product-card-surface", { hasText: "Fan Edition No.18 Tee" })
      .getByRole("button", { name: "Add to wishlist" })
      .click();

    await page.locator('a[href="/wishlist"]:visible').click();
    await page.waitForURL(/\/wishlist/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");

    const wishCard = page.locator('[data-testid^="wishlist-card-"]').first();
    await expect(wishCard).toBeVisible({ timeout: 15_000 });
    await expect(wishCard.locator("img")).toBeVisible();
    await expect(wishCard.locator('a[href^="/product/"]').first()).toBeVisible();
    await expect(wishCard.getByText(/Colour:/)).toBeVisible();
    await wishCard.getByRole("button", { name: /Add to Cart/i }).click();
    await expect(wishCard.getByRole("button", { name: /^Added$/i })).toBeVisible();
    await page.waitForLoadState("networkidle");

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.locator('[data-testid^="wishlist-card-"]').first()).toBeVisible({
      timeout: 15_000,
    });

    await page
      .locator('[data-testid^="wishlist-card-"]')
      .first()
      .getByRole("button", { name: /from wishlist$/i })
      .click();
    await expect(page.getByRole("heading", { name: /Your wishlist is empty/i })).toBeVisible({
      timeout: 15_000,
    });

    expect(pageErrors).toEqual([]);
  });
});
