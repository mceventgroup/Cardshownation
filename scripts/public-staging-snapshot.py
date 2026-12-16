"""Build a field-allowlisted staging import from Neon SQL Editor JSON results."""
from pathlib import Path
from datetime import datetime
import argparse
import gzip
import hashlib
import json

FIELDS = {
    'State': 'id name slug seoBlurb',
    'Venue': 'id name address1 city state postalCode latitude longitude',
    'Show': ('id title slug status timezone startDate endDate startTimeLabel endTimeLabel city '
             'state isFree admissionPrice tableCount categories flyerImageUrl featuredRank venueId expiresAt'),
}
DATE_FIELDS = {'startDate', 'endDate', 'expiresAt'}


def sql_value(field, value):
    if value is None:
        return 'NULL'
    if field in DATE_FIELDS:
        value = datetime.fromisoformat(value).isoformat(' ', timespec='milliseconds')
    if field == 'categories':
        if not isinstance(value, list) or not all(isinstance(x, str) for x in value):
            raise ValueError('Invalid categories')
        value = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    if isinstance(value, bool):
        return str(int(value))
    if isinstance(value, (int, float)):
        return json.dumps(value, allow_nan=False)
    if not isinstance(value, str):
        raise ValueError('Unexpected field type')
    # Database text never becomes executable SQL, regardless of escaping modes.
    return "X'" + value.encode('utf-8').hex() + "'"


def prepare(groups, target):
    import re
    if not re.fullmatch(r'(?:u[0-9]+_csn_staging|csn_schema_check)', target):
        raise ValueError('Only the isolated staging or local verification database is permitted')
    data = {k: [] for k in FIELDS}
    for g in groups:
        name = g['kind']
        fields = FIELDS[name].split()
        rows = json.loads(g['payload'])
        if len(rows) != int(g['entries']):
            raise ValueError('Incomplete result')
        for row in rows:
            if set(row) != set(fields):
                raise ValueError(f'Unexpected fields for {name}')
            if name == 'Show' and row['status'] != 'APPROVED':
                raise ValueError('Only approved shows can be staged')
        data[name].extend(rows)
    for name, rows in data.items():
        if not rows or len({r['id'] for r in rows}) != len(rows):
            raise ValueError(f'Empty or duplicate {name} records')
    if {s['venueId'] for s in data['Show'] if s['venueId']} != {v['id'] for v in data['Venue']}:
        raise ValueError('Venue references do not match')
    base = Path(__file__).resolve().parents[1] / 'packages/db/prisma/mariadb/migrations'
    migration = base / '20261214022000_layout_microseconds/migration.sql'
    checksum = hashlib.sha256(migration.read_bytes().replace(b'\r\n', b'\n')).hexdigest()
    # Only apply the third migration to the empty two-migration test target.
    output = [f'USE `{target}`;', 'SET NAMES utf8mb4;', 'SET SESSION sql_mode=\'STRICT_ALL_TABLES\';',
              migration.read_text(encoding='utf-8'), 'START TRANSACTION;',
              'INSERT INTO _prisma_migrations (id,checksum,finished_at,migration_name,applied_steps_count)'
              f" VALUES (UUID(),'{checksum}',CURRENT_TIMESTAMP(3),'{migration.parent.name}',1);"]
    for name, rows in data.items():
        fields = FIELDS[name].split()
        columns = ','.join(f'`{f}`' for f in fields)
        if name != 'State':
            columns += ',`updatedAt`'
        for i in range(0,len(rows),50):
            values = []
            for row in rows[i:i+50]:
                parts = [sql_value(f,row[f]) for f in fields]
                if name != 'State':
                    parts.append('UTC_TIMESTAMP(3)')
                values.append('(' + ','.join(parts) + ')')
            output.append(f'INSERT INTO `{name}` ({columns}) VALUES '+',\n'.join(values)+';')
        print(name, len(rows))
    output.append('COMMIT;')
    return '\n'.join(output)+'\n'


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('target')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    sql = prepare(json.loads(args.source.read_text(encoding='utf-8-sig')), args.target)
    with gzip.open(args.output, 'wb') if args.output.suffix == '.gz' else args.output.open('wb') as out:
        out.write(sql.encode('utf-8'))
