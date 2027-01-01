const MAX_LOGS = 150;
const SUPPORT_URL = 'https://www.mcsoa.party/support';
const IS_MAC = navigator.platform.toLowerCase().includes('mac');
let currentState = null;
let engine = { state: 'stopped' };
let pendingUpdate = null;

const $ = (id) => document.getElementById(id);
const app = () => window.go.main.App;
const show = (id, visible) => $(id).classList.toggle('hidden', !visible);

/** What the overview says and offers in each state of the engine. */
const STATES = {
  stopped: {
    label: 'Stopped',
    title: 'MCSOA is stopped',
    text: 'Start it to open the dashboard and run your Minecraft servers.',
    primary: 'Start MCSOA',
  },
  starting: { label: 'Starting', title: 'Starting MCSOA', text: 'This takes a few seconds.', primary: 'Starting...' },
  running: {
    label: 'Running',
    title: 'MCSOA is running',
    text: 'Create and manage your Minecraft servers in the dashboard.',
    primary: 'Open dashboard',
    secondary: 'Stop',
  },
  stopping: {
    label: 'Stopping',
    title: 'Stopping MCSOA',
    text: 'Saving your worlds first. Please wait a moment.',
    primary: 'Stopping...',
  },
  error: { label: 'Problem', title: 'MCSOA could not run', text: '', primary: 'Try again', secondary: 'Show activity' },
};

function showView(name) {
  show('setupView', name === 'setup');
  show('managerView', name === 'manager');
}

// ---- Tabs ----

const TABS = ['overview', 'activity', 'settings'];

function openTab(name, focus = false) {
  for (const t of TABS) {
    const tab = $(`tab-${t}`);
    tab.setAttribute('aria-selected', String(t === name));
    tab.tabIndex = t === name ? 0 : -1;
    show(`panel-${t}`, t === name);
  }
  if (focus) $(`tab-${name}`).focus();
  if (name === 'activity') $('logViewport').scrollTop = $('logViewport').scrollHeight;
  resetQuit();
}

function setupTabs() {
  TABS.forEach((name, i) => {
    $(`tab-${name}`).addEventListener('click', () => openTab(name));
    $(`tab-${name}`).addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) openTab(TABS[(i + step + TABS.length) % TABS.length], true);
    });
  });
}

// ---- First start ----

function updateSetupStep(upd) {
  const row = document.querySelector(`.steps [data-step="${upd.stepId}"]`);
  if (row) row.className = upd.status;
  const pct = upd.percent || 0;
  $('setupProgressFill').style.width = `${pct}%`;
  $('setupProgress').setAttribute('aria-valuenow', pct);
  $('setupPercentText').textContent = `${pct}%`;
  if (upd.message && upd.status !== 'error') $('setupStatusText').textContent = upd.message;
}

async function runSetupFlow() {
  show('setupErrorBox', false);
  for (const row of document.querySelectorAll('.steps .error')) row.className = '';
  try {
    await app().RunFirstTimeSetup();
    hydrateManager(await app().GetInitialState());
    showView('manager');
  } catch (err) {
    $('setupErrorText').textContent = String(err);
    show('setupErrorBox', true);
  }
}

function describeDevice(state) {
  const os = { darwin: 'macOS', windows: 'Windows' }[state.os] || state.os;
  $('deviceSpecs').textContent = `${os}, ${state.cpuCores} processor threads. Files go to ${state.configDir}`;
}

// ---- Engine ----

function applyEngineStatus(st) {
  if (!st) return;
  engine = st;
  const view = STATES[st.state] || STATES.stopped;
  document.body.dataset.state = st.state;
  $('stateLabel').textContent = view.label;
  $('stateTitle').textContent = view.title;
  $('stateText').textContent = st.state === 'error' ? st.message || 'See Activity for details.' : view.text;
  $('btnPrimary').textContent = view.primary;
  $('btnPrimary').disabled = st.state === 'starting' || st.state === 'stopping';
  $('btnSecondary').textContent = view.secondary || '';
  show('btnSecondary', Boolean(view.secondary));

  $('dashboardUrl').textContent = st.dashboardUrl || '';
  $('lanUrl').textContent = st.lanUrl || '';
  show('closeHint', st.state === 'running');
  $('addresses').classList.toggle('off', st.state !== 'running');
  if (currentState && st.coreVersion) showVersions(currentState.appVersion, st.coreVersion);
}

