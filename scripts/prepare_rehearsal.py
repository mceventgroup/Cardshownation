"""Build a credential-free SQL import for the separate, empty rehearsal database."""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
ORDER = "User RateLimitBucket Organizer OrganizerApproval Venue Show ShowSubmission ModerationDigestDelivery ImportLog ImportCursor UserStateSubscription UserFavoriteOrganizer AuditLog State floorplanner_cloud_layouts".split()
LAYOUT = ORDER[-1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_groups(paths):
    groups = {name: {} for name in ORDER}
    totals = {}
    for path in paths:
        for group in json.loads(path.read_text(encoding="utf-8-sig")):
            name = group["kind"]
            require(name in groups, "Unexpected table")
            part = {"Show": 1, "ShowSubmission": 2}.get(name, 0)
            require(group["rehearsal"] == f"csn-rehearsal-v1-{part}", "Unexpected export")
            index, total = int(group["grp"]), int(group["expected"])
            require(index not in groups[name] and totals.setdefault(name, total) == total, "Mixed or duplicate group")
            payload = group["payload"]
            require(hashlib.md5(payload.encode()).hexdigest() == group["digest"], "Damaged group")
            rows = json.loads(payload)
            size = 1 if name == LAYOUT else 35
            require(0 <= index * size < total and len(rows) == min(size, total-index*size), "Incomplete group")
            groups[name][index] = rows
    result = {}
    for name, chunks in groups.items():
        rows = [r for i in sorted(chunks) for r in chunks[i]]
        require(len(rows) == totals.get(name) == len({r["id"] for r in rows}), f"Incomplete or duplicate {name}")
        if name == LAYOUT:
            users = {r["id"] for r in result["User"]}
            require(all(r["owner_user_id"] in users and not r["public_key"] and not r["collaborators"]
                        for r in rows), "Review unowned layouts or sharing credentials before rehearsal")
        result[name] = rows
    return result


def schema():
    js = "console.log(JSON.stringify(require('./packages/db/generated/prisma-client').Prisma.dmmf.datamodel.models))"
    models = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
    return {m.get("dbName") or m["name"]:
            {f.get("dbName") or f["name"]: f["type"] for f in m["fields"]
             if f["kind"] != "object" and f["name"] != "passwordHash"} for m in models}


def value(kind, v, layout):
    if v is None:
        return None
    if kind == "Json":
        return json.dumps(v, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if kind == "DateTime":
        date = datetime.fromisoformat(v)
        if date.tzinfo:
            date = date.astimezone(timezone.utc).replace(tzinfo=None)
        require(layout or date.microsecond % 1000 == 0, "Date precision loss")
        return date.isoformat(" ", timespec="microseconds" if layout else "milliseconds")
    if kind == "Boolean":
        require(type(v) is bool, "Expected boolean")
        return int(v)
    if kind in ("Int", "Float"):
        require(type(v) in (int, float), "Expected number")
    else:
        require(isinstance(v, str), "Expected text")
    return v


def literal(v):
    if v is None:
        return "NULL"
    if isinstance(v, str):
        return "X'" + v.encode().hex() + "'"
    return json.dumps(v, allow_nan=False)


def prepare(data, fields, target):
    require(re.fullmatch(r"(?:u[0-9]+_csn_rehearsal|csn_private_check)", target), "Invalid rehearsal target")
    out = [f"USE `{target}`;", "SET NAMES utf8mb4;", "SET SESSION sql_mode='STRICT_ALL_TABLES';",
           """CREATE TABLE _prisma_migrations (
id varchar(36) NOT NULL PRIMARY KEY, checksum varchar(64) NOT NULL,
finished_at datetime(3) DEFAULT NULL, migration_name varchar(255) NOT NULL,
logs text DEFAULT NULL, rolled_back_at datetime(3) DEFAULT NULL,
started_at datetime(3) NOT NULL DEFAULT current_timestamp(3),
applied_steps_count int unsigned NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"""]
    migrations = ROOT / "packages/db/prisma/mariadb/migrations"
    for path in sorted(migrations.glob("*/migration.sql")):
        sql = path.read_text(encoding="utf-8")
        checksum = hashlib.sha256(sql.encode()).hexdigest()
        out.extend([sql, "INSERT INTO _prisma_migrations (id,checksum,finished_at,migration_name,applied_steps_count)"
                    f" VALUES (UUID(),'{checksum}',CURRENT_TIMESTAMP(3),'{path.parent.name}',1);"])
    out.append("START TRANSACTION;")
    for name in ORDER:
        columns = fields[name]
        header = ",".join(f"`{k}`" for k in columns)
        chunk = 1 if name == LAYOUT else 40
        for i in range(0, len(data[name]), chunk):
            items = []
            for row in data[name][i:i+chunk]:
                require(row.keys() == columns.keys(), f"Unexpected or missing fields in {name}")
                items.append("(" + ",".join(literal(value(t, row[k], name == LAYOUT))
                                            for k,t in columns.items()) + ")")
            out.append(f"INSERT INTO `{name}` ({header}) VALUES " + ",\n".join(items) + ";")
    out.append("COMMIT;")
    return "\n".join(out)+"\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target")
    parser.add_argument("destination", type=Path)
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    require(not args.destination.resolve().is_relative_to(ROOT), "Keep imports outside the repository")
    records = read_groups(args.files)
    package = prepare(records, schema(), args.target)
    with gzip.open(args.destination, "xb") as output:
        output.write(package.encode())
    print({k: len(v) for k,v in records.items()})
