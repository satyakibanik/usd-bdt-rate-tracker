"""Collect public USD-to-BDT provider quotes and store the latest per Eastern day."""

import argparse
import json
import os
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from subprocess import CalledProcessError, check_output
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode
from uuid import uuid4
from zoneinfo import ZoneInfo

DIST = Path(__file__).resolve().parent / "dist"
DATA = DIST / "rates.json"
EASTERN = ZoneInfo("America/New_York")
REFERENCE_USD = 100
REFRESH_SECONDS = 4 * 60 * 60
TAPTAP_HEADERS = {
    "Appian-Version": "web/2022-05-03.0",
    "X-Device-Id": "web",
    "X-Device-Model": "web",
}
REMITLY_FIXED_FEES = {"bank": 0.99, "mobile": 0.99}


def request_json(url, headers):
    command = ["curl", "--fail", "--silent", "--show-error", "--max-time", "20"]
    for key, value in {"Accept": "application/json", **headers}.items():
        command.extend(["--header", f"{key}: {value}"])
    return json.loads(check_output([*command, url]))


def number(value, *, positive=False):
    result = Decimal(str(value))
    if not result.is_finite() or result < 0 or (positive and result == 0):
        raise ValueError("Invalid numeric quote")
    return result


def remitly():
    params = urlencode({
        "conduit": "USA:USD-BGD:BDT", "anchor": "SEND", "amount": REFERENCE_USD,
        "purpose": "OTHER", "customer_segment": "STANDARD",
        "customer_recognition": "UNRECOGNIZED",
    })
    data = request_json("https://api.remitly.com/v3/calculator/estimate?" + params, {
        "Remitly-DeviceEnvironmentID": str(uuid4()),
        "remittance-distro-id": "app_id_core",
        "Accept-Language": "en",
    })
    methods = {"BANK_DEPOSIT": "bank", "DIRECT_TO_PHONE": "mobile", "CASH_PICKUP": "cash"}
    rows = [data["estimate"], *data["pay_out_price_estimates"]["estimates"]]
    quotes = {}
    for row in rows:
        method = methods.get(row["pay_out_method"])
        if not method:
            continue
        conduit = row["conduit"]
        if (conduit["source_country"], conduit["source_currency"]["alpha3"],
                conduit["target_country"], conduit["target_currency"]["alpha3"]) != (
                    "USA", "USD", "BGD", "BDT"):
            raise ValueError("Unexpected Remitly corridor")
        fee = row["fee"]
        fixed_fee = REMITLY_FIXED_FEES.get(method)
        quotes[method] = {
            "rate": float(number(row["exchange_rate"]["base_rate"], positive=True)),
            "fee": fixed_fee if fixed_fee is not None else float(number(fee["total_fee_amount"])),
            "option": "Bank account payment" if row.get("pay_in_method") == "BANK" else "",
            "flatFee": fixed_fee is not None or fee.get("is_flat") is True,
        }
    if set(quotes) != set(methods.values()):
        raise ValueError("Missing Remitly delivery quote")
    return quotes


def corridor_fee(schedule):
    if schedule is None:
        return Decimal(0), True
    if schedule["type"] == "standard":
        percentage = number(schedule.get("feePercent") or 0)
        fee = number(schedule.get("flatFee") or 0) + percentage * REFERENCE_USD / 100
        if schedule.get("maxFee") is not None:
            fee = min(fee, number(schedule["maxFee"]))
        return fee, percentage == 0
    if schedule["type"] == "tiered":
        tiers = {number(row["minValue"]): number(row["fee"]) for row in schedule["tiers"]}
        threshold = max((value for value in tiers if value <= REFERENCE_USD), default=None)
        return tiers.get(threshold, Decimal(0)), False
    raise ValueError("Unknown Taptap Send fee schedule")


def taptap():
    base = "https://api.taptapsend.com"
    rates = request_json(base + "/api/fxRates", TAPTAP_HEADERS)
    usa = next(row for row in rates["availableCountries"]
               if (row["isoCountryCode"], row["currency"]) == ("US", "USD"))
    bd = next(row for row in usa["corridors"]
              if (row["isoCountryCode"], row["currency"]) == ("BD", "BDT"))
    # The displayed effective rate may include the incentive. Use the underlying FX rate.
    rate = float(number(bd["fxRate"], positive=True))
    extra_fee, flat = corridor_fee(bd.get("feeSchedule"))
    fees = request_json(base + "/api/website/v1/provider-fees", TAPTAP_HEADERS)["US"]["BD"]
    options = {
        "bank-bangladesh": ("bank", "Bank transfer"),
        "bank-pickup-bangladesh": ("cash", "Cash pickup"),
        "bkash-bangladesh": ("bkash", "bKash"),
        "nagad-bangladesh": ("nagad", "Nagad"),
        "rocket-bangladesh": ("rocket", "Rocket"),
    }
    quotes = {}
    for row in fees:
        if row["literal"] not in options or row.get("currency", "BDT") != "BDT":
            continue
        method, label = options[row["literal"]]
        fee = float(number(row["fee"]) + extra_fee)
        if method not in quotes or (fee, label) < (quotes[method]["fee"], quotes[method]["option"]):
            quotes[method] = {"rate": rate, "fee": fee, "option": label, "flatFee": flat}
    if set(quotes) != {method for method, _ in options.values()}:
        raise ValueError("Missing Taptap Send delivery quote")
    return quotes


def update():
    snapshot = json.loads(DATA.read_text()) if DATA.exists() else {"days": {}, "checks": {}}
    for name, collect in (("remitly", remitly), ("taptap", taptap)):
        try:
            quotes = collect()
        except (OSError, ValueError, KeyError, TypeError, StopIteration, InvalidOperation,
                CalledProcessError) as error:
            print(f"{name}: {error}", flush=True)
            snapshot["checks"][name] = False
            continue
        now = datetime.now(timezone.utc)
        date = now.astimezone(EASTERN).date().isoformat()
        snapshot["days"].setdefault(date, {})[name] = {
            "recordedAt": now.isoformat(timespec="seconds"),
            "methods": quotes,
        }
        snapshot["checks"][name] = True
        print(f"{name}: recorded {date}", flush=True)
    with NamedTemporaryFile(mode="w", dir=DIST, delete=False) as file:
        json.dump(snapshot, file, indent=2, sort_keys=True)
        file.write("\n")
    os.chmod(file.name, 0o644)
    os.replace(file.name, DATA)
    return all(snapshot["checks"].values())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    raise SystemExit(0 if update() else 1)
