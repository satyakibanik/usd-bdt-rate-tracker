# USD to BDT Rate Tracker

Run the local dashboard with Python 3.9 or newer.

```sh
python3 serve.py
```

Open [the local dashboard](http://127.0.0.1:8766/). The server checks provider rates at startup and every four hours while it runs. **Refresh now** checks on demand. The open dashboard reads the saved data once a minute. To serve a snapshot without calling the providers, run `python3 -m http.server 8766 --bind 127.0.0.1 --directory dist`.

`python3 collect.py` performs a one-time update. The collector retains the last successful quote per provider and Eastern calendar day in `dist/rates.json`. It keeps the previous observations if a provider fails.

## Sources and calculation

- [Remitly](https://www.remitly.com/us/en/money-transfer/send-money-to-bangladesh) uses the base (everyday) rate from its public $100 calculator quote for each delivery method. Bank deposit and mobile wallet use a fixed $0.99 transfer fee. Cash pickup uses the pre-discount fee in the provider quote.
- [Taptap Send](https://www.taptapsend.com/en/send-money-to/bangladesh) uses the base rate and delivery fees behind its public web calculator. Choose Mobile wallet to compare Rocket, bKash, or Nagad. The wallet selector applies to Taptap Send's estimate.
- The sender pays the amount to send plus the transfer fee. The full send amount is converted to BDT, with 2.5% added to the estimated payout when the incentive is enabled. The incentive applies to eligible remittances.
- Choose **Total budget** to include the fee in the USD amount entered and compare estimated payouts at the same total cost. The calculator and comparison chart deduct each provider’s fee from that budget before conversion.
- BDT received per USD paid is the estimated recipient payout divided by the sender's total USD cost, including the transfer fee.
- Hover over either chart or tap and drag across it on a touchscreen. The comparison chart shows value at the selected amount, and Rate history shows both providers’ exchange rates for the selected date. Use the left and right arrow keys when a chart has keyboard focus.

## Tests

With Node.js 24, pnpm 11, and Python 3.12 or later available as `python3`, run:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium webkit
pnpm test
```

On Linux, add `--with-deps` to the Playwright install command if the browser system libraries are missing. `pnpm test:collector` runs the Python tests and `pnpm test:browser` runs the desktop and phone browser tests against fixed quote data on a local server. The **Tracker tests** workflow runs the same suite on pull requests to `main`, pushes to `main`, and manual runs.

## GitHub Pages

The site is buildless and lives in `dist/`. For a future deployment, the included workflow collects quotes every four hours, records the latest observations on `main`, and deploys `dist/` to GitHub Pages. Enable GitHub Actions as the Pages source and allow the workflow to write to the repository when ready to publish.
