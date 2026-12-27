"""Check an existing text batch offline. --out writes a new JSONL/audit pair and a diff.

No catalogue, source file, release bundle, SQLite database or review page is
edited. The separate literal reference index deliberately remains literal.
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

if __package__:
    from .raid_evidence import build_raid_index
else:
    from raid_evidence import build_raid_index


SOURCE = "KMY-1-011"
PEER = "KMY-3-021"
FIELDS = ("color", "cost", "ap", "bp", "gen", "triggerType", "traits", "keywords", "prints")


def derive(source: Path, output: Path | None = None) -> dict:
    source = source.resolve()
    if output is not None:
        output = output.resolve()
        if output.exists() or output.is_relative_to(source):
            raise ValueError("Use a new directory outside the source batch.")
    original = (source/"card-text.jsonl").read_bytes()
    audit_data = (source/"audit.json").read_bytes()
    audit = json.loads(audit_data)
    if audit.get("missing") or audit["sha256"] != sha256(original).hexdigest():
        raise ValueError("Source is incomplete or fails its recorded SHA-256.")

    seen, items, counts, kmy = set(), {}, Counter(), Counter()
    lines = original.splitlines(keepends=True)
    for i, line in enumerate(lines):
        item = json.loads(line)
        key = item["id"]
        if key in seen or item["detail"].get("id") != key or item["work"] != key.split("-")[0]:
            raise ValueError("Duplicate or mismatched ID: "+key)
        seen.add(key)
        if key == SOURCE:
            position = i
        if item["work"] == "KMY":
            items[key] = item
        if item["raid"]:
            status = item["raid"]["status"]
            counts[status] += 1
            if item["work"] == "KMY":
                kmy[status] += 1
    total, local = audit["text"]["total"], audit["text"]["works"]["KMY"]
    for summary, statuses, n in ((total,counts,len(lines)),(local,kmy,len(items))):
        if (summary["total"] != n or summary["raid"] != sum(statuses.values()) or
                any(summary.get("raid_"+s,0) != statuses[s] for s in ("exact","unresolved","partial","conditional"))):
            raise ValueError("Inconsistent catalogue or raid totals.")
    # Reconstruct the relevant work using the frozen batch only, not today's
    # changing catalogue, translation database or downloaded detail cache.
    rows = [[i["id"], i["name"], i["original"], i["type"], *(i["index"][k] for k in FIELDS)]
            for i in items.values()]
    details = {k: i["detail"] for k,i in items.items()}
    index = build_raid_index(rows, details)
    card = items[SOURCE]
    before = {"raid":card["raid"], "review":card["review"]}
    literal = build_raid_index(rows, {k:v for k,v in details.items() if k != PEER})[SOURCE]
    if (card["raid"] != literal or literal.get("reason") != "unmatched_selector" or
            index[SOURCE]["reason"] != "same_work_name_check" or items[PEER]["raid"] != index[PEER]
            or card["review"].count("突袭条件") != 1):
        raise ValueError("Expected unchanged KMY source and reciprocal declaration not found.")
    card["raid"] = index[SOURCE]
    note = card["raid"]["nameResolution"]["review"]
    card["review"] = [note if s == "突袭条件" else s for s in card["review"]]
    after = {"raid":card["raid"], "review":card["review"]}
    lines[position] = (json.dumps(card,ensure_ascii=False,separators=(",",":"),sort_keys=True)+"\n").encode()
    updated = b"".join(lines)
    change = dict(id=SOURCE, changedFields=["raid","review"], unchangedRows=len(lines)-1,
                  sourceSha256=audit["sha256"], sourceAuditSha256=sha256(audit_data).hexdigest(),
                  sha256=sha256(updated).hexdigest(), before=before, after=after)
    for summary in (total,local):
        summary["raid_unresolved"] -= 1
        summary["raid_exact"] += 1
        summary["raid_local_name_check"] = 1
    audit["sha256"] = change["sha256"]
    audit["localNameCheck"] = {"id": SOURCE, "sourceSha256":change["sourceSha256"],
                               "note":note, "diff":"kmy-diff.json"}
    if output is not None:
        output.mkdir(parents=True,exist_ok=False)
        (output/"card-text.jsonl").write_bytes(updated)
        for name, data in (("audit.json",audit), ("kmy-diff.json",change)):
            (output/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        if sha256((output/"card-text.jsonl").read_bytes()).hexdigest() != change["sha256"]:
            raise ValueError("Written JSONL checksum mismatch.")
    return change


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path,help="directory containing card-text.jsonl and audit.json")
    parser.add_argument("--out",type=Path,help="fresh destination; omit for a read-only check")
    args = parser.parse_args()
    print(json.dumps(derive(args.source,args.out),ensure_ascii=False,indent=2))
