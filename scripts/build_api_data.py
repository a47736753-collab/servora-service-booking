#!/usr/bin/env python3
"""Task 3: preserve the supplied CSV; generate a separate JSON API working copy."""
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ORIGINAL = ROOT / "data/task3-original"
OUTPUT = ROOT / "data/task3-working"
FIELDS = ["service_id", "name", "duration_min", "price", "available_slot"]

def number(value):
    # Do not replace absent or malformed values; preserve them for validation.
    if value is None or not re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        return value
    return float(value) if "." in value else int(value)

def main():
    with (ORIGINAL / "practice-data.csv").open(newline="", encoding="utf-8") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != FIELDS:
            raise ValueError("Unexpected CSV columns")
        records = []
        for row in reader:
            records.append({k: number(row[k]) if k in ("duration_min", "price") else row[k] for k in FIELDS})
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "services.json").write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    # The following rows are explicitly synthetic invalid examples, not supplied rows.
    invalid = records[:3] + [
        {"service_id":"SERVICE-9001","name":"Sample A","duration_min":-15,"price":120,"available_slot":"11:00"},
        {"service_id":"SERVICE-9002","name":"Sample B","duration_min":40,"price":"abc","available_slot":"09:00"},
        {"service_id":"SERVICE-9003","name":"Sample C","duration_min":0,"price":90,"available_slot":"15:30"},
        {"service_id":"SERVICE-9004","name":"","duration_min":30,"price":75,"available_slot":"11:00"},
        {"service_id":"SERVICE-9005","name":"Sample A","duration_min":25,"price":60,"available_slot":"25:99"},
    ]
    (OUTPUT / "invalid.json").write_text(json.dumps(invalid, indent=2) + "\n", encoding="utf-8")
    print(f"Generated separate JSON working copy: {len(records)} records")
    match = records == json.loads((ORIGINAL / "mock-input.json").read_text(encoding="utf-8"))
    print("Matches supplied JSON:", match)
    if not match:
        raise ValueError("CSV and supplied JSON disagree; inspect before proceeding")

if __name__ == "__main__":
    main()
