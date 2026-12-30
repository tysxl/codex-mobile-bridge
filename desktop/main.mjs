import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import {
  buildTunnelArgs, ensureBridgeConfig, normalizeTunnelConfig,
  readJsonObject, resolveLocalUrl, resolvePublicOrigin, updateWorkdirs,
} from './lib/desktop-config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');
const APP_TITLE = 'Codex Mobile Bridge';
const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms));

let mainWindow = null;
let tray = null;
let isQuitting = false;
let bridgeChild = null;
let tunnelChild = null;
let bridgeStderr = '';
let tunnelStderr = '';
let publicProbeCache = { url: '', at: 0, status: null, error: '' };
let codexProbeCache = { at: 0, version: '' };

function runtimePaths() {
  const packaged = app.isPackaged;
  const userData = app.getPath('userData');
  return {
    packaged,
    projectRoot: PROJECT_ROOT,
    baseDir: packaged ? userData : PROJECT_ROOT,
    userData,
    configPath: packaged ? join(userData, 'codex.config.json') : join(PROJECT_ROOT, 'codex.config.json'),
    exampleConfigPath: join(PROJECT_ROOT, 'codex.config.json.example'),
    dataDir: packaged ? join(userData, 'data') : join(PROJECT_ROOT, 'data'),
    desktopConfigPath: packaged ? join(userData, 'desktop.config.json') : join(PROJECT_ROOT, 'desktop.config.json'),
    desktopExamplePath: join(PROJECT_ROOT, 'desktop.config.example.json'),
    iconPath: join(PROJECT_ROOT, 'public', 'icons', 'icon-192.png'),
  };
}

function loadContext() {
  const paths = runtimePaths();
  mkdirSync(paths.dataDir, { recursive: true });
  const ensured = ensureBridgeConfig({ configPath: paths.configPath, examplePath: paths.exampleConfigPath });
  const desktopConfig = readJsonObject(paths.desktopConfigPath, { label: 'desktop.config.json' })
    || readJsonObject(paths.desktopExamplePath, { label: 'desktop.config.example.json' }) || {};
  const localUrl = resolveLocalUrl(ensured.config);
  const publicOrigin = resolvePublicOrigin(ensured.config, desktopConfig);
  const tunnel = normalizeTunnelConfig(desktopConfig.tunnel, { baseDir: paths.baseDir, dataDir: paths.dataDir });
  return { paths, bridgeConfig: ensured.config, desktopConfig, created: ensured.created, localUrl, publicOrigin, tunnel };
}

