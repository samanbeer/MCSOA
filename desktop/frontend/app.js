const MAX_LOGS = 150;
let currentState = null;
let pendingUpdate = null;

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
      icon.innerHTML = '◌';
    } else if (upd.status === 'done') {
      row.classList.add('done');
      icon.innerHTML = '✓';
    } else if (upd.status === 'error') {
      row.classList.add('error');
      icon.innerHTML = '!';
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
  document.body.dataset.state = st.state || 'stopped';

  const pill = $('statusPill');
  pill.className = `status-pill ${st.state}`;
  $('statusText').textContent = st.state === 'running' ? 'Online' : st.state;

  const btnPower = $('btnPower');
  const label = $('btnPowerLabel');
  const isUp = st.state === 'running' || st.state === 'starting';
  const isBusy = st.state === 'starting' || st.state === 'stopping';
  btnPower.disabled = isBusy;
  btnPower.className = `btn btn-power ${isUp ? 'stop' : 'start'}`;
  label.textContent = st.state === 'stopping'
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
    $('versionMeta').textContent = `App v${currentState.appVersion}  •  Core ${st.coreVersion}`;
  }
}

function appendLogLine(line) {
  const vp = $('logViewport');
  const div = document.createElement('div');
  div.className = 'log-line';
  const lower = line.toLowerCase();
  if (lower.includes('[error]') || lower.includes('error:') || lower.includes('failed')) {
    div.classList.add('log-err');
  } else if (lower.includes('http://') || lower.includes('online') || lower.includes('saved cleanly')) {
    div.classList.add('log-ok');
  } else if (line.startsWith('[MCSOA]')) {
    div.classList.add('log-sys');
  }
  div.textContent = line;
  vp.appendChild(div);

  while (vp.children.length > MAX_LOGS) {
    vp.removeChild(vp.firstChild);
  }
  $('logCounter').textContent = `${vp.children.length} / ${MAX_LOGS}`;
  vp.scrollTop = vp.scrollHeight;
}

function showUpdateBanner(res) {
  pendingUpdate = res;
  const m = res.manifest;
  const isExe = res.exeUpdateAvailable;
  const isCore = res.coreUpdateAvailable;
  const isCombined = isExe && isCore;
  const isMac = navigator.platform.toLowerCase().includes('mac');
  const appVer = isMac ? m.macosVersionName : m.windowsVersionName;

  $('updateTitle').textContent = isCombined
    ? `MCSOA Update v${appVer} (App + Core)`
    : isExe
    ? isMac
      ? `MCSOA macOS v${appVer} available`
      : `MCSOA.exe v${appVer} available`
    : `MCSOA Core ${m.coreVersion} available`;
  $('updateNotes').textContent = isCombined
    ? `${m.coreChangelog || 'Dashboard & Engine improvements'}`
    : isExe
    ? (isMac ? (m.macosChangelog || 'macOS app improvements') : (m.windowsChangelog || 'Desktop app improvements'))
    : (m.coreChangelog || 'Dashboard & Engine improvements');
  $('btnApplyUpdate').textContent = 'Update';
  $('updateBanner').classList.remove('hidden');
}

function populateDesktopDeviceCheck(state) {
  const verdictEl = $('dcVerdict');
  const specsEl = $('dcSpecs');
  if (!verdictEl || !specsEl || !state) return;
  const cores = state.cpuCores || navigator.hardwareConcurrency || 4;
  const memGb = navigator.deviceMemory || 0;
  const osLabel = state.os === 'darwin' ? 'macOS' : state.os === 'windows' ? 'Windows' : (state.os || 'Desktop');
  const playersTier = cores >= 8
    ? 'Ideal for 15–40+ players'
    : cores >= 4
    ? 'Ideal for 8–20 players'
    : 'Ideal for 2–8 players';
  setTimeout(() => {
    verdictEl.textContent = `✓ Your ${osLabel} PC is ready! (${playersTier})`;
    specsEl.textContent = `${cores} CPU cores · ${state.arch || 'x64'}${memGb ? ` · ${memGb}+ GB RAM` : ''}`;
  }, 450);
}

async function runSetupFlow() {
  $('setupErrorBox').classList.add('hidden');
  document.body.dataset.state = 'starting';
  try {
    await window.go.main.App.RunFirstTimeSetup();
    const fresh = await window.go.main.App.GetInitialState();
    hydrateManager(fresh);
    showView('manager');
  } catch (err) {
    document.body.dataset.state = 'error';
    $('setupErrorText').textContent = String(err);
    $('setupErrorBox').classList.remove('hidden');
  }
}