function showVersions(appVersion, coreVersion) {
  $('versionMeta').textContent = `App ${appVersion}, Core ${coreVersion}`;
}

/** Runs an engine command; the engine reports failures itself through its status. */
async function command(run) {
  try {
    await run();
  } catch (err) {
    appendLogLine(`[ERROR] ${err}`);
  }
}

function setupEngineButtons() {
  $('btnPrimary').addEventListener('click', () =>
    command(() => (engine.state === 'running' ? app().OpenDashboard() : app().StartEngine()))
  );
  $('btnSecondary').addEventListener('click', () => {
    if (engine.state === 'error') openTab('activity');
    else void command(() => app().StopEngine());
  });
}

// ---- Activity ----

function appendLogLine(line) {
  const log = $('logViewport');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const row = document.createElement('div');
  if (/\[error\]|error:|failed/i.test(line)) row.className = 'err';
  else if (line.startsWith('[MCSOA]')) row.className = 'sys';
  row.textContent = line;
  log.appendChild(row);
  while (log.children.length > MAX_LOGS) log.firstChild.remove();
  // Do not pull the reader away from older messages
  if (atEnd) log.scrollTop = log.scrollHeight;
}

async function copyText(button, text) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Not copied';
  }
  button.disabled = true;
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1400);
}

// ---- Settings ----

const SWITCHES = {
  chkAutoOpen: 'autoOpenBrowser',
  chkStartOS: 'startWithOS',
  chkPreventSleep: 'preventSleep',
  chkBeta: 'betaUpdates',
};

async function saveSettings(patch) {
  if (!currentState) return;
  currentState.settings = { ...currentState.settings, ...patch };
  await app().UpdateSettings(currentState.settings);
}

let quitTimer = null;

function resetQuit() {
  clearTimeout(quitTimer);
  $('btnQuit').textContent = 'Quit';
  $('btnQuit').classList.remove('confirm');
}

/** Quitting stops every server, so while MCSOA runs it takes a second click. */
function handleQuit() {
  const button = $('btnQuit');
  if (engine.state !== 'running' || button.classList.contains('confirm')) {
    button.disabled = true;
    button.textContent = 'Quitting...';
    void app().QuitApp();
    return;
  }
  button.classList.add('confirm');
  button.textContent = 'Stop servers and quit';
  quitTimer = setTimeout(resetQuit, 5000);
}

// ---- Updates ----

function showUpdateBanner(res) {
  pendingUpdate = res;
  const m = res.manifest;
  const appVersion = IS_MAC ? m.macosVersionName : m.windowsVersionName;
  const appNotes = IS_MAC ? m.macosChangelog : m.windowsChangelog;
  $('updateTitle').textContent = res.exeUpdateAvailable
    ? `MCSOA ${appVersion} is available`
    : 'A new version of the dashboard is available';
  const notes = (res.coreUpdateAvailable && m.coreChangelog) || appNotes || 'Fixes and improvements.';
  $('updateNotes').textContent =
    res.runningServers > 0 ? `Running servers will be saved and stopped. ${notes}` : notes;
  show('updateProgressBox', false);
  show('updateBanner', true);
  show('updateDot', true);
}

function hideUpdateBanner() {
  pendingUpdate = null;
  show('updateBanner', false);
  show('updateDot', false);
}

async function checkUpdates() {
  const button = $('btnCheckUpdates');
  button.disabled = true;
  button.textContent = 'Checking...';
  let result = 'Up to date';
  try {
    const res = await app().CheckForUpdates();
    if (res && (res.coreUpdateAvailable || res.exeUpdateAvailable)) {
      showUpdateBanner(res);
      openTab('overview');
      result = 'Check now';
    }
  } catch {
    result = 'Could not check';
  }
  button.textContent = result;
  button.disabled = false;
  setTimeout(() => (button.textContent = 'Check now'), 2500);
}

