"""Check a PackReplay v1 or v2 export in DC kWh using the Python standard library."""

import argparse
import json
import math
import sys
from pathlib import Path


EPS = 64 * sys.float_info.epsilon


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def compare(actual, expected, path="result"):
    """Check documented fields recursively. Ignore additional presentation metadata."""
    if isinstance(expected, dict):
        require(isinstance(actual, dict), f"{path}: expected an object")
        for key, value in expected.items():
            require(key in actual, f"{path}.{key}: missing")
            compare(actual[key], value, f"{path}.{key}")
    elif isinstance(expected, list):
        require(isinstance(actual, list) and len(actual) == len(expected),
                f"{path}: expected {len(expected)} entries")
        for i, value in enumerate(expected):
            compare(actual[i], value, f"{path}[{i}]")
    elif type(expected) is float:
        require(number(actual) and math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-9),
                f"{path}: expected {expected:.12g}")
    else:
        require(type(actual) is type(expected) and actual == expected, f"{path}: expected {expected}")


def validate(data):
    for key in ("series", "parallel"):
        require(type(data[key]) is int and 1 <= data[key] < 2**53, f"input.{key}: invalid count")
    lo, hi = data["minSoc"], data["maxSoc"]
    require(number(lo) and number(hi) and 0 <= lo <= hi <= 1, "invalid SOC window")
    require(number(data["efficiency"]) and 0 < data["efficiency"] <= 1, "invalid efficiency")
    require(number(data["capacityKWh"]) and data["capacityKWh"] > 0, "invalid capacityKWh")
    groups = data["groups"]
    require(isinstance(groups, list) and len(groups) == data["series"], "invalid group count")
    for i, group in enumerate(groups):
        q, z = group["capacityAh"], group["initialSoc"]
        require(number(q) and q > 0, f"input.groups[{i}].capacityAh: invalid")
        require(number(z) and lo - 1e-12 <= z <= hi + 1e-12, f"input.groups[{i}].initialSoc: invalid")
    hours = data["hours"]
    require(isinstance(hours, list) and len(hours) == 24, "expected 24 hourly commands")
    for h, row in enumerate(hours):
        charge, discharge = row["charge"], row["discharge"]
        require(type(row["hour"]) is int and row["hour"] == h, f"input.hours[{h}].hour: invalid")
        require(number(charge) and number(discharge) and min(charge, discharge) == 0,
                f"input.hours[{h}]: expected nonnegative, mutually exclusive powers")


def solve(data, groups):
    """Use one DC energy coordinate for all groups. Each AC command lasts up to one hour."""
    lo, hi = float(data["minSoc"]), float(data["maxSoc"])
    capacity = float(data["capacityKWh"])
    eta = math.sqrt(data["efficiency"])
    volts = 3.6 * data["series"]
    k = volts / 1000  # pack kWh per common Ah
    lower = [(lo - soc) * q * k for q, soc in groups]
    upper = [(hi - soc) * q * k for q, soc in groups]
    bottom, top = max(lower), min(upper)
    low_ids = [i for i, v in enumerate(lower) if math.isclose(v, bottom, rel_tol=EPS)]
    high_ids = [i for i, v in enumerate(upper) if math.isclose(v, top, rel_tol=EPS)]
    scheduled = capacity * (hi - lo)
    percent = 100 * min(hi, lo + top / capacity)
    ticks = math.floor(percent + EPS * percent)
    ceiling = max(lo, min(hi, ticks / 100))
    required = (ceiling - lo) * capacity
    if required > top and not math.isclose(required, top, rel_tol=EPS):
        ceiling = max(lo, (ticks - 1) / 100)
    window = dict(
        voltageV=volts, nominalAh=capacity / k, lowerAh=bottom / k, upperAh=top / k,
        lowerGroups=low_ids, upperGroups=high_ids, lowerSoc=lo + bottom / capacity,
        upperSoc=lo + top / capacity, usableKWh=top - bottom, nominalUsableKWh=scheduled,
        deratingKWh=0.0 if math.isclose(scheduled, top, rel_tol=EPS) else max(0.0, scheduled - top),
        recommendedMaxSoc=ceiling,
    )
    rows, limits = [], []
    planned = stored = 0.0
    tol = k * min(1e-10, 1e-12 * min(q for q, _ in groups))
    for h, row in enumerate(data["hours"]):
        charge, discharge = float(row["charge"]), float(row["discharge"])
        order = charge * eta - discharge / eta
        room = top - stored if order > 0 else stored - bottom
        # Mirror the public boundary convention, with roundoff measured in kWh.
        margin = EPS * max(abs(stored), abs(order), room) + min(tol, abs(order) * 1e-8)
        fraction, event = 1.0, None
        if abs(order) - room > margin:
            fraction = room / abs(order)
            ids = high_ids if order > 0 else low_ids
            event = dict(hour=h, minute=60 * (h + fraction), groups=ids, group=ids[0],
                         direction="charge" if order > 0 else "discharge", soc=hi if order > 0 else lo)
            limits.append(event)
        planned += order
        stored = min(top, max(bottom, stored + order))
        charged, discharged = charge * fraction, discharge * fraction
        socs = [z + stored / (k * q) for q, z in groups]
        rows.append(dict(
            hour=h, charge=charge, discharge=discharge, actualCharge=charged,
            actualDischarge=discharged, missedCharge=charge - charged,
            missedDischarge=discharge - discharged, plannedAh=planned / k, actualAh=stored / k,
            plannedSoc=lo + planned / capacity, actualSoc=lo + stored / capacity,
            minGroupSoc=min(socs), maxGroupSoc=max(socs),
            lossKWh=(charged - discharged) - fraction * order, limit=event,
        ))
    keys = ("charge", "discharge", "actualCharge", "actualDischarge", "missedCharge",
            "missedDischarge", "lossKWh")
    totals = {key: math.fsum(row[key] for row in rows) for key in keys}
    if abs(planned) <= EPS * max(totals["charge"] * eta, totals["discharge"] / eta):
        planned = 0.0
    if abs(stored) <= EPS * max(totals["actualCharge"] * eta, totals["actualDischarge"] / eta):
        stored = 0.0
    totals.update(plannedDeltaKWh=planned, actualDeltaKWh=stored, endDeviationKWh=stored - planned)
    return dict(window=window, firstLimit=limits[0] if limits else None, limits=limits,
                hours=rows, totals=totals)


