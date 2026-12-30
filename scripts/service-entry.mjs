// Windows scheduled-task entry point. It runs in the same Node process as
// server.js, so Task Scheduler can track and stop the service directly while
// console output is appended to data/server.log as UTF-8.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';

const Root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DataDir = join(Root, 'data');
const LogPath = join(DataDir, 'server.log');
mkdirSync(DataDir, { recursive: true });

try {
  if (existsSync(LogPath) && statSync(LogPath).size > 10 * 1024 * 1024) {
    renameSync(LogPath, `${LogPath}.1`);
  }
} catch { /* log rotation must not prevent startup */ }

const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};

function writeLog(level, args) {
  try {
    appendFileSync(LogPath, `[${new Date().toISOString()}] ${level} ${format(...args)}\n`, 'utf8');
  } catch { /* logging must not take down the service */ }
}

console.log = (...args) => { writeLog('INFO', args); originalConsole.log(...args); };
console.info = (...args) => { writeLog('INFO', args); originalConsole.info(...args); };
console.warn = (...args) => { writeLog('WARN', args); originalConsole.warn(...args); };
console.error = (...args) => { writeLog('ERROR', args); originalConsole.error(...args); };

function resolveOnPath(command) {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const result = spawnSync(finder, [command], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) return '';
  return (result.stdout || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
}

function resolveCodex() {
  const configured = process.env.CODEX_BIN || '';
  if (configured && existsSync(configured)) return configured;

  const fromPath = resolveOnPath('codex');
  if (fromPath && existsSync(fromPath)) return fromPath;

  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation",
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    const installLocation = (result.stdout || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
    if (installLocation) {
      const candidate = join(installLocation, 'app', 'resources', 'codex.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  return '';
}

const codexPath = resolveCodex();
if (!codexPath) {
  console.error('codex.exe was not found on PATH or in the installed OpenAI.Codex package.');
  process.exit(1);
}
process.env.CODEX_BIN = codexPath;
console.log(`Codex Mobile Bridge service starting; CODEX_BIN=${codexPath}`);

await import('../server.js');