function probeUrl(url, { method = 'GET', headers = {}, timeout = 1500 } = {}) {
  return new Promise(resolveProbe => {
    let settled = false;
    const finish = result => { if (settled) return; settled = true; resolveProbe(result); };
    let parsed;
    try { parsed = new URL(url); } catch (error) { finish({ status: null, error: error.message }); return; }
    const client = parsed.protocol === 'https:' ? https : http;
    const request = client.request(parsed, { method, headers, timeout }, response => {
      response.resume();
      finish({ status: response.statusCode ?? null, error: '' });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', error => finish({ status: null, error: error.code || error.message }));
    request.end();
  });
}

async function probeBridge(context) {
  const headers = { 'x-forwarded-proto': 'https' };
  if (context.bridgeConfig.AUTH_TOKEN) headers['x-auth-token'] = String(context.bridgeConfig.AUTH_TOKEN);
  const health = await probeUrl(`${context.localUrl}/health`, { headers, timeout: 1600 });
  const reachable = health.status === 200;
  const state = reachable ? (bridgeChild ? 'running-managed' : 'running-external')
    : (health.status ? 'unhealthy' : (bridgeChild ? 'starting' : 'stopped'));
  return { state, reachable, status: health.status, error: health.error || '' };
}

function tunnelProbeResult(result) {
  const online = Number.isInteger(result.status) && result.status > 0 && result.status < 500;
  return {
    state: online ? 'running-external' : 'stopped',
    online,
    detail: online ? `公网入口可访问（HTTP ${result.status}）`
      : (result.error ? `公网探测失败：${result.error}` : `公网入口不可用（HTTP ${result.status}）`),
  };
}

async function probeTunnel(context, { force = false } = {}) {
  if (!context.tunnel) return { state: 'not-configured', online: false, detail: '尚未配置 SSH 隧道' };
  if (tunnelChild) return { state: 'running-managed', online: true, detail: '由桌面应用启动' };
  if (!context.publicOrigin) return { state: 'not-configured', online: false, detail: '尚未配置公网地址' };
  const now = Date.now();
  if (!force && publicProbeCache.url === context.publicOrigin && now - publicProbeCache.at < 8000) {
    return tunnelProbeResult(publicProbeCache);
  }
  const result = await probeUrl(context.publicOrigin, { method: 'HEAD', timeout: 3500 });
  publicProbeCache = { url: context.publicOrigin, at: now, status: result.status, error: result.error };
  return tunnelProbeResult(publicProbeCache);
}

function detectCodexVersion() {
  const now = Date.now();
  if (now - codexProbeCache.at < 30000) return codexProbeCache.version;
  let resolved = '';
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const found = spawnSync(finder, ['codex'], { encoding: 'utf8', windowsHide: true });
  if (found.status === 0) resolved = String(found.stdout || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
  if (!resolved && process.platform === 'win32') {
    const appx = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"], { encoding: 'utf8', windowsHide: true });
    const location = String(appx.stdout || '').trim();
    const candidate = location ? join(location, 'app', 'resources', 'codex.exe') : '';
    if (candidate && existsSync(candidate)) resolved = candidate;
  }
  if (!resolved) {
    codexProbeCache = { at: now, version: '未检测到（启动 Bridge 时会再次查找）' };
    return codexProbeCache.version;
  }
  const version = spawnSync(resolved, ['--version'], { encoding: 'utf8', windowsHide: true });
  const text = String(version.stdout || version.stderr || '').trim().split(/\r?\n/)[0] || '';
  codexProbeCache = { at: now, version: text || resolved };
  return codexProbeCache.version;
}

async function buildStatus() {
  const context = loadContext();
  const [bridge, tunnel] = await Promise.all([probeBridge(context), probeTunnel(context)]);
  const workdirs = Array.isArray(context.bridgeConfig.WORKDIRS) ? context.bridgeConfig.WORKDIRS : [];
  return {
    appVersion: app.getVersion(),
    projectRoot: PROJECT_ROOT,
    configPath: context.paths.configPath,
    dataDir: context.paths.dataDir,
    configCreated: context.created,
    localUrl: context.localUrl,
    publicOrigin: context.publicOrigin,
    preferredUrl: context.publicOrigin || context.localUrl,
    codexVersion: detectCodexVersion(),
    workspaces: workdirs,
    bridge: {
      ...bridge,
      canStart: !bridge.reachable && workdirs.length > 0,
      canStop: Boolean(bridgeChild && !bridgeChild.killed),
      managed: Boolean(bridgeChild),
    },
    tunnel: {
      ...tunnel,
      configured: Boolean(context.tunnel),
      canStart: Boolean(context.tunnel) && !tunnel.online,
      canStop: Boolean(tunnelChild && !tunnelChild.killed),
      managed: Boolean(tunnelChild),
    },
  };
}

function attachChildLogs(child, kind) {
  child.stdout?.on('data', () => {});
  child.stderr?.on('data', chunk => {
    const text = String(chunk || '');
    if (kind === 'bridge') bridgeStderr = text.slice(-2000);
    else tunnelStderr = text.slice(-2000);
  });
}

async function startBridge() {
  const context = loadContext();
  if (!Array.isArray(context.bridgeConfig.WORKDIRS) || context.bridgeConfig.WORKDIRS.length === 0) {
    return { ok: false, error: '请先在工作区卡片中添加至少一个项目目录。' };
  }
  if (bridgeChild && !bridgeChild.killed) return { ok: true, alreadyRunning: true };
  const current = await probeBridge(context);
  if (current.reachable) return { ok: true, alreadyRunning: true, external: true };
  bridgeStderr = '';
  const child = spawn(process.execPath, [join(PROJECT_ROOT, 'scripts', 'service-entry.mjs')], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      CODEX_CONFIG_PATH: context.paths.configPath,
      CODEX_DATA_DIR: context.paths.dataDir,
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bridgeChild = child;
  attachChildLogs(child, 'bridge');
  child.on('exit', () => { if (bridgeChild === child) bridgeChild = null; });
  for (let i = 0; i < 40; i += 1) {
    if (child.exitCode !== null) break;
    if ((await probeBridge(context)).reachable) return { ok: true };
    await sleep(250);
  }
  if (child.exitCode !== null) {
    bridgeChild = null;
    return { ok: false, error: `Bridge 启动失败：${bridgeStderr || `退出码 ${child.exitCode}`}` };
  }
  return { ok: false, error: 'Bridge 启动超时，请查看日志。' };
}

async function stopBridge() {
  const context = loadContext();
  if (!bridgeChild) {
    const current = await probeBridge(context);
    if (current.reachable) return { ok: false, error: '当前服务由系统任务或外部方式运行，桌面应用不会强制停止它。' };
    return { ok: true, alreadyStopped: true };
  }
  const child = bridgeChild;
  await terminateChildTree(child);
  if (bridgeChild === child) bridgeChild = null;
  return { ok: true };
}

async function startTunnel() {
  const context = loadContext();
  if (!context.tunnel) return { ok: false, error: '尚未配置 SSH 隧道。请编辑 desktop.config.json。' };
  if (tunnelChild && !tunnelChild.killed) return { ok: true, alreadyRunning: true };
  const current = await probeTunnel(context, { force: true });
  if (current.online) return { ok: true, alreadyRunning: true, external: true };
  tunnelStderr = '';
  let child;
  try {
    child = spawn(context.tunnel.ssh, buildTunnelArgs(context.tunnel), {
      cwd: PROJECT_ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    return { ok: false, error: `无法启动 SSH：${error.message}` };
  }
  tunnelChild = child;
  attachChildLogs(child, 'tunnel');
  child.on('exit', () => { if (tunnelChild === child) tunnelChild = null; });
  await sleep(1200);
  if (child.exitCode !== null) {
    tunnelChild = null;
    return { ok: false, error: `SSH 隧道启动失败：${tunnelStderr || `退出码 ${child.exitCode}`}` };
  }
  publicProbeCache = { url: '', at: 0, status: null, error: '' };
  return { ok: true };
}

async function stopTunnel() {
  const context = loadContext();
  if (!tunnelChild) {
    const current = await probeTunnel(context, { force: true });
    if (current.online) return { ok: false, error: '当前隧道由系统任务或外部方式运行，桌面应用不会强制停止它。' };
    return { ok: true, alreadyStopped: true };
  }
  const child = tunnelChild;
  await terminateChildTree(child);
  if (tunnelChild === child) tunnelChild = null;
  publicProbeCache = { url: '', at: 0, status: null, error: '' };
  return { ok: true };
}

function terminateChildTree(child) {
  if (!child || !child.pid) return Promise.resolve();
  return new Promise(resolveStop => {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.on('exit', () => resolveStop());
      killer.on('error', () => resolveStop());
      return;
    }
    try { child.kill('SIGTERM'); } catch { /* already exited */ }
    resolveStop();
  });
}

function terminateManagedSync() {
  if (process.platform === 'win32') {
    for (const child of [bridgeChild, tunnelChild]) {
      if (child?.pid) spawnSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    }
  } else {
    for (const child of [bridgeChild, tunnelChild]) {
      try { child?.kill('SIGTERM'); } catch { /* already exited */ }
    }
  }
  bridgeChild = null;
  tunnelChild = null;
}

function allowedOpenUrl(kind) {
  const context = loadContext();
  if (kind === 'public' && context.publicOrigin) return context.publicOrigin;
  if (kind === 'local') return context.localUrl;
  if (kind === 'preferred') return context.publicOrigin || context.localUrl;
  throw new Error('不允许打开的地址类型');
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  const image = nativeImage.createFromPath(runtimePaths().iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(image);
  tray.setToolTip(APP_TITLE);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开控制面板', click: showWindow },
    { label: '打开手机端页面', click: () => { try { shell.openExternal(allowedOpenUrl('preferred')); } catch { /* ignore */ } } },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('double-click', showWindow);
}

async function createWindow() {
  const iconPath = runtimePaths().iconPath;
  mainWindow = new BrowserWindow({
    width: 900,
    height: 720,
    minWidth: 760,
    minHeight: 600,
    show: false,
    backgroundColor: '#f6f3ee',
    title: APP_TITLE,
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  await mainWindow.loadFile(join(__dirname, 'ui', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', event => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function listLogTail(limit = 36) {
  const { dataDir } = runtimePaths();
  const path = join(dataDir, 'server.log');
  if (!existsSync(path)) return { path, text: '暂无服务日志。' };
  try {
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
      .filter(line => !/AUTH_TOKEN:|VAPID_PRIVATE_KEY|PRIVATE KEY/i.test(line));
    return { path, text: lines.slice(-limit).join('\n') };
  } catch (error) {
    return { path, text: `读取日志失败：${error.message}` };
  }
}

function registerIpc() {
  ipcMain.handle('status:get', () => buildStatus());
  ipcMain.handle('bridge:start', () => startBridge());
  ipcMain.handle('bridge:stop', () => stopBridge());
  ipcMain.handle('tunnel:start', () => startTunnel());
  ipcMain.handle('tunnel:stop', () => stopTunnel());
  ipcMain.handle('workspaces:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择 Codex 工作区',
      properties: ['openDirectory', 'multiSelections'],
    });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('workspaces:save', async (_event, workdirs) => {
    const context = loadContext();
    updateWorkdirs(context.paths.configPath, workdirs);
    if (bridgeChild) {
      await stopBridge();
      const started = await startBridge();
      if (!started.ok) return { ok: false, error: started.error };
    }
    return { ok: true, restartRequired: !bridgeChild };
  });
  ipcMain.handle('url:open', async (_event, kind) => {
    await shell.openExternal(allowedOpenUrl(kind));
    return { ok: true };
  });
  ipcMain.handle('url:copy', async (_event, kind) => {
    clipboard.writeText(allowedOpenUrl(kind));
    return { ok: true };
  });
  ipcMain.handle('folder:open', async (_event, kind) => {
    const { configPath, dataDir } = runtimePaths();
    const target = kind === 'data' ? dataDir : dirname(configPath);
    mkdirSync(target, { recursive: true });
    const error = await shell.openPath(target);
    return error ? { ok: false, error } : { ok: true };
  });
  ipcMain.handle('logs:tail', () => listLogTail());
  ipcMain.handle('desktop:config-open', () => {
    const { desktopConfigPath, desktopExamplePath } = runtimePaths();
    const path = existsSync(desktopConfigPath) ? desktopConfigPath : desktopExamplePath;
    shell.showItemInFolder(path);
    return { ok: true, path };
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    registerIpc();
    await createWindow();
    createTray();
  });
  app.on('before-quit', () => {
    isQuitting = true;
    terminateManagedSync();
  });
  app.on('window-all-closed', () => {
    if (!tray) app.quit();
  });
  app.on('activate', showWindow);
}
