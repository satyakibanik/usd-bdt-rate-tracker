const { test, expect } = require("@playwright/test");

function quote(rate, fee, option = "") {
  return { rate, fee, option, flatFee: true };
}

const snapshot = {
  checks: { remitly: true, taptap: true },
  days: {
    "2026-03-17": {
      remitly: { recordedAt: "2026-03-17T22:00:00Z", methods: {
        bank: quote(124.10, 0.99), mobile: quote(124.10, 0.99),
      } },
      taptap: { recordedAt: "2026-03-17T22:00:00Z", methods: {
        bank: quote(124.20, 1.49), mobile: quote(124.20, 0, "Rocket"),
      } },
    },
    "2026-03-18": {
      remitly: { recordedAt: "2026-03-18T22:00:00Z", methods: {
        bank: quote(124.34, 0.99), mobile: quote(124.34, 0.99), cash: quote(124.34, 3.99),
      } },
      taptap: { recordedAt: "2026-03-18T22:00:00Z", methods: {
        bank: quote(124.50, 1.49), cash: quote(124.50, 2.99),
        rocket: quote(124.50, 0, "Rocket"), bkash: quote(124.50, 0.99, "bKash"),
        nagad: quote(124.50, 0.99, "Nagad"),
      } },
    },
  },
};

test.beforeEach(async ({ page }) => {
  await page.route("**/rates.json", (route) => route.fulfill({ json: snapshot }));
  await page.goto("/");
  await expect(page.locator("#comparison-threshold")).toHaveText("Estimated break-even · $387.57 sent");
});

test("estimates transfers and budgets using the selected fees", async ({ page, hasTouch }) => {
  const activate = (locator) => hasTouch ? locator.tap() : locator.click();
  const costs = page.locator('[data-value="cost"]');
  const payouts = page.locator('[data-value="total"]');
  const effectiveRates = page.locator('[data-value="effective-rate"]');

  await expect(page.locator("footer")).not.toContainText("Gas price tracker");
  await expect(costs).toHaveText(["$100.99", "$101.49"]);
  await expect(payouts).toHaveText(["12,744.85 BDT", "12,761.25 BDT"]);
  await expect(effectiveRates).toHaveText(["126.20", "125.74"]);
  await expect(payouts.nth(1)).toHaveAttribute("data-standing", "higher");
  await expect(effectiveRates.nth(0)).toHaveAttribute("data-standing", "higher");

  await activate(page.getByText("Total budget", { exact: true }));
  await expect(costs).toHaveText(["$100.00", "$100.00"]);
  await expect(page.locator('[data-value="sent"]')).toHaveText(["$99.01", "$98.51"]);
  await expect(payouts).toHaveText(["12,618.67 BDT", "12,571.11 BDT"]);
  await expect(page.locator("#comparison-threshold")).toHaveText("Estimated break-even · $390.05 budget");

  const budget = page.getByLabel("Total budget (including fees)", { exact: true });
  await budget.fill("500");
  await expect(page.locator("#comparison-result")).toContainText("Taptap Send delivers more BDT");
  await budget.fill("1.00");
  await expect(costs).toHaveText(["$1.00", "—"]);
  await expect(page.getByRole("status")).toContainText("must exceed a provider’s fee");
  await budget.fill("100");
  await activate(page.getByText("Amount to send", { exact: true }));

  const method = page.getByLabel("Delivery method", { exact: true });
  await method.selectOption("mobile");
  const wallet = page.getByLabel("Taptap Send wallet", { exact: true });
  await wallet.selectOption("rocket");
  await expect(costs).toHaveText(["$100.99", "$100.00"]);
  await expect(effectiveRates).toHaveText(["126.20", "127.61"]);
  await wallet.selectOption("bkash");
  await expect(costs).toHaveText(["$100.99", "$100.99"]);
  await wallet.selectOption("nagad");
  await expect(costs).toHaveText(["$100.99", "$100.99"]);
  await method.selectOption("cash");
  await expect(costs).toHaveText(["$103.99", "$102.99"]);
  await activate(page.getByText("Include 2.5% incentive", { exact: true }));
  await expect(payouts).toHaveText(["12,434.00 BDT", "12,450.00 BDT"]);
});

