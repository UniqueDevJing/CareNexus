#!/usr/bin/env python3
"""Run the offline 120-case ablation test and persist its machine-readable result.

The numbers are produced by TriageAblationExperimentTest itself (target/eval/
ablation_120.json) and copied here with commit provenance, so the checked-in
summary can never drift from what the test actually measured.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND = REPO_ROOT / "hospital-v2"
SOURCE = BACKEND / "target/eval/ablation_120.json"
DEST = Path(__file__).resolve().parent / "results/summary_offline120.json"


def git_sha() -> str:
    out = subprocess.run(
        ["git", "rev-parse", "--short", "HEAD"], cwd=REPO_ROOT, capture_output=True, text=True
    )
    return out.stdout.strip() or "unknown"


def main() -> int:
    if sys.platform == "win32" and (BACKEND / "mvnw.cmd").exists():
        mvn = str(BACKEND / "mvnw.cmd")
    elif (BACKEND / "mvnw").exists():
        mvn = str(BACKEND / "mvnw")
    else:
        mvn = "mvn"
    cmd = [mvn, "-B", "-q", "-Dtest=TriageAblationExperimentTest", "test"]
    print("running:", " ".join(cmd))
    proc = subprocess.run(cmd, cwd=BACKEND)
    if proc.returncode != 0:
        print("ERROR: ablation test failed", file=sys.stderr)
        return proc.returncode
    if not SOURCE.exists():
        print(f"ERROR: test did not produce {SOURCE}", file=sys.stderr)
        return 2
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    data["commit"] = git_sha()
    data["collectedOn"] = date.today().isoformat()
    DEST.parent.mkdir(parents=True, exist_ok=True)
    DEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {DEST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
