const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: "http://127.0.0.1:8768",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "phone-chromium", use: { ...devices["Pixel 7"] } },
    { name: "phone-webkit", use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command: "python3 -m http.server 8768 --bind 127.0.0.1 --directory dist",
    url: "http://127.0.0.1:8768/",
    reuseExistingServer: false,
  },
});