function hydrateManager(state) {
  currentState = state;
  $('versionMeta').textContent = `App v${state.appVersion}  •  Core ${state.coreVersion}`;
  $('chkAutoOpen').checked = Boolean(state.settings.autoOpenBrowser);
  $('chkStartOS').checked = Boolean(state.settings.startWithOS);
  $('chkPreventSleep').checked = Boolean(state.settings.preventSleep);
  $('chkBeta').checked = Boolean(state.settings.betaUpdates);

  $('logViewport').innerHTML = '';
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
    betaUpdates: $('chkBeta').checked,
  };
  currentState.settings = updated;
  await window.go.main.App.UpdateSettings(updated);
}

window.addEventListener('DOMContentLoaded', async () => {
  window.McsoaSplash?.startLoadingLoop('Starting MCSOA...');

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
      $('btnCopyUrl').textContent = 'Copied ✓';
      setTimeout(() => { $('btnCopyUrl').textContent = 'Copy'; }, 1400);
    } catch {}
  });

  $('chkAutoOpen').addEventListener('change', saveToggles);
  $('chkStartOS').addEventListener('change', saveToggles);
  $('chkPreventSleep').addEventListener('change', saveToggles);
  $('chkBeta').addEventListener('change', saveToggles);

  $('btnCheckUpdates').addEventListener('click', async () => {
    const btn = $('btnCheckUpdates');
    const lbl = $('btnCheckUpdatesLabel');
    btn.disabled = true;
    lbl.textContent = 'Checking...';
    try {
      const res = await window.go.main.App.CheckForUpdates();
      if (res && (res.coreUpdateAvailable || res.exeUpdateAvailable)) {
        showUpdateBanner(res);
        lbl.textContent = 'Check Updates';
      } else {
        lbl.textContent = 'Up to date ✓';
        setTimeout(() => { lbl.textContent = 'Check Updates'; }, 1800);
      }
    } catch {
      lbl.textContent = 'Check failed';
      setTimeout(() => { lbl.textContent = 'Check Updates'; }, 1800);
    } finally {
      btn.disabled = false;
    }
  });

  $('btnSkipUpdate').addEventListener('click', async () => {
    if (!pendingUpdate || !currentState) return;
    const m = pendingUpdate.manifest;
    const isMac = navigator.platform.toLowerCase().includes('mac');
    const updated = { ...currentState.settings };
    if (pendingUpdate.exeUpdateAvailable) {
      updated.skippedAppCode = isMac ? m.macosVersionCode : m.windowsVersionCode;
    }
    if (pendingUpdate.coreUpdateAvailable) {
      updated.skippedCoreVersion = m.coreVersion;
    }
    currentState.settings = updated;
    await window.go.main.App.UpdateSettings(updated);
    pendingUpdate = null;
    $('updateBanner').classList.add('hidden');
  });

  $('btnApplyUpdate').addEventListener('click', async () => {
    if (!pendingUpdate) return;
    const target = pendingUpdate;
    $('updateBanner').classList.add('hidden');
    $('updateProgressBox').classList.remove('hidden');
    try {
      if (target.exeUpdateAvailable && target.coreUpdateAvailable) {
        $('updateProgressMsg').textContent = '[1/2] Updating MCSOA Core...';
        await window.go.main.App.ApplyCoreUpdate(target.manifest);
        $('updateProgressMsg').textContent = '[2/2] Updating Desktop App...';
        await window.go.main.App.ApplyExeUpdate(target.manifest);
      } else if (target.exeUpdateAvailable) {
        await window.go.main.App.ApplyExeUpdate(target.manifest);
      } else {
        await window.go.main.App.ApplyCoreUpdate(target.manifest);
      }
      pendingUpdate = null;
      $('updateProgressBox').classList.add('hidden');
      const fresh = await window.go.main.App.GetInitialState();
      hydrateManager(fresh);
    } catch (err) {
      $('updateProgressMsg').textContent = `Update failed: ${err}`;
    }
  });

  const state = await window.go.main.App.GetInitialState();
  if (!state.bootstrapped) {
    showView('setup');
    populateDesktopDeviceCheck(state);
    window.McsoaSplash?.finishAndDismiss();
    void runSetupFlow();
  } else {
    hydrateManager(state);
    showView('manager');
    window.McsoaSplash?.finishAndDismiss();
    // Always check for Core & App updates on startup (respecting skipped versions; newer versions jump directly)
    void (async () => {
      try {
        const res = await window.go.main.App.CheckForUpdates();
        if (!res) return;
        const m = res.manifest;
        const isMac = navigator.platform.toLowerCase().includes('mac');
        const remoteAppCode = isMac ? m.macosVersionCode : m.windowsVersionCode;
        const effExe = res.exeUpdateAvailable && remoteAppCode > (state.settings.skippedAppCode || 0);
        const effCore = res.coreUpdateAvailable && m.coreVersion !== (state.settings.skippedCoreVersion || '');
        if (effExe || effCore) {
          showUpdateBanner({ ...res, exeUpdateAvailable: effExe, coreUpdateAvailable: effCore });
        }
      } catch {}
    })();
  }
});
