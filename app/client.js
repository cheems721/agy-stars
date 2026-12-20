const CSRF = document.querySelector('meta[name="agy-csrf"]')?.content || '';
let DATA = null;
let ACTIVE_TAB = 'stars';
let ACTIVE_STATUS = 'inbox';
const SELECTED = new Set();
let LOG_LINES = [];

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3400);
}

function addLogs(lines) {
  if (!lines || !lines.length) return;
  const ts = new Date().toLocaleTimeString();
  for (const l of lines) if (l) LOG_LINES.unshift(`[${ts}] ${l}`);
  LOG_LINES = LOG_LINES.slice(0, 120);
  $('logOutput').textContent = LOG_LINES.join('\n');
  $('logBadge').textContent = String(LOG_LINES.length);
}

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (method === 'POST') {
    opts.headers['Content-Type'] = 'application/json';
    opts.headers['X-AgyStars-Token'] = CSRF;
    opts.body = JSON.stringify(body || {});
  }
  const res = await fetch(path, opts);
  const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (json.logs) addLogs(json.logs);
  if (json.bootstrap) { DATA = json.bootstrap; renderAll(); }
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

function withBusy(btn, fn) {
  if (btn) btn.disabled = true;
  return fn()
    .catch((err) => { toast(`Error: ${err.message}`); addLogs([`ERROR: ${err.message}`]); })
    .finally(() => { if (btn) btn.disabled = false; });
}

function allListNames() {
  const names = new Set(Object.keys(DATA?.managedLists || {}));
  for (const l of (DATA?.githubLists?.lists || [])) names.add(l.name);
  for (const r of Object.values(DATA?.state?.repos || {})) if (r.customList) names.add(r.customList);
  return [...names];
}

function effectiveList(entry) {
  if (entry.customList) return entry.customList;
  if (entry.installedInAgy || entry.decision === 'approved') return 'Antigravity - Installed';
  if (entry.decision === 'skipped') return 'Antigravity - Skipped';
  if (entry.decision === 'reference') return 'Antigravity - Reference';
  return (entry.isSkillOrPlugin || (entry.detectedKinds || []).length) ? 'Antigravity - Skills Inbox' : 'Antigravity - Reference';
}

