"""Collect a complete, retry-free measurement matrix into the evidence folder."""
import argparse
import json
from pathlib import Path
from shutil import copyfile

parser = argparse.ArgumentParser()
parser.add_argument("results", type=Path)
parser.add_argument("round", choices=["baseline", "round-1", "round-2", "round-3"])
args = parser.parse_args()
out = Path(__file__).resolve().parents[1] / "out"
roles = {"visitor", "pending", "player", "coach", "admin"}
projects = {"phone", "desktop", "iphone-se"}
matrix = {}
for path in args.results.glob("*/measurements/score.json"):
    report = json.loads(path.read_text(encoding="utf-8"))
    key = (report["project"], report["journey"])
    if key in matrix or len(report["steps"]) != 3 or not all(s["pass"] for s in report["steps"]):
        raise ValueError(f"Incomplete journey or repeated attempt at {key}. Repeat the matrix.")
    matrix[key] = (report, path.parent)
if set(matrix) != {(p, r) for p in projects for r in roles}:
    raise ValueError("Missing project or journey")

totals = {}
dest = out / args.round
dest.mkdir(parents=True, exist_ok=True)
records = []
for (project, role), (report, directory) in sorted(matrix.items()):
    records.append(report)
    if project == "iphone-se":
        continue
    for name, value in report["metrics"].items():
        totals[name] = totals.get(name, 0) + value
    for screen in report["screens"]:
        image = screen["name"] + ".jpg"
        copyfile(directory / image, dest / (project + "-" + image))
result = {"total": sum(totals.values()), "metrics": totals, "journeys": records}
(dest / "score.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
print(args.round, result["total"], totals)
