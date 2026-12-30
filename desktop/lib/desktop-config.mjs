import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';

export function readJsonObject(path, { label = path } = {}) {
  if (!existsSync(path)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} 的顶层必须是 JSON 对象`);
  }
  return parsed;
}

export function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, path);
}

export function ensureBridgeConfig({ configPath, examplePath }) {
  const existing = readJsonObject(configPath, { label: 'codex.config.json' });
  if (existing) return { config: existing, created: false };
  const example = readJsonObject(examplePath, { label: 'codex.config.json.example' }) || {};
  const config = {
    $schemaVersion: 1,
    ...example,
    AUTH_TOKEN: randomBytes(32).toString('hex'),
    HOST: example.HOST || '127.0.0.1',
    PORT: Number.isInteger(example.PORT) ? example.PORT : 3001,
    WORKDIRS: Array.isArray(example.WORKDIRS) ? example.WORKDIRS : [],
    CODEX_ALLOWED_ORIGINS: Array.isArray(example.CODEX_ALLOWED_ORIGINS) ? example.CODEX_ALLOWED_ORIGINS : [],
    CODEX_TRUSTED_PROXY_IPS: Array.isArray(example.CODEX_TRUSTED_PROXY_IPS) ? example.CODEX_TRUSTED_PROXY_IPS : [],
    CODEX_ALLOW_INSECURE_REMOTE: false,
  };
  writeJsonAtomic(configPath, config);
  return { config, created: true };
}

export function normalizeWorkdirs(values) {
  if (!Array.isArray(values)) throw new Error('工作区必须是路径数组');
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const raw = String(value || '').trim();
    if (!raw) continue;
    if (!isAbsolute(raw)) throw new Error(`工作区必须是绝对路径：${raw}`);
    const normalized = resolve(raw);
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

export function updateWorkdirs(configPath, values) {
  const config = readJsonObject(configPath, { label: 'codex.config.json' });
  if (!config) throw new Error('尚未生成 codex.config.json');
  const workdirs = normalizeWorkdirs(values);
  for (const dir of workdirs) {
    let info;
    try { info = statSync(dir); } catch { throw new Error(`工作区不存在：${dir}`); }
    if (!info.isDirectory()) throw new Error(`工作区不是目录：${dir}`);
  }
  config.WORKDIRS = workdirs;
  writeJsonAtomic(configPath, config);
  return { config, workdirs };
}

export function extractOrigins(value) {
  if (Array.isArray(value)) return value.map(item => String(item || '').trim()).filter(Boolean);
  const raw = String(value || '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(item => String(item || '').trim()).filter(Boolean);
    } catch { /* fall through */ }
  }
  return raw.split(',').map(item => item.trim()).filter(Boolean);
}

export function resolveLocalUrl(config = {}) {
  let host = String(config.HOST || '127.0.0.1').trim();
  if (host === '0.0.0.0' || host === '::' || host === '') host = '127.0.0.1';
  if (host === '::1') host = '[::1]';
  const port = Number.isInteger(Number(config.PORT)) && Number(config.PORT) > 0 ? Number(config.PORT) : 3001;
  return `http://${host}:${port}`;
}

export function resolvePublicOrigin(bridgeConfig = {}, desktopConfig = {}) {
  const explicit = String(desktopConfig.publicOrigin || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const origins = extractOrigins(bridgeConfig.CODEX_ALLOWED_ORIGINS);
  return origins[0] ? origins[0].replace(/\/+$/, '') : '';
}

export function resolvePathFrom(baseDir, value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return isAbsolute(raw) ? raw : resolve(baseDir, raw);
}

export function normalizeTunnelConfig(raw = {}, { baseDir, dataDir, platform = process.platform } = {}) {
  const tunnel = raw && typeof raw === 'object' ? raw : {};
  if (tunnel.enabled === false) return null;
  const vpsHost = String(tunnel.vpsHost || '').trim();
  if (!vpsHost) return null;
  const vpsUser = String(tunnel.vpsUser || process.env.USERNAME || process.env.USER || '').trim();
  const sshPort = Number.isInteger(Number(tunnel.sshPort)) && Number(tunnel.sshPort) > 0 ? Number(tunnel.sshPort) : 22;
  const remotePort = Number.isInteger(Number(tunnel.remotePort)) && Number(tunnel.remotePort) > 0 ? Number(tunnel.remotePort) : 3101;
  const localPort = Number.isInteger(Number(tunnel.localPort)) && Number(tunnel.localPort) > 0 ? Number(tunnel.localPort) : 3001;
  const identityFile = resolvePathFrom(baseDir, tunnel.identityFile);
  const knownHostsFile = resolvePathFrom(baseDir, tunnel.knownHostsFile)
    || join(dataDir || baseDir, 'ssh', 'known_hosts');
  const ssh = platform === 'win32'
    ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
    : 'ssh';
  return { vpsHost, vpsUser, sshPort, remotePort, localPort, identityFile, knownHostsFile, ssh };
}

export function buildTunnelArgs(tunnel) {
  if (!tunnel || !tunnel.vpsHost) throw new Error('隧道配置缺少 vpsHost');
  const args = [
    '-N', '-T',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'PasswordAuthentication=no',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${tunnel.knownHostsFile}`,
    '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3',
    '-p', String(tunnel.sshPort),
    '-R', `127.0.0.1:${tunnel.remotePort}:127.0.0.1:${tunnel.localPort}`,
  ];
  if (tunnel.identityFile) args.push('-i', tunnel.identityFile);
  const user = tunnel.vpsUser ? `${tunnel.vpsUser}@` : '';
  args.push(`${user}${tunnel.vpsHost}`);
  return args;
}