function getFilteredRows() {
  const repos = Object.entries(DATA?.state?.repos || {});
  const q = $('searchInput').value.trim().toLowerCase();
  const listF = $('listFilter').value;
  const onlySkills = $('onlySkills').checked;
  return repos.filter(([name, e]) => {
    const isSkill = Boolean(e.isSkillOrPlugin || (e.detectedKinds || []).length);
    if (onlySkills && ACTIVE_STATUS !== 'all' && ACTIVE_STATUS !== 'reference' && !isSkill && !e.installedInAgy) return false;
    if (ACTIVE_STATUS === 'inbox' && e.decision !== 'pending') return false;
    if (ACTIVE_STATUS === 'approved' && e.decision !== 'approved' && !e.installedInAgy) return false;
    if (ACTIVE_STATUS === 'skipped' && e.decision !== 'skipped') return false;
    if (ACTIVE_STATUS === 'reference' && e.decision !== 'reference') return false;
    if (listF && effectiveList(e) !== listF) return false;
    if (q) {
      const hay = `${name} ${e.description} ${(e.detectedKinds || []).join(' ')} ${e.installedInAgy}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => a[0].localeCompare(b[0]));
}

function renderFiltersAndDropdowns() {
  const entries = Object.values(DATA.state.repos || {});
  const counts = {
    inbox: entries.filter((e) => e.decision === 'pending' && (e.isSkillOrPlugin || (e.detectedKinds || []).length)).length,
    approved: entries.filter((e) => e.decision === 'approved' || e.installedInAgy).length,
    skipped: entries.filter((e) => e.decision === 'skipped').length,
    reference: entries.filter((e) => e.decision === 'reference').length,
    all: entries.length,
  };
  const pills = [
    ['inbox', `Skills Inbox (${counts.inbox})`],
    ['approved', `Approved & Installed (${counts.approved})`],
    ['skipped', `Skipped (${counts.skipped})`],
    ['reference', `Reference (${counts.reference})`],
    ['all', `All Stars (${counts.all})`],
  ];
  $('filterPills').innerHTML = pills.map(([id, label]) =>
    `<button type="button" class="pill ${ACTIVE_STATUS === id ? 'active' : ''}" data-status="${id}">${escapeHtml(label)}</button>`
  ).join('');
  for (const b of $('filterPills').querySelectorAll('button')) {
    b.addEventListener('click', () => { ACTIVE_STATUS = b.dataset.status; renderStars(); renderFiltersAndDropdowns(); });
  }

  const lists = allListNames();
  const prevFilter = $('listFilter').value;
  $('listFilter').innerHTML = '<option value="">All lists</option>' + lists.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('listFilter').value = prevFilter;
  $('bulkListSelect').innerHTML = '<option value="">Move to GitHub List…</option><option value="__AUTO__">Auto (by status)</option>' + lists.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('addRepoList').innerHTML = '<option value="">Auto (based on status)</option>' + lists.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('scopeBanner').hidden = !DATA.githubLists?.scopeRequired;
}

function renderStars() {
  const rows = getFilteredRows();
  const tbody = $('starsBody');
  tbody.innerHTML = '';
  $('emptyState').hidden = rows.length > 0;
  const lists = allListNames();

  for (const [name, e] of rows) {
    const tr = document.createElement('tr');
    const inAgyBadge = e.installedInAgy
      ? `<span class="badge ok">${escapeHtml(e.installedInAgy)}</span>`
      : `<span class="badge neutral">Not installed</span>`;
    const markers = (e.detectedKinds || []).map((m) => `<span class="badge ref">${escapeHtml(m)}</span>`).join('');
    const listOpts = ['<option value="">Auto</option>', ...lists.map((n) =>
      `<option value="${escapeHtml(n)}" ${e.customList === n ? 'selected' : ''}>${escapeHtml(n)}</option>`
    )].join('');
    tr.innerHTML = `
      <td class="col-check"><input type="checkbox" class="row-check" data-repo="${escapeHtml(name)}" ${SELECTED.has(name) ? 'checked' : ''} aria-label="Select ${escapeHtml(name)}" /></td>
      <td>
        <a class="repo-link" href="${escapeHtml(e.htmlUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a>
        <div class="repo-desc">${escapeHtml(e.description || 'No description')}</div>
        <div class="marker-row">${markers}</div>
      </td>
      <td>${inAgyBadge}</td>
      <td>
        <select class="decision-sel" data-repo="${escapeHtml(name)}" aria-label="Decision for ${escapeHtml(name)}">
          <option value="pending" ${e.decision === 'pending' ? 'selected' : ''}>Inbox</option>
          <option value="approved" ${e.decision === 'approved' ? 'selected' : ''}>Approved</option>
          <option value="skipped" ${e.decision === 'skipped' ? 'selected' : ''}>Skipped</option>
          <option value="reference" ${e.decision === 'reference' ? 'selected' : ''}>Reference</option>
        </select>
      </td>
      <td>
        <select class="list-sel" data-repo="${escapeHtml(name)}" aria-label="GitHub list for ${escapeHtml(name)}">${listOpts}</select>
        <div class="repo-desc">${e.customList ? 'Pinned' : `Auto: ${escapeHtml(effectiveList(e))}`}</div>
      </td>
      <td>
        <button type="button" class="btn small ${e.installedInAgy ? '' : 'primary'} install-one" data-repo="${escapeHtml(name)}">${e.installedInAgy ? 'Update' : 'Install'}</button>
      </td>`;
    tbody.appendChild(tr);
  }

  for (const cb of tbody.querySelectorAll('.row-check')) {
    cb.addEventListener('change', () => {
      if (cb.checked) SELECTED.add(cb.dataset.repo); else SELECTED.delete(cb.dataset.repo);
      renderBulkBar();
    });
  }
  for (const sel of tbody.querySelectorAll('.decision-sel')) {
    sel.addEventListener('change', (ev) => withBusy(sel, async () => {
      await api('/api/repos/update', 'POST', { repos: [sel.dataset.repo], decision: ev.target.value });
      toast(`Updated ${sel.dataset.repo}`);
    }));
  }
  for (const sel of tbody.querySelectorAll('.list-sel')) {
    sel.addEventListener('change', (ev) => withBusy(sel, async () => {
      await api('/api/repos/update', 'POST', { repos: [sel.dataset.repo], customList: ev.target.value, syncLists: true });
      toast(`List updated for ${sel.dataset.repo}`);
    }));
  }
  for (const btn of tbody.querySelectorAll('.install-one')) {
    btn.addEventListener('click', () => withBusy(btn, async () => {
      toast(`Installing ${btn.dataset.repo}…`);
      await api('/api/repos/install', 'POST', { repos: [btn.dataset.repo] });
      toast(`Done: ${btn.dataset.repo}`);
    }));
  }
  renderBulkBar();
}

function renderBulkBar() {
  $('bulkBar').hidden = SELECTED.size === 0;
  $('bulkCount').textContent = `${SELECTED.size} selected`;
}

function renderListsTab() {
  const grid = $('listsGrid');
  const lists = DATA.githubLists?.lists || [];
  if (!lists.length) {
    grid.innerHTML = `<div class="card"><h3>No GitHub Star Lists yet</h3><p class="muted">Click <strong>Sync All Lists to GitHub</strong> to create the 4 managed lists automatically.</p></div>`;
    return;
  }
  grid.innerHTML = lists.map((l) => `
    <div class="card">
      <h3><span>${escapeHtml(l.name)}</span><span class="badge ${l.isManaged ? 'ok' : 'ref'}">${l.isManaged ? 'Managed' : 'Custom'}</span></h3>
      <p class="muted">${escapeHtml(l.description || 'No description')}</p>
      <div><strong>${l.items.length}</strong> repo(s) ${l.isPrivate ? '· Private' : '· Public'}</div>
    </div>
  `).join('');
}

function renderPluginsTab() {
  const { core, bundles, plugins } = DATA.pluginsData;
  const byName = new Map(plugins.map((p) => [p.name, p]));
  const groups = [['core (Always On)', core, true], ...Object.entries(bundles).map(([k, arr]) => [k, arr, false])];
  $('bundlesGrid').innerHTML = groups.map(([bName, pNames, isCore]) => {
    const items = pNames.map((n) => {
      const p = byName.get(n);
      const checked = p?.enabled ? 'checked' : '';
      return `<div class="plugin-item"><span>${escapeHtml(n)} ${p?.version ? `<span class="muted">v${escapeHtml(p.version)}</span>` : ''}</span><input type="checkbox" class="plug-toggle" data-plugin="${escapeHtml(n)}" ${checked} ${p ? '' : 'disabled'} aria-label="Toggle ${escapeHtml(n)}" /></div>`;
    }).join('');
    const buttons = isCore ? '' : `<div class="row-gap"><button type="button" class="btn small bundle-btn" data-bundle="${escapeHtml(bName)}" data-enable="1">Enable All</button><button type="button" class="btn small bundle-btn" data-bundle="${escapeHtml(bName)}" data-enable="0">Disable All</button></div>`;
    return `<div class="card"><h3><span>${escapeHtml(bName)}</span><span class="badge ${isCore ? 'ok' : 'neutral'}">${pNames.length} plugin(s)</span></h3>${buttons}<div class="plugin-list">${items}</div></div>`;
  }).join('');
  for (const cb of $('bundlesGrid').querySelectorAll('.plug-toggle')) {
    cb.addEventListener('change', () => withBusy(cb, async () => {
      await api('/api/plugins/toggle', 'POST', { plugin: cb.dataset.plugin, enable: cb.checked });
      toast(`${cb.checked ? 'Enabled' : 'Disabled'} ${cb.dataset.plugin}`);
    }));
  }
  for (const b of $('bundlesGrid').querySelectorAll('.bundle-btn')) {
    b.addEventListener('click', () => withBusy(b, async () => {
      await api('/api/plugins/toggle', 'POST', { bundle: b.dataset.bundle, enable: b.dataset.enable === '1' });
      toast(`${b.dataset.enable === '1' ? 'Enabled' : 'Disabled'} bundle ${b.dataset.bundle}`);
    }));
  }
}

function renderSettingsTab() {
  $('settingChatId').value = DATA.state.chatId || '';
  $('settingGuidePath').value = DATA.state.guidePath || '';
  $('scheduleStateLabel').textContent = DATA.scheduleState || 'Not scheduled';
  $('settingScheduleEnabled').checked = DATA.scheduleState !== 'Not scheduled';
  $('lastScanLabel').textContent = DATA.state.lastScanUtc ? new Date(DATA.state.lastScanUtc).toLocaleString() : 'Never';
  $('lastSyncLabel').textContent = DATA.state.lastSyncUtc ? new Date(DATA.state.lastSyncUtc).toLocaleString() : 'Never';
}

function renderAll() {
  if (!DATA) return;
  renderFiltersAndDropdowns();
  renderStars();
  renderListsTab();
  renderPluginsTab();
  renderSettingsTab();
}

function switchTab(name) {
  ACTIVE_TAB = name;
  for (const b of document.querySelectorAll('.tab')) {
    const active = b.dataset.tab === name;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  }
  for (const id of ['stars', 'lists', 'plugins', 'settings']) $(`tab-${id}`).hidden = id !== name;
}

for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => switchTab(b.dataset.tab));
$('searchInput').addEventListener('input', renderStars);
$('listFilter').addEventListener('change', renderStars);
$('onlySkills').addEventListener('change', renderStars);
$('selectVisible').addEventListener('change', (ev) => {
  for (const [name] of getFilteredRows()) { if (ev.target.checked) SELECTED.add(name); else SELECTED.delete(name); }
  renderStars();
});
$('bulkClear').addEventListener('click', () => { SELECTED.clear(); $('selectVisible').checked = false; renderStars(); });
$('bulkInstall').addEventListener('click', () => withBusy($('bulkInstall'), async () => {
  const repos = [...SELECTED];
  toast(`Installing ${repos.length} repo(s)…`);
  await api('/api/repos/install', 'POST', { repos });
  SELECTED.clear();
  toast('Install finished.');
}));
$('bulkListSelect').addEventListener('change', (ev) => {
  if (!ev.target.value) return;
  const customList = ev.target.value === '__AUTO__' ? '' : ev.target.value;
  withBusy(ev.target, async () => {
    await api('/api/repos/update', 'POST', { repos: [...SELECTED], customList, syncLists: true });
    toast('Updated GitHub list assignment.');
    ev.target.value = '';
  });
});
for (const b of document.querySelectorAll('[data-bulk-decision]')) {
  b.addEventListener('click', () => withBusy(b, async () => {
    await api('/api/repos/update', 'POST', { repos: [...SELECTED], decision: b.dataset.bulkDecision, syncLists: true });
    SELECTED.clear();
    toast(`Updated selected to ${b.dataset.bulkDecision}.`);
  }));
}

$('btnScan').addEventListener('click', () => withBusy($('btnScan'), async () => {
  toast('Scanning GitHub stars…');
  await api('/api/scan', 'POST', {});
  toast('Scan & Star Lists sync complete.');
}));
$('btnSyncUpdates').addEventListener('click', () => withBusy($('btnSyncUpdates'), async () => {
  toast('Syncing approved updates…');
  await api('/api/sync', 'POST', { dryRun: false });
  toast('Sync complete.');
}));
for (const id of ['btnSyncLists', 'btnSyncListsTab']) {
  $(id).addEventListener('click', () => withBusy($(id), async () => {
    await api('/api/lists/sync', 'POST', { dryRun: false });
    toast('GitHub Star Lists synced.');
  }));
}
$('btnResetCore').addEventListener('click', () => withBusy($('btnResetCore'), async () => {
  await api('/api/plugins/toggle', 'POST', { resetCore: true });
  toast('Reset to Core plugins.');
}));
$('btnLoadChats').addEventListener('click', () => withBusy($('btnLoadChats'), async () => {
  const r = await api('/api/conversations');
  $('chatsOutput').hidden = false;
  $('chatsOutput').textContent = r.raw || 'No conversations found.';
}));
$('btnSaveSettings').addEventListener('click', () => withBusy($('btnSaveSettings'), async () => {
  await api('/api/settings', 'POST', {
    chatId: $('settingChatId').value,
    guidePath: $('settingGuidePath').value,
    scheduleEnabled: $('settingScheduleEnabled').checked,
    dailyAt: $('settingDailyAt').value || '09:30',
  });
  toast('Settings saved.');
}));
$('btnQuit').addEventListener('click', async () => {
  try { await api('/api/shutdown', 'POST', {}); } catch {}
  document.body.innerHTML = '<main style="text-align:center;padding:80px"><h1>AgyStars closed</h1><p class="muted">You can close this browser tab now.</p></main>';
});

const addDlg = $('addRepoDialog');
const listDlg = $('newListDialog');
$('btnOpenAdd').addEventListener('click', () => addDlg.showModal());
$('btnNewList').addEventListener('click', () => listDlg.showModal());

addDlg.addEventListener('close', () => {
  const val = addDlg.returnValue;
  addDlg.returnValue = '';
  if (val !== 'save') return;
  const repo = $('addRepoInput').value.trim();
  if (!repo) return;
  withBusy($('btnOpenAdd'), async () => {
    await api('/api/repos/add', 'POST', {
      repo,
      customList: $('addRepoList').value,
      starOnGitHub: $('addRepoStar').checked,
      installNow: $('addRepoInstall').checked,
    });
    $('addRepoInput').value = '';
    toast(`Added ${repo}`);
  });
});

listDlg.addEventListener('close', () => {
  const val = listDlg.returnValue;
  listDlg.returnValue = '';
  if (val !== 'create') return;
  const name = $('newListName').value.trim();
  if (!name) return;
  withBusy($('btnNewList'), async () => {
    await api('/api/lists/create', 'POST', {
      name,
      description: $('newListDesc').value.trim(),
      isPrivate: $('newListPrivate').checked,
    });
    $('newListName').value = '';
    $('newListDesc').value = '';
    toast(`Created list "${name}"`);
  });
});

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
    let downOutside = false;
    d.addEventListener('pointerdown', (e) => { downOutside = outside(e, d); });
    d.addEventListener('pointerup', (e) => { if (downOutside && outside(e, d)) d.close(); });
  }
}

api('/api/bootstrap').then((d) => { DATA = d; renderAll(); addLogs(['Connected to AgyStars local dashboard.']); }).catch((err) => toast(`Failed to load: ${err.message}`));
