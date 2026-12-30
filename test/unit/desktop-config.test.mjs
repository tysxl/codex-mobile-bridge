import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  buildTunnelArgs,
  ensureBridgeConfig,
  extractOrigins,
  normalizeWorkdirs,
  readJsonObject,
  resolveLocalUrl,
  resolvePublicOrigin,
  updateWorkdirs,
} from '../../desktop/lib/desktop-config.mjs';

test('desktop: normalizeWorkdirs resolves, deduplicates, and rejects relative paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'ccm-desktop-workdirs-'));
  try {
    const a = join(root, 'a');
    const b = join(root, 'b');
    mkdirSync(a);
    mkdirSync(b);
    assert.deepEqual(normalizeWorkdirs([a, `${a}${process.platform === 'win32' ? '\\' : '/'}`, b, '  ']), [resolve(a), resolve(b)]);
    assert.throws(() => normalizeWorkdirs(['relative/path']), /绝对路径/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('desktop: buildTunnelArgs keeps the bridge loopback-only and pins the host key', () => {
  const args = buildTunnelArgs({
    vpsHost: '203.0.113.10',
    vpsUser: 'root',
    sshPort: 2222,
    remotePort: 3101,
    localPort: 3001,
    identityFile: 'C:\\keys\\id_ed25519',
    knownHostsFile: 'C:\\keys\\known_hosts',
  });
  assert.ok(args.includes('StrictHostKeyChecking=yes'));
  assert.ok(args.includes('PasswordAuthentication=no'));
  assert.ok(args.includes('IdentitiesOnly=yes'));
  assert.ok(args.includes('127.0.0.1:3101:127.0.0.1:3001'));
  assert.equal(args.at(-1), 'root@203.0.113.10');
  assert.ok(args.includes('C:\\keys\\id_ed25519'));
});

test('desktop: list settings accept JSON arrays and comma-separated strings', () => {
  assert.deepEqual(extractOrigins('["https://a.example","https://b.example/"]'), ['https://a.example', 'https://b.example/']);
  assert.deepEqual(extractOrigins('https://a.example, https://b.example'), ['https://a.example', 'https://b.example']);
  assert.equal(resolvePublicOrigin({ CODEX_ALLOWED_ORIGINS: ['https://a.example/'] }, {}), 'https://a.example');
});

test('desktop: resolveLocalUrl maps wildcard listen hosts to loopback', () => {
  assert.equal(resolveLocalUrl({ HOST: '0.0.0.0', PORT: 4100 }), 'http://127.0.0.1:4100');
  assert.equal(resolveLocalUrl({ HOST: '127.0.0.1', PORT: 3001 }), 'http://127.0.0.1:3001');
});

test('desktop: first run creates a tokenized config and later reuses it', () => {
  const root = mkdtempSync(join(tmpdir(), 'ccm-desktop-config-'));
  try {
    const configPath = join(root, 'codex.config.json');
    const examplePath = join(root, 'codex.config.json.example');
    writeFileSync(examplePath, JSON.stringify({ HOST: '127.0.0.1', PORT: 3001, WORKDIRS: [] }));
    const first = ensureBridgeConfig({ configPath, examplePath });
    assert.equal(first.created, true);
    assert.match(first.config.AUTH_TOKEN, /^[0-9a-f]{64}$/);
    const second = ensureBridgeConfig({ configPath, examplePath });
    assert.equal(second.created, false);
    assert.equal(second.config.AUTH_TOKEN, first.config.AUTH_TOKEN);
    assert.equal(readJsonObject(configPath).AUTH_TOKEN, first.config.AUTH_TOKEN);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('desktop: updateWorkdirs validates directories and preserves secrets', () => {
  const root = mkdtempSync(join(tmpdir(), 'ccm-desktop-edit-'));
  try {
    const configPath = join(root, 'codex.config.json');
    const work = join(root, 'project');
    mkdirSync(work);
    writeFileSync(configPath, JSON.stringify({ AUTH_TOKEN: 'keep-me', WORKDIRS: [] }));
    const result = updateWorkdirs(configPath, [work, work]);
    assert.deepEqual(result.workdirs, [resolve(work)]);
    const persisted = JSON.parse(readFileSync(configPath, 'utf8'));
    assert.equal(persisted.AUTH_TOKEN, 'keep-me');
    assert.deepEqual(persisted.WORKDIRS, [resolve(work)]);
    assert.throws(() => updateWorkdirs(configPath, [join(root, 'missing')]), /不存在/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
