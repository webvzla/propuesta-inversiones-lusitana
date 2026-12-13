// Arranca un Postgres temporal para las pruebas (necesita los binarios de postgresql-16).
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = process.env.PG_BIN || '/usr/lib/postgresql/16/bin';
const asRoot = process.getuid?.() === 0;
const run = (cmd, args, opts = {}) => {
  const [c, a] = asRoot ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args];
  return spawnSync(c, a, { encoding: 'utf8', ...opts });
};
const freePort = () => new Promise((res) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
});

export const MIGRATION = join(here, '../../supabase/migrations/20261213000000_club_lusitana.sql');

export async function startPg() {
  const dir = mkdtempSync(join(process.env.PGTEST_BASE || tmpdir(), 'lus-pg-'));
  chmodSync(dir, 0o777);
  const data = join(dir, 'data');
  let r = run(`${BIN}/initdb`, ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-sync']);
  if (r.status !== 0) throw new Error('initdb: ' + r.stderr);
  const port = await freePort();
  r = run(`${BIN}/pg_ctl`, ['-D', data, '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off`, '-l', join(dir, 'log'), '-w', 'start']);
  if (r.status !== 0) throw new Error('pg_ctl: ' + r.stderr + r.stdout);
  const psql = (db, sql) => {
    const x = spawnSync(`${BIN}/psql`, ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-f', '-'], { input: sql, encoding: 'utf8' });
    if (x.status !== 0) throw new Error(x.stderr);
  };
  psql('postgres', 'create database club;');
  psql('club', readFileSync(join(here, 'stubs.sql'), 'utf8'));
  psql('club', readFileSync(MIGRATION, 'utf8'));
  return {
    port, dir, url: `postgres://postgres@127.0.0.1:${port}/club`, psql,
    async stop() { run(`${BIN}/pg_ctl`, ['-D', data, '-m', 'immediate', 'stop']); rmSync(dir, { recursive: true, force: true }); },
  };
}
