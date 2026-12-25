const MAX_LOGS = 150;
let currentState = null;
let pendingUpdate = null;
let logCount = 0;

const $ = (id) => document.getElementById(id);

function showView(name) {
  $('setupView').classList.toggle('hidden', name !== 'setup');
  $('managerView').classList.toggle('hidden', name !== 'manager');
}

function updateSetupStep(upd) {
  const row = document.querySelector(`.check-item[data-step="${upd.stepId}"]`);
  if (row) {
    row.classList.remove('active', 'done', 'error');
    const icon = row.querySelector('.check-icon');
    if (upd.status === 'active') {
      row.classList.add('active');
      icon.textContent = '◌';
    } else if (upd.status === 'done') {
      row.classList.add('done');
      icon.textContent = '✓';
    } else if (upd.status === 'error') {
      row.classList.add('error');
      icon.textContent = '!';
    }
    const sub = $(`sub-${upd.stepId}`);
    if (sub && upd.message) sub.textContent = upd.message;
  }
  $('setupProgressFill').style.width = `${upd.percent || 0}%`;
  $('setupPercentText').textContent = `${upd.percent || 0}%`;
  if (upd.message) $('setupStatusText').textContent = upd.message;
}

function applyEngineStatus(st) {
  if (!st) return;
  const pill = $('statusPill');
  pill.className = `status-pill ${st.state}`;
  pill.textContent = st.state;

  const btnPower = $('btnPower');
  const isUp = st.state === 'running' || st.state === 'starting';
  const isBusy = st.state === 'starting' || st.state === 'stopping';
  btnPower.disabled = isBusy;
  btnPower.className = `btn btn-power ${isUp ? 'stop' : 'start'}`;
  btnPower.textContent = st.state === 'stopping'
    ? 'Stopping...'
    : st.state === 'starting'
    ? 'Starting...'
    : isUp
    ? 'Stop MCSOA'
    : 'Start MCSOA';

  $('btnOpenDash').disabled = st.state !== 'running';
  if (st.dashboardUrl) {
    $('dashboardUrl').textContent = st.dashboardUrl;
  }
  if (st.coreVersion && currentState) {
    $('versionMeta').textContent = `App v${currentState.appVersion} • Core ${st.coreVersion}`;
  }
}

function appendLogLine(line) {
  const vp = $('logViewport');
  const div = document.createElement('div');
  div.className = 'log-line';
  div.textContent = line;
  vp.appendChild(div);
  logCount++;

  while (vp.children.length > MAX_LOGS) {
    vp.removeChild(vp.firstChild);
    logCount = vp.children.length;
  }
  $('logCounter').textContent = `${vp.children.length} / ${MAX_LOGS}`;
  // Auto-scroll to bottom
  vp.scrollTop = vp.scrollHeight;
}

function showUpdateBanner(res) {
  pendingUpdate = res;
  const m = res.manifest;
  const isExe = res.exeUpdateAvailable;
  $('updateTitle').textContent = isExe
    ? `New MCSOA.exe v${m.windowsVersionName} available`
    : `MCSOA Core ${m.coreVersion} available`;
  $('updateNotes').textContent = isExe
    ? (m.windowsChangelog || 'Desktop app improvements')
    : (m.coreChangelog || 'Dashboard & Engine improvements');
  $('btnApplyUpdate').textContent = res.runningServers > 0 ? 'Restart & Update' : 'Update Now';
  $('updateBanner').classList.remove('hidden');
}

async function runSetupFlow() {
  $('setupErrorBox').classList.add('hidden');
  try {
    await window.go.main.App.RunFirstTimeSetup();
    const fresh = await window.go.main.App.GetInitialState();
    hydrateManager(fresh);
    showView('manager');
  } catch (err) {
    $('setupErrorText').textContent = String(err);
    $('setupErrorBox').classList.remove('hidden');
  }
}

function hydrateManager(state) {
  currentState = state;
  $('versionMeta').textContent = `App v${state.appVersion} • Core ${state.coreVersion}`;
  $('chkAutoOpen').checked = Boolean(state.settings.autoOpenBrowser);
  $('chkStartOS').checked = Boolean(state.settings.startWithOS);
  $('chkPreventSleep').checked = Boolean(state.settings.preventSleep);

  $('logViewport').innerHTML = '';
  logCount = 0;
  for (const line of state.logs || []) {
    appendLogLine(line);
  }
  applyEngineStatus(state.status);
}

