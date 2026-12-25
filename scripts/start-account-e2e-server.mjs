import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { configureIsolatedE2E } from './isolated-e2e-env.mjs';

configureIsolatedE2E();
const require = createRequire(resolve('apps/web/package.json'));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run through npm run test:e2e:accounts.');
for (const command of ['generate', 'migrate']) {
  // Re-generating an already loaded native engine fails on Windows.
  if (command === 'generate' && existsSync('packages/db/generated/prisma-client/index.js')) continue;
  const args = command === 'generate' ? ['generate'] : ['migrate', 'deploy'];
  const result = spawnSync(process.execPath, [require.resolve('prisma'), ...args,
    '--schema', 'packages/db/prisma/schema.prisma'], { stdio: 'inherit', env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const child = spawn(process.execPath, [npmCli, 'run', 'dev', '--workspace', '@csn/web', '--',
  '--hostname', '127.0.0.1', '--port', '3101'], {
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: `--require "${resolve('scripts/capture-e2e-mail.cjs').replaceAll('\\', '/')}"` },
});
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    killer.on('exit', () => process.exit(0));
  } else child.kill(signal);
});
child.on('exit', code => process.exit(code ?? 1));
