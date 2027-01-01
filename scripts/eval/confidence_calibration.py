#!/usr/bin/env python3
"""Confidence calibration readout for product ablation rows (optional P2 item).

The backend's `confidence` is an evidence-strength score, NOT a posterior
probability trained with ECE/Brier. This script does not claim probabilistic
calibration; it reports an empirical bin-by-bin accuracy curve + ECE-style gap
so the claim "calibrated confidence" is backed by measured numbers rather than
a label alone.

Usage:
    python scripts/eval/confidence_calibration.py hospital-v2/target/eval-out/rows_dev_product.jsonl \
        --out scripts/eval/results/calibration_dev_mock.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BINS = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.0)]


def confine_to_repo(raw: Path, label: str) -> Path:
    """Resolve a CLI-supplied path and confine it to the repository checkout (path traversal guard)."""
    root = REPO_ROOT.resolve()
    resolved = raw.expanduser().resolve()
    if not resolved.is_relative_to(root):
        raise SystemExit(f"REFUSED: {label} must stay inside {root}: {resolved}")
    return resolved


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("rows", type=Path, help="rows_<split>_<model|product>.jsonl (inside the repo)")
    ap.add_argument("--out", type=Path, default=None, help="write JSON report here (inside the repo)")
    ap.add_argument("--cats", default="ROUTING,RED_FLAG",
                    help="categories where `passed` measures route/emergency correctness")
    args = ap.parse_args()

    rows_path = confine_to_repo(args.rows, "rows")
    out_path = confine_to_repo(args.out, "--out") if args.out else None
    cats = {c.strip() for c in args.cats.split(",") if c.strip()}
    rows = [json.loads(line) for line in rows_path.read_text(encoding="utf-8").splitlines() if line.strip()]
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
        last = len(BINS) - 1
        for idx, (a, b) in enumerate(BINS):
            # 上界 1.0 闭区间用 idx 判断，避免浮点相等比较（c 已限制在 [0,1] 内）
            if a <= c < b or (idx == last and c >= b):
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
        "source": rows_path.relative_to(REPO_ROOT.resolve()).as_posix(),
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
    if out_path:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"scored={scored}/{len(rows)}  ECE-style gap={report['eceBinned']}")
    print("| confidence bin | n | accuracy | mean confidence |")
    print("| --- | --- | --- | --- |")
    for b in curve:
        print(f"| {b['bin']} | {b['count']} | {b['accuracy']} | {b['meanConfidence']} |")
    if out_path:
        print(f"wrote {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