test("desktop charts support hover and keyboard", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "Desktop hover scenario");
  const comparison = page.locator("#comparison-chart");
  await comparison.hover({ position: { x: 160, y: 120 } });
  await expect(page.locator("#comparison-tooltip")).toBeVisible();
  await comparison.press("Home");
  await expect(page.locator("#comparison-tooltip-amount")).toHaveText("$20.00 sent");
  await comparison.press("End");
  await expect(page.locator("#comparison-tooltip-amount")).toHaveText("$1,000.00 sent");
  await comparison.press("Escape");
  await expect(page.locator("#comparison-tooltip")).toBeHidden();

  const history = page.locator("#chart");
  await history.hover({ position: { x: 80, y: 85 } });
  await expect(page.locator("#history-tooltip-date")).toHaveText("Mar 17, 2026");
  await history.press("ArrowRight");
  await expect(page.locator("#history-tooltip-date")).toHaveText("Mar 18, 2026");
  await expect(page.locator("[data-history-provider]")).toHaveText(["124.34", "124.50"]);
  await page.getByLabel("Delivery method", { exact: true }).selectOption("mobile");
  await page.getByLabel("Taptap Send wallet", { exact: true }).selectOption("bkash");
  await history.press("Home");
  await expect(page.locator("[data-history-provider]")).toHaveText(["124.10", "—"]);
});

test("compares deliveries and explains the payout and cost difference", async ({ page }) => {
  const summary = page.locator("#transfer-summary");
  const table = page.getByRole("table", { name: "Compare delivery methods" });
  await expect(summary).toHaveText("Taptap Send delivers 16.40 BDT more and costs $0.50 more.");
  const updateBar = page.locator("#transfer-summary + #rate-updated");
  await expect(updateBar).toContainText("Rates last updated");
  await expect(updateBar.locator("#rate-updated-remitly time")).toHaveAttribute("datetime", "2026-03-18T22:00:00Z");
  await expect(updateBar.locator("#rate-updated-taptap time")).toContainText("Mar 18, 2026");
  await expect(page.locator("#quotes time")).toHaveCount(0);
  await expect(table.locator("time")).toHaveCount(0);
  await expect(table.getByRole("rowheader")).toHaveText(["Bank deposit", "Rocket", "bKash", "Nagad", "Cash pickup"]);
  await expect(table.getByText("General mobile wallet quote")).toBeVisible();
  await expect(table.getByRole("row", { name: /Rocket/ })).toContainText("$100.00 total · $0.00 fee");
  await expect(table.getByRole("row", { name: /Cash pickup/ })).toContainText("$102.99 total · $2.99 fee");

  await page.getByText("Total budget", { exact: true }).click();
  await expect(summary).toHaveText("Remitly delivers 47.56 BDT more for the same $100.00 total cost.");
  const bank = table.getByRole("row", { name: /Bank deposit/ });
  await expect(bank).toContainText("12,618.67 BDT");
  await expect(bank).toContainText("12,571.11 BDT");
});

test("narrow touch layouts fit and both charts respond to taps", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "Touchscreen scenario");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByLabel("Delivery method", { exact: true }).selectOption("mobile");
  await page.getByLabel("Taptap Send wallet", { exact: true }).selectOption("bkash");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByText("Tap or drag across the chart to compare amounts.")).toBeVisible();

  const comparison = page.locator("#comparison-chart");
  await comparison.tap({ position: { x: 95, y: 110 } });
  const amount = page.locator("#comparison-tooltip-amount");
  await expect(page.locator("#comparison-tooltip")).toBeVisible();
  const previous = await amount.innerText();
  await comparison.tap({ position: { x: 220, y: 110 } });
  await expect(amount).not.toHaveText(previous);
  await expect(page.locator("#comparison-tooltip")).toBeInViewport();

  const history = page.locator("#chart");
  await history.tap({ position: { x: 64, y: 85 } });
  await expect(page.locator("#comparison-tooltip")).toBeHidden();
  await expect(page.locator("#history-tooltip")).toBeVisible();
  await expect(page.locator("#history-tooltip-date")).toHaveText("Mar 17, 2026");
  await expect(page.locator("[data-history-provider]")).toHaveText(["124.10", "—"]);
  await history.tap({ position: { x: 220, y: 85 } });
  await expect(page.locator("#history-tooltip-date")).toHaveText("Mar 18, 2026");
  await expect(page.locator("[data-history-provider]")).toHaveText(["124.34", "124.50"]);
  await page.getByText("View daily rates", { exact: true }).tap();
  await expect(page.locator("#history-tooltip")).toBeHidden();
  await expect(page.locator("#rate-history tr").first()).toContainText("2026-03-18");
});