def check(export):
    plan = export.get("plan", {})
    require(isinstance(plan, dict) and isinstance(plan.get("study", {}), dict), "invalid plan")
    study = plan.get("study", {})
    require(export["kind"] == "PackReplay" and type(export["version"]) is int
            and export["version"] == (2 if "importCaps" in study else 1)
            and "importCaps" not in export and "importCaps" not in plan
            and "importCaps" not in export["input"], "expected PackReplay v1 or capped v2 JSON")
    if export["version"] == 2:
        caps = study["importCaps"]
        require(isinstance(caps, list) and len(caps) == 24
                and all(number(x) and 0 <= x <= 1e9 for x in caps), "invalid site import limits")
    data = export["input"]
    validate(data)
    n, lo, hi = data["series"], data["minSoc"], data["maxSoc"]
    groups = [(g["capacityAh"], min(hi, max(lo, g["initialSoc"]))) for g in data["groups"]]
    calculated = solve(data, groups)
    total_ah = math.fsum(q for q, _ in groups)
    baseline = groups[0][1]
    mean_soc = baseline + math.fsum(q * (z - baseline) for q, z in groups) / total_ah
    for name, q, soc in (("nominal", calculated["window"]["nominalAh"], lo),
                         ("mean", total_ah / n, mean_soc)):
        control = solve(data, [(q, soc)] * n)
        calculated[name] = {key: control[key] for key in ("window", "totals", "firstLimit")}
    compare(export["result"], calculated)
    return calculated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="JSON export, or - for standard input")
    args = parser.parse_args()
    try:
        raw = sys.stdin.buffer.read() if args.file == "-" else Path(args.file).read_bytes()
        export = json.loads(raw.decode("utf-8-sig"))
        require(isinstance(export, dict), "expected a JSON object")
        result = check(export)
    except (ArithmeticError, LookupError, OSError, TypeError, ValueError) as exc:
        print(f"FAIL {exc}", file=sys.stderr)
        return 1
    window, first, totals = result["window"], result["firstLimit"], result["totals"]
    print(f"PASS PackReplay v{export['version']} | 24 hourly records | physical, nominal and mean packs")
    print(f"DC window {window['usableKWh']:.6f} kWh | max SOC {window['recommendedMaxSoc']:.2%}")
    if first:
        hours, seconds = divmod(round(first["minute"] * 60), 3600)
        minutes, seconds = divmod(seconds, 60)
        print(f"First limit {hours:02d}:{minutes:02d}:{seconds:02d} "
              f"{first['direction']} G{first['group'] + 1:02d}")
    else:
        print("First limit none")
    print(f"AC missed charge {totals['missedCharge']:.6f} kWh | "
          f"missed discharge {totals['missedDischarge']:.6f} kWh")
    return 0


if __name__ == "__main__":
    sys.exit(main())
