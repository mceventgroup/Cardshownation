"""Prepare an offline import of the published WebP inventory for the Hostinger copy."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import struct

MIGRATIONS = Path(__file__).resolve().parents[1] / 'packages/db/prisma/mariadb/migrations'
ORIGIN = 'https://k6bqwbejabhibikk.public.blob.vercel-storage.com/flyers/'


def prepare(manifest, target, from_version, output):
    if not re.fullmatch(r'(u[0-9]+_csn_(staging|production)|csn_rehearsal)', target):
        raise ValueError('Check the destination')
    prefix = [f'USE `{target}`;', 'SET NAMES utf8mb4;', "SET SESSION sql_mode='STRICT_ALL_TABLES';"]
    files = sorted(MIGRATIONS.glob('*/migration.sql'))
    if len(files) != 5 or from_version not in (3, 4, 5):
        raise ValueError('Check the migration history')
    setup = list(prefix)
    for file in files[from_version:]:
        body = file.read_text(encoding='utf-8')
        checksum = hashlib.sha256(body.encode()).hexdigest()
        setup.extend([body, 'INSERT INTO _prisma_migrations(id,checksum,finished_at,migration_name,applied_steps_count)'
                      f" VALUES(UUID(),'{checksum}',CURRENT_TIMESTAMP(3),'{file.parent.name}',1);"])
    setup.append('START TRANSACTION;')
    switch = prefix + ['START TRANSACTION;']
    inventory = json.loads(manifest.read_text(encoding='utf-8'))
    if inventory.get('failures') or not inventory['assets']:
        raise ValueError('Incomplete asset inventory')
    seen = {}
    for item in inventory['assets']:
        url = item['url']
        path = Path(item['path']).resolve()
        if (not url.startswith(ORIGIN) or not re.fullmatch(r'[a-z0-9-]+\.webp', url[len(ORIGIN):])
                or path.parent != manifest.resolve().parent or path.suffix != '.webp'
                or item['contentType'] != 'image/webp'):
            raise ValueError('Unexpected source')
        content = path.read_bytes()
        if (not 16 <= len(content) <= 10*1024*1024 or content[:4] != b'RIFF' or content[8:12] != b'WEBP'
                or struct.unpack('<I', content[4:8])[0] != len(content)-8):
            raise ValueError('Invalid WebP')
        digest = hashlib.sha256(content).hexdigest()
        seen[url] = digest
        setup.append(f"INSERT INTO FlyerAsset (`hash`,content) VALUES ('{digest}',X'{content.hex()}')"
                     " ON DUPLICATE KEY UPDATE `hash`=VALUES(`hash`);")
        switch.append(f"UPDATE `Show` SET flyerImageUrl='/uploads/flyers/{digest}.webp' "
                      f"WHERE BINARY flyerImageUrl=X'{url.encode().hex()}' AND EXISTS "
                      f"(SELECT 1 FROM FlyerAsset WHERE `hash`='{digest}' AND BINARY SHA2(content,256)=`hash`);")
    if len(seen) != len(inventory['assets']):
        raise ValueError('Duplicate URLs')
    for name, lines in [('assets',setup),('links',switch)]:
        with gzip.open(output / f'{name}.sql.gz','wb') as handle:
            handle.write(('\n'.join(lines+['COMMIT;'])+'\n').encode())
    (output/'flyer-hashes.json').write_text(json.dumps(seen,indent=2),encoding='utf-8')
    print(f'{len(seen)} sources, {len(set(seen.values()))} unique files')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('manifest', type=Path)
    parser.add_argument('target')
    parser.add_argument('from_version', type=int)
    parser.add_argument('output', type=Path)
    prepare(**vars(parser.parse_args()))
