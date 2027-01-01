#!/usr/bin/env python3
"""Deterministic stratified dev/test split of the 240-case triage benchmark.

Why: the original 240-case set was used for both rule/synonym tuning and final
reporting (no holdout), so its metrics measure fit, not generalization. This
script freezes a stratified dev/test split so that:

  - dev  (120 cases): the only split allowed for prompt / synonym / rule tuning
  - test (120 cases): frozen on 2026-12-31, runnable exactly once
                      (see run_real_llm_ablation.py --allow-test)

Split rule: inside each category, sort cases by id and alternate
index % 2 == 0 -> dev, else -> test. Deterministic, no RNG, category-balanced.

The frozen manifest records sha256 of both files. Re-running this script
without --force refuses to overwrite an existing frozen test split.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
EVAL_DIR = REPO_ROOT / "hospital-v2/src/main/resources/eval"
SOURCE = EVAL_DIR / "extended_triage_benchmark_240.json"
DEV_OUT = EVAL_DIR / "extended_triage_benchmark_240_dev.json"
TEST_OUT = EVAL_DIR / "extended_triage_benchmark_240_test.json"
MANIFEST = Path(__file__).resolve().parent / "split_manifest.json"


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump(path: Path, cases: list[dict]) -> None:
    path.write_text(json.dumps(cases, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="overwrite an existing frozen split")
    args = ap.parse_args()

    if MANIFEST.exists() and not args.force:
        print(
            "REFUSED: split_manifest.json already exists (test split is frozen). "
            "Pass --force only if you intentionally re-freeze and will re-run the test split.",
            file=sys.stderr,
        )
        return 2

    cases = json.loads(SOURCE.read_text(encoding="utf-8-sig"))
    by_cat: dict[str, list[dict]] = collections.defaultdict(list)
    for c in cases:
        by_cat[c["category"]].append(c)

    dev: list[dict] = []
    test: list[dict] = []
    for cat in sorted(by_cat):
        ordered = sorted(by_cat[cat], key=lambda c: c["id"])
        for i, c in enumerate(ordered):
            (dev if i % 2 == 0 else test).append(c)

    # Keep a stable, human-friendly order (by id) in both output files.
    dev.sort(key=lambda c: c["id"])
    test.sort(key=lambda c: c["id"])

    dump(DEV_OUT, dev)
    dump(TEST_OUT, test)

    manifest = {
        "schemaVersion": "1.0",
        "frozenOn": date.today().isoformat(),
        "source": str(SOURCE.relative_to(REPO_ROOT)).replace("\\", "/"),
        "sourceSha256": sha256_file(SOURCE),
        "method": "per-category sort by id, alternating index -> dev/test (deterministic, no RNG)",
        "splits": {
            "dev": {
                "file": str(DEV_OUT.relative_to(REPO_ROOT)).replace("\\", "/"),
                "cases": len(dev),
                "sha256": sha256_file(DEV_OUT),
                "categoryCounts": dict(sorted(collections.Counter(c["category"] for c in dev).items())),
                "policy": "free for prompt / synonym / rule tuning",
            },
            "test": {
                "file": str(TEST_OUT.relative_to(REPO_ROOT)).replace("\\", "/"),
                "cases": len(test),
                "sha256": sha256_file(TEST_OUT),
                "categoryCounts": dict(sorted(collections.Counter(c["category"] for c in test).items())),
                "policy": "frozen; runnable once via --allow-test; do not tune on it",
            },
        },
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["splits"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