/** At start, versions the user skipped are not offered again; newer ones are. */
async function checkUpdatesQuietly(settings) {
  try {
    const res = await app().CheckForUpdates();
    if (!res) return;
    const m = res.manifest;
    const appCode = IS_MAC ? m.macosVersionCode : m.windowsVersionCode;
    const exeUpdateAvailable = res.exeUpdateAvailable && appCode > (settings.skippedAppCode || 0);
    const coreUpdateAvailable =
      res.coreUpdateAvailable && m.coreVersion !== (settings.skippedCoreVersion || '');
    if (exeUpdateAvailable || coreUpdateAvailable) {
      showUpdateBanner({ ...res, exeUpdateAvailable, coreUpdateAvailable });
    }
  } catch {
    // Offline; Settings has a button to try again
  }
}

async function skipUpdate() {
  if (!pendingUpdate) return;
  const { manifest: m, exeUpdateAvailable, coreUpdateAvailable } = pendingUpdate;
  const patch = {};
  if (exeUpdateAvailable) patch.skippedAppCode = IS_MAC ? m.macosVersionCode : m.windowsVersionCode;
  if (coreUpdateAvailable) patch.skippedCoreVersion = m.coreVersion;
  hideUpdateBanner();
  await saveSettings(patch);
}

function showUpdateProgress(p) {
  show('updateProgressBox', true);
  $('updateProgressMsg').textContent = p.message || 'Updating...';
  $('updateProgressPct').textContent = `${p.percent || 0}%`;
  $('updateProgressFill').style.width = `${p.percent || 0}%`;
}

async function applyUpdate() {
  if (!pendingUpdate) return;
  const target = pendingUpdate;
  hideUpdateBanner();
  showUpdateProgress({ message: 'Preparing the update...' });
  try {
    // The app goes last: it restarts itself and comes back with the new Core
    if (target.coreUpdateAvailable) await app().ApplyCoreUpdate(target.manifest);
    if (target.exeUpdateAvailable) await app().ApplyExeUpdate(target.manifest);
    show('updateProgressBox', false);
    hydrateManager(await app().GetInitialState());
  } catch (err) {
    showUpdateBanner(target);
    $('updateTitle').textContent = 'The update did not finish';
    $('updateNotes').textContent = String(err);
  }
}

// ---- Start ----

function hydrateManager(state) {
  currentState = state;
  for (const [id, key] of Object.entries(SWITCHES)) $(id).checked = Boolean(state.settings[key]);
  $('configDir').textContent = state.configDir;
  $('logViewport').replaceChildren();
  for (const line of state.logs || []) appendLogLine(line);
  showVersions(state.appVersion, state.coreVersion);
  applyEngineStatus(state.status);
}

window.addEventListener('DOMContentLoaded', async () => {
  window.McsoaSplash?.startLoadingLoop('Starting MCSOA...');

  if (window.runtime?.EventsOn) {
    window.runtime.EventsOn('setup:progress', updateSetupStep);
    window.runtime.EventsOn('engine:status', applyEngineStatus);
    window.runtime.EventsOn('engine:log', appendLogLine);
    window.runtime.EventsOn('update:progress', showUpdateProgress);
  }

  setupTabs();
  setupEngineButtons();
  $('btnRetrySetup').addEventListener('click', runSetupFlow);
  $('btnOpenConfig').addEventListener('click', () => app().OpenConfigFolder());
  $('btnQuit').addEventListener('click', handleQuit);
  $('btnSupport').addEventListener('click', () => window.runtime.BrowserOpenURL(SUPPORT_URL));
  $('btnCheckUpdates').addEventListener('click', checkUpdates);
  $('btnSkipUpdate').addEventListener('click', skipUpdate);
  $('btnApplyUpdate').addEventListener('click', applyUpdate);
  $('btnCopyLog').addEventListener('click', (e) =>
    copyText(e.currentTarget, [...$('logViewport').children].map((r) => r.textContent).join('\n'))
  );
  for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', () => copyText(button, $(button.dataset.copy).textContent));
  }
  for (const [id, key] of Object.entries(SWITCHES)) {
    $(id).addEventListener('change', (e) => saveSettings({ [key]: e.target.checked }));
  }

  const state = await app().GetInitialState();
  if (state.bootstrapped) {
    hydrateManager(state);
    showView('manager');
    void checkUpdatesQuietly(state.settings);
  } else {
    describeDevice(state);
    showView('setup');
    void runSetupFlow();
  }
  window.McsoaSplash?.finishAndDismiss();
});
