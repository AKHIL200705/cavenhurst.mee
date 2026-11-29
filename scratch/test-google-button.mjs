import { chromium } from "playwright";

async function testGoogleBtn() {
  console.log("Launching browser to test Google login button...");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const logs = [];
  const errors = [];
  const toasts = [];

  page.on("console", (msg) => {
    logs.push(`[${msg.type()}] ${msg.text()}`);
  });

  page.on("pageerror", (err) => {
    errors.push(err.message);
  });

  await page.goto("https://www.cavenhusrt.in/login", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);

  // Look for Google button
  const googleBtn = page.locator("button:has-text('Continue with Google'), button:has-text('Google')");
  const count = await googleBtn.count();
  console.log("Found Google buttons:", count);

  if (count > 0) {
    console.log("Clicking Google button...");
    // Listen for popup
    const popupPromise = page.waitForEvent("popup", { timeout: 5000 }).catch(() => null);
    await googleBtn.first().click();
    const popup = await popupPromise;
    if (popup) {
      console.log("POPUP OPENED! URL:", popup.url());
      await popup.waitForTimeout(2000);
      console.log("Popup title:", await popup.title());
      const body = await popup.evaluate(() => document.body.innerText).catch(() => "");
      console.log("Popup visible text:", body.slice(0, 300));
    } else {
      console.log("NO POPUP opened within 5s.");
    }
  }

  // Check for any toast messages on page
  const toastLocators = page.locator("[data-sonner-toast], .toast, [role='status']");
  const toastCount = await toastLocators.count();
  for (let i = 0; i < toastCount; i++) {
    const txt = await toastLocators.nth(i).innerText().catch(() => "");
    if (txt) toasts.push(txt);
  }

  console.log("\nToasts observed:", toasts);
  console.log("\nConsole logs (" + logs.length + "):");
  logs.forEach((l) => console.log("  ", l));
  console.log("\nPage errors (" + errors.length + "):");
  errors.forEach((e) => console.log("  ", e));

  await browser.close();
}

testGoogleBtn().catch(console.error);
