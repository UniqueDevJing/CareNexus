#!/usr/bin/env python3
"""Confidence calibration readout for product ablation rows (optional P2 item).

The backend's `confidence` is an evidence-strength score, NOT a posterior
probability trained with ECE/Brier. This script does not claim probabilistic
calibration; it reports an empirical bin-by-bin accuracy curve + ECE-style gap
so the claim "calibrated confidence" is backed by measured numbers rather than
a label alone.

Usage:
    python scripts/eval/confidence_calibration.py ../eval-p1-final/rows_dev_product.jsonl \
        --out scripts/eval/results/calibration_dev_mock.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

BINS = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.0)]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("rows", type=Path, help="rows_<split>_<model|product>.jsonl")
    ap.add_argument("--out", type=Path, default=None, help="write JSON report here")
    ap.add_argument("--cats", default="ROUTING,RED_FLAG",
                    help="categories where `passed` measures route/emergency correctness")
    args = ap.parse_args()

    cats = {c.strip() for c in args.cats.split(",") if c.strip()}
    rows = [json.loads(line) for line in args.rows.read_text(encoding="utf-8").splitlines() if line.strip()]
    rows = [r for r in rows if r.get("cat") in cats]
    bins = {f"[{a:.1f},{b:.1f})": {"n": 0, "correct": 0, "conf_sum": 0.0} for a, b in BINS}
    scored = 0
    for r in rows:
        conf = (r.get("pred") or {}).get("confidence")
        if conf is None:
            continue
        try:
            c = float(conf)
        except (TypeError, ValueError):
            continue
        if not (0.0 <= c <= 1.0):
            continue
        scored += 1
        for a, b in BINS:
            if a <= c < b or (b == 1.0 and c == 1.0):
                key = f"[{a:.1f},{b:.1f})"
                bins[key]["n"] += 1
                bins[key]["correct"] += 1 if r.get("passed") else 0
                bins[key]["conf_sum"] += c
                break

    curve = []
    for key, v in bins.items():
        n = v["n"]
        curve.append({
            "bin": key,
            "count": n,
            "accuracy": round(v["correct"] / n, 4) if n else None,
            "meanConfidence": round(v["conf_sum"] / n, 4) if n else None,
        })
    ece = sum(
        (v["n"] / scored) * abs(v["correct"] / v["n"] - v["conf_sum"] / v["n"])
        for v in bins.values()
        if v["n"] > 0
    ) if scored else None

    report = {
        "source": str(args.rows),
        "categories": sorted(cats),
        "scoredRows": scored,
        "totalRows": len(rows),
        "eceBinned": round(ece, 4) if ece is not None else None,
        "bins": curve,
        "interpretation": (
            "confidence 为证据强度分，非概率后验；此表为经验分桶命中率（非 ECE/Brier 训练校准）。"
            "真实 LLM 模式下需重跑本脚本方可作为模型可信度依据。"
        ),
    }
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"scored={scored}/{len(rows)}  ECE-style gap={report['eceBinned']}")
    print("| confidence bin | n | accuracy | mean confidence |")
    print("| --- | --- | --- | --- |")
    for b in curve:
        print(f"| {b['bin']} | {b['count']} | {b['accuracy']} | {b['meanConfidence']} |")
    if args.out:
        print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
