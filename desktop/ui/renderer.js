const api = window.codexDesktop;
const $ = id => document.getElementById(id);
let latest = null;
let busy = false;
let toastTimer = null;

function showToast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function setPill(id, text, kind) {
  const el = $(id);
  el.textContent = text;
  el.className = `status-pill ${kind}`;
}

function setDot(id, kind) {
  $(id).className = `dot ${kind || ''}`.trim();
}

function renderService(prefix, service, type) {
  const isBridge = type === 'bridge';
  const detail = $(`${prefix}-detail`);
  const owner = $(`${prefix}-owner`);
  const button = $(`${prefix}-action`);
  let pillText = '未知';
  let pillKind = 'neutral';
  let dotKind = '';
  let ownerText = '';
  let buttonText = isBridge ? '启动服务' : '启动隧道';
  let canClick = false;
  let clickAction = 'start';
  let detailText = service.detail || '';

  if (service.state === 'running-managed') {
    pillText = isBridge ? '运行中' : '已连接';
    pillKind = 'ok'; dotKind = 'ok';
    ownerText = '由桌面应用启动';
    buttonText = isBridge ? '停止服务' : '停止隧道';
    canClick = service.canStop; clickAction = 'stop';
    detailText = isBridge ? '本机 Codex Bridge 正在运行' : 'SSH 反向隧道正在运行';
  } else if (service.state === 'running-external') {
    pillText = isBridge ? '运行中' : '已连接';
    pillKind = 'ok'; dotKind = 'ok';
    ownerText = '由系统任务或外部进程启动';
    buttonText = '外部运行中';
    detailText = isBridge ? '检测到本机 Bridge 健康检查正常' : (service.detail || '公网入口可访问');
  } else if (service.state === 'unhealthy') {
    pillText = '异常'; pillKind = 'bad'; dotKind = 'bad';
    ownerText = `健康检查返回 HTTP ${service.status}`;
    buttonText = '端口被占用';
    detailText = isBridge ? '端口已有响应，但 /health 检查失败。请查看日志。' : detailText;
  } else if (service.state === 'starting') {
    pillText = '启动中'; pillKind = 'warn'; dotKind = 'warn';
    ownerText = '正在等待服务就绪';
    buttonText = '启动中…';
  } else if (service.state === 'not-configured') {
    pillText = '未配置'; ownerText = '尚未设置远程隧道'; buttonText = '未配置';
    detailText = service.detail || '编辑 desktop.config.json 后启用';
  } else {
    pillText = '已停止';
    ownerText = isBridge ? '本机 127.0.0.1:3001 未监听' : '公网入口当前不可用';
    canClick = Boolean(service.canStart);
    detailText = detailText || (isBridge ? '点击启动本机 Bridge' : '点击启动 SSH 反向隧道');
  }

  setPill(`${prefix}-pill`, pillText, pillKind);
  setDot(`${prefix}-dot`, dotKind);
  detail.textContent = detailText;
  owner.textContent = ownerText;
  button.textContent = buttonText;
  button.disabled = !canClick || busy;
  button.dataset.action = clickAction;
}

function renderWorkspaces(workspaces) {
  const root = $('workspace-list');
  root.replaceChildren();
  if (!Array.isArray(workspaces) || workspaces.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent = '尚未配置工作区。点击右上角“编辑”添加项目。';
    root.append(empty);
    return;
  }
  for (const dir of workspaces) {
    const chip = document.createElement('span');
    chip.className = 'workspace-chip';
    chip.textContent = dir;
    chip.title = dir;
    root.append(chip);
  }
}

function renderStatus(status) {
  latest = status;
  $('app-version').textContent = `v${status.appVersion}`;
  const url = status.preferredUrl || status.localUrl || '—';
  $('access-url').textContent = url;
  $('access-url').title = url;
  $('codex-version').textContent = status.codexVersion || '未知';
  $('config-path').textContent = status.configPath || '—';
  $('data-path').textContent = status.dataDir || '—';
  renderWorkspaces(status.workspaces);
  renderService('bridge', status.bridge, 'bridge');
  renderService('tunnel', status.tunnel, 'tunnel');
}

async function refreshStatus({ silent = false } = {}) {
  if (busy) return;
  try {
    const status = await api.getStatus();
    renderStatus(status);
    if (!silent && status.configCreated) showToast('已生成默认配置；首次使用请先添加工作区。');
  } catch (error) {
    if (!silent) showToast(`读取状态失败：${error.message}`, true);
  }
}

async function refreshLogs() {
  try {
    const result = await api.readLogs();
    $('log-output').textContent = result.text || '暂无日志。';
  } catch (error) {
    $('log-output').textContent = `读取日志失败：${error.message}`;
  }
}

