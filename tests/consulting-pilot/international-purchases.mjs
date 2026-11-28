// Run after the client build. All browser requests are fulfilled locally.
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const build = resolve(process.env.CONSULTING_CLIENT_BUILD || "dist/public");
const hosts = new Set(["superadmin.fixture.test", "learner.fixture.test"]);
const purchase = {
  product: "course", status: "COMPLETED", email: "buyer@example.invalid",
  checkout_id: "00000000-0000-4000-8000-000000000001", created_at: "2026-11-28", confirmed_at: "2026-11-28",
  amount_xaf: 150000, settlement: { country: "KEN", currency: "KES", amount: "32250" },
};

async function serveFixture(route) {
  const url = new URL(route.request().url());
  if (!hosts.has(url.hostname)) return route.abort();
  switch (url.pathname) {
    case "/api/platform-admin/status":
      return route.fulfill({ json: { isPlatformAdmin: true, mfaVerified: true } });
    case "/api/platform-admin/consulting-purchases":
      return route.fulfill({ json: {
        mode: "sandbox", items: url.searchParams.get("status") === "FAILED" ? [] : [purchase], hasNext: false,
      } });
    case "/api/auth/user":
      return route.fulfill({ json: {
        id: "learner", role: "owner", businessName: "Pressing fictif", currentSite: { id: 1 }, legalAcceptance: { required: false },
      } });
    case "/api/consulting-pilot":
      return route.fulfill({ json: {
        mode: "sandbox", title: "Formation", amount: 150000, checkoutAmount: 150000, status: "UNPAID", themes: [],
      } });
  }
  if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, json: {} });
  const file = join(build, extname(url.pathname) ? url.pathname : "index.html");
  try {
    await access(file);
    return await route.fulfill({ path: file });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return route.fulfill({ status: 404 });
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const context = await browser.newContext({
      locale: "fr-FR", viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block",
    });
    await context.route("**/*", serveFixture);
    const page = await context.newPage();
    await page.goto("https://superadmin.fixture.test/");
    await page.getByRole("tab", { name: "Achats Xpress Consulting" }).click();
    await page.getByText(/Payé.*KES.*KEN/).waitFor();
    await page.getByLabel("Statut", { exact: true }).selectOption("FAILED");
    await page.getByText("Aucun achat pour ces critères.").waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto("https://learner.fixture.test/mes-formations");
    await page.getByRole("button", { name: "Acheter la formation" }).click();
    await page.getByRole("dialog").getByText(/pays de votre portefeuille/).waitFor();
    console.log("PASS", width, "px · registre Super Admin, filtres et récapitulatif client");
    await context.close();
  }
} finally {
  await browser.close();
}
