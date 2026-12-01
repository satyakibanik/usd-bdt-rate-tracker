import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import collect


class CollectorTests(unittest.TestCase):
    def test_remitly_preserves_fixed_fees_and_uses_the_base_rate(self):
        conduit = {
            "source_country": "USA", "source_currency": {"alpha3": "USD"},
            "target_country": "BGD", "target_currency": {"alpha3": "BDT"},
        }

        def quote(method, fee):
            return {
                "pay_out_method": method, "pay_in_method": "BANK", "conduit": conduit,
                "fee": {"total_fee_amount": fee, "is_flat": True},
                "exchange_rate": {"base_rate": "124.34", "promotional_rate": "125.50"},
            }

        response = {
            "estimate": quote("BANK_DEPOSIT", "0.00"),
            "pay_out_price_estimates": {"estimates": [
                quote("DIRECT_TO_PHONE", "1.79"),
                quote("CASH_PICKUP", "3.99"),
            ]},
        }
        with patch.object(collect, "request_json", return_value=response):
            methods = collect.remitly()
        self.assertEqual({name: row["fee"] for name, row in methods.items()},
                         {"bank": 0.99, "mobile": 0.99, "cash": 3.99})
        self.assertEqual({row["rate"] for row in methods.values()}, {124.34})

    def test_taptap_keeps_wallets_separate_and_uses_the_base_rate(self):
        rates = {"availableCountries": [{
            "isoCountryCode": "US", "currency": "USD", "corridors": [{
                "isoCountryCode": "BD", "currency": "BDT",
                "fxRate": "124.50", "effectiveFxRate": "127.61",
                "feeSchedule": {"type": "tiered", "tiers": [
                    {"minValue": "0", "fee": "0.50"},
                    {"minValue": "100", "fee": "0.25"},
                ]},
            }],
        }]}
        fees = {"US": {"BD": [
            {"literal": f"{name}-bangladesh", "fee": fee}
            for name, fee in [
                ("bank", "1.49"), ("bank-pickup", "2.99"), ("bkash", "0.99"),
                ("nagad", "0.99"), ("rocket", "0.00"),
            ]
        ]}}
        with patch.object(collect, "request_json", side_effect=[rates, fees]):
            methods = collect.taptap()
        self.assertEqual({name: row["fee"] for name, row in methods.items()},
                         {"bank": 1.74, "cash": 3.24, "bkash": 1.24, "nagad": 1.24, "rocket": 0.25})
        self.assertEqual({row["rate"] for row in methods.values()}, {124.50})
        self.assertTrue(all(not row["flatFee"] for row in methods.values()))

    def test_failed_provider_keeps_its_last_quote_and_other_provider_updates(self):
        previous = {"recordedAt": "2026-03-17T22:00:00+00:00", "methods": {
            "bank": {"rate": 124.34, "fee": 0.99},
        }}
        latest = {"bank": {"rate": 124.50, "fee": 1.49}}
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            data = directory / "rates.json"
            data.write_text(json.dumps({"days": {"2026-03-17": {"remitly": previous}}, "checks": {}}))
            with (
                patch.object(collect, "DIST", directory),
                patch.object(collect, "DATA", data),
                patch.object(collect, "remitly", side_effect=OSError("provider unreachable")),
                patch.object(collect, "taptap", return_value=latest),
                contextlib.redirect_stdout(io.StringIO()),
            ):
                self.assertFalse(collect.update())
            result = json.loads(data.read_text())
        self.assertEqual(result["checks"], {"remitly": False, "taptap": True})
        self.assertEqual(result["days"]["2026-03-17"]["remitly"], previous)
        taptap_results = [day["taptap"]["methods"] for day in result["days"].values() if "taptap" in day]
        self.assertEqual(taptap_results, [latest])