test("a finger drag updates the tooltip and a vertical swipe scrolls", async ({ page, context, browserName, hasTouch }) => {
  test.skip(browserName !== "chromium" || !hasTouch, "Native touch gesture injection uses Chromium CDP");
  const target = page.locator("#comparison-chart");
  await target.scrollIntoViewIfNeeded();
  const bounds = await target.boundingBox();
  const x = Math.round(bounds.x + 85);
  const y = Math.round(bounds.y + 124);
  const session = await context.newCDPSession(page);
  const touch = (type, x, y) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y }],
  });

  const amount = page.locator("#comparison-tooltip-amount");
  await touch("touchStart", x, y);
  await expect(page.locator("#comparison-tooltip")).toBeVisible();
  const initial = await amount.innerText();
  await touch("touchMove", x + 60, y);
  await touch("touchMove", x + 120, y);
  await expect(amount).not.toHaveText(initial);
  await touch("touchEnd");
  await expect(page.locator("#comparison-tooltip")).toBeVisible();

  const scroll = () => page.evaluate(() => window.scrollY);
  const beforeSwipe = await scroll();
  await touch("touchStart", x, y);
  for (const distance of [25, 55, 95]) await touch("touchMove", x, y - distance);
  await touch("touchEnd");
  await expect.poll(scroll).toBeGreaterThan(beforeSwipe);
  await expect(page.locator("#comparison-tooltip")).toBeHidden();
});

test("WebKit touch drag continues after pointer cancellation", async ({ page, browserName, hasTouch }) => {
  test.skip(browserName !== "webkit" || !hasTouch, "WebKit touch-event regression");
  const states = await page.locator("#comparison-chart").evaluate((canvas) => {
    const { left, top } = canvas.getBoundingClientRect();
    const x = left + 84;
    const y = top + 100;
    const tooltip = document.querySelector("#comparison-tooltip");
    const label = document.querySelector("#comparison-tooltip-amount");
    const pointer = (type) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerType: "touch", pointerId: 1, isPrimary: true, clientX: x, clientY: y,
    }));
    const touch = (type, clientX, clientY) => {
      const contact = { identifier: 1, clientX, clientY };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "touches", {
        value: type === "touchend" ? [] : [contact],
      });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };

    pointer("pointerdown");
    touch("touchstart", x, y);
    const start = label.textContent;
    pointer("pointercancel");
    const keptAfterCancel = !tooltip.hidden;
    const preventedDrag = touch("touchmove", x + 75, y + 12);
    const duringDrag = label.textContent;
    touch("touchend", x + 75, y + 12);
    const keptAfterLift = !tooltip.hidden;

    touch("touchstart", x, y);
    const preventedScroll = touch("touchmove", x + 4, y - 55);
    touch("touchend", x + 4, y - 55);
    return { start, keptAfterCancel, preventedDrag, duringDrag, keptAfterLift, preventedScroll, hiddenAfterSwipe: tooltip.hidden };
  });
  expect(states.keptAfterCancel).toBe(true);
  expect(states.preventedDrag).toBe(true);
  expect(states.duringDrag).not.toBe(states.start);
  expect(states.keptAfterLift).toBe(true);
  expect(states.preventedScroll).toBe(false);
  expect(states.hiddenAfterSwipe).toBe(true);
});