async function runServiceAction(prefix, kind) {
  const button = $(`${prefix}-action`);
  const action = button.dataset.action || 'start';
  busy = true;
  if (latest) {
    renderService('bridge', latest.bridge, 'bridge');
    renderService('tunnel', latest.tunnel, 'tunnel');
  }
  try {
    const result = action === 'stop'
      ? await (kind === 'bridge' ? api.stopBridge() : api.stopTunnel())
      : await (kind === 'bridge' ? api.startBridge() : api.startTunnel());
    if (!result.ok) showToast(result.error || '操作失败', true);
    else if (result.external) showToast('检测到服务已在外部运行，未重复启动。');
    else if (result.alreadyStopped) showToast('服务本来已经停止。');
    else showToast(kind === 'bridge'
      ? (action === 'stop' ? '本机 Bridge 已停止。' : '本机 Bridge 已启动。')
      : (action === 'stop' ? 'SSH 隧道已停止。' : 'SSH 隧道已启动。'));
  } catch (error) {
    showToast(error.message || String(error), true);
  } finally {
    busy = false;
    await refreshStatus({ silent: true });
    await refreshLogs();
  }
}

function openWorkspaceDialog() {
  $('workspace-input').value = (latest?.workspaces || []).join('\n');
  $('workspace-dialog').showModal();
}

function closeWorkspaceDialog() { $('workspace-dialog').close(); }

function appendWorkspaceLines(paths) {
  const area = $('workspace-input');
  const existing = area.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const seen = new Set(existing.map(item => item.toLowerCase()));
  for (const item of paths) {
    if (!seen.has(item.toLowerCase())) {
      existing.push(item);
      seen.add(item.toLowerCase());
    }
  }
  area.value = existing.join('\n');
}

async function pickWorkspaces() {
  try {
    const paths = await api.pickWorkspaces();
    if (paths.length) appendWorkspaceLines(paths);
  } catch (error) { showToast(error.message || String(error), true); }
}

async function saveWorkspaces() {
  const workdirs = $('workspace-input').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  try {
    const result = await api.saveWorkspaces(workdirs);
    if (!result.ok) { showToast(result.error || '保存失败', true); return; }
    closeWorkspaceDialog();
    showToast(result.restartRequired ? '已保存；当前外部服务需重启后生效。' : '工作区已保存并生效。');
    await refreshStatus({ silent: true });
  } catch (error) { showToast(error.message || String(error), true); }
}

function wireEvents() {
  $('refresh-button').addEventListener('click', async () => { await refreshStatus(); await refreshLogs(); });
  $('refresh-logs').addEventListener('click', refreshLogs);
  $('bridge-action').addEventListener('click', () => runServiceAction('bridge', 'bridge'));
  $('tunnel-action').addEventListener('click', () => runServiceAction('tunnel', 'tunnel'));
  $('edit-workspaces').addEventListener('click', openWorkspaceDialog);
  $('close-workspace-dialog').addEventListener('click', closeWorkspaceDialog);
  $('cancel-workspaces').addEventListener('click', closeWorkspaceDialog);
  $('pick-workspaces').addEventListener('click', pickWorkspaces);
  $('save-workspaces').addEventListener('click', saveWorkspaces);
  $('open-mobile').addEventListener('click', async () => {
    try { await api.openUrl('preferred'); } catch (error) { showToast(error.message || String(error), true); }
  });
  $('copy-url').addEventListener('click', async () => {
    try { await api.copyUrl('preferred'); showToast('访问地址已复制。'); } catch (error) { showToast(error.message || String(error), true); }
  });
  $('open-config-folder').addEventListener('click', async () => {
    const result = await api.openFolder('config');
    if (!result.ok) showToast(result.error || '无法打开配置位置', true);
  });
  $('open-data-folder').addEventListener('click', async () => {
    const result = await api.openFolder('data');
    if (!result.ok) showToast(result.error || '无法打开数据目录', true);
  });
  $('open-desktop-config').addEventListener('click', async () => {
    try { await api.showDesktopConfig(); } catch (error) { showToast(error.message || String(error), true); }
  });
  $('workspace-dialog').addEventListener('click', event => {
    if (event.target === $('workspace-dialog')) closeWorkspaceDialog();
  });
}

async function init() {
  wireEvents();
  await refreshStatus();
  await refreshLogs();
  setInterval(() => refreshStatus({ silent: true }), 3000);
}

if (!api) document.body.textContent = '桌面桥接 API 未加载，请通过 Electron 启动此页面。';
else init();