async function saveToggles() {
  if (!currentState) return;
  const updated = {
    ...currentState.settings,
    autoOpenBrowser: $('chkAutoOpen').checked,
    startWithOS: $('chkStartOS').checked,
    preventSleep: $('chkPreventSleep').checked,
  };
  currentState.settings = updated;
  await window.go.main.App.UpdateSettings(updated);
}

window.addEventListener('DOMContentLoaded', async () => {
  // Subscribe to Wails backend events
  if (window.runtime && window.runtime.EventsOn) {
    window.runtime.EventsOn('setup:progress', updateSetupStep);
    window.runtime.EventsOn('engine:status', applyEngineStatus);
    window.runtime.EventsOn('engine:log', appendLogLine);
    window.runtime.EventsOn('update:available', showUpdateBanner);
    window.runtime.EventsOn('update:progress', (p) => {
      $('updateProgressBox').classList.remove('hidden');
      $('updateProgressMsg').textContent = p.message || 'Updating...';
      $('updateProgressPct').textContent = `${p.percent || 0}%`;
      $('updateProgressFill').style.width = `${p.percent || 0}%`;
    });
  }

  $('btnRetrySetup').addEventListener('click', runSetupFlow);

  $('btnPower').addEventListener('click', async () => {
    const isUp = $('btnPower').classList.contains('stop');
    if (isUp) {
      await window.go.main.App.StopEngine();
    } else {
      await window.go.main.App.StartEngine();
    }
  });

  $('btnOpenDash').addEventListener('click', () => window.go.main.App.OpenDashboard());
  $('btnOpenConfig').addEventListener('click', () => window.go.main.App.OpenConfigFolder());
  $('btnQuit').addEventListener('click', () => window.go.main.App.QuitApp());

  $('btnCopyUrl').addEventListener('click', async () => {
    const url = $('dashboardUrl').textContent;
    try {
      await navigator.clipboard.writeText(url);
      $('btnCopyUrl').textContent = 'Copied!';
      setTimeout(() => { $('btnCopyUrl').textContent = 'Copy'; }, 1400);
    } catch {}
  });

  $('chkAutoOpen').addEventListener('change', saveToggles);
  $('chkStartOS').addEventListener('change', saveToggles);
  $('chkPreventSleep').addEventListener('change', saveToggles);

  $('btnCheckUpdates').addEventListener('click', async () => {
    $('btnCheckUpdates').disabled = true;
    $('btnCheckUpdates').textContent = 'Checking...';
    try {
      const res = await window.go.main.App.CheckForUpdates();
      if (res && (res.coreUpdateAvailable || res.exeUpdateAvailable)) {
        showUpdateBanner(res);
      } else {
        $('btnCheckUpdates').textContent = 'Up to date!';
        setTimeout(() => { $('btnCheckUpdates').textContent = 'Check Updates'; }, 1800);
      }
    } catch {
      $('btnCheckUpdates').textContent = 'Check failed';
      setTimeout(() => { $('btnCheckUpdates').textContent = 'Check Updates'; }, 1800);
    } finally {
      $('btnCheckUpdates').disabled = false;
    }
  });

  $('btnApplyUpdate').addEventListener('click', async () => {
    if (!pendingUpdate) return;
    $('updateBanner').classList.add('hidden');
    $('updateProgressBox').classList.remove('hidden');
    try {
      if (pendingUpdate.exeUpdateAvailable) {
        await window.go.main.App.ApplyExeUpdate(pendingUpdate.manifest);
      } else {
        await window.go.main.App.ApplyCoreUpdate(pendingUpdate.manifest);
      }
      pendingUpdate = null;
      $('updateProgressBox').classList.add('hidden');
      const fresh = await window.go.main.App.GetInitialState();
      hydrateManager(fresh);
    } catch (err) {
      $('updateProgressMsg').textContent = `Update failed: ${err}`;
    }
  });

  // Boot UI
  const state = await window.go.main.App.GetInitialState();
  if (!state.bootstrapped) {
    showView('setup');
    void runSetupFlow();
  } else {
    hydrateManager(state);
    showView('manager');
  }
});
