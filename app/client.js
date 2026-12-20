const CSRF = document.querySelector('meta[name="agy-csrf"]')?.content || '';
let DATA = null;
let ACTIVE_TAB = 'stars';
let ACTIVE_STATUS = 'inbox';
let INITIALIZED = false;
let BUSY_COUNT = 0;
const SELECTED = new Set();
let LOG_LINES = [];

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isStarred(e) {
  return e.starredOnGitHub !== false;
}

function isSkillRepo(e) {
  return Boolean(e.isSkillOrPlugin || (e.detectedKinds || []).length);
}

function parseUtcSec(val) {
  if (!val) return 0;
  const s = String(val).trim();
  const mUs = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  const dt = mUs
    ? Date.UTC(Number(mUs[3]), Number(mUs[1]) - 1, Number(mUs[2]), Number(mUs[4]), Number(mUs[5]), Number(mUs[6]))
    : Date.parse(s);
  return Number.isNaN(dt) ? 0 : Math.floor(dt / 1000);
}

function isUpdateDue(e) {
  if (!e || !e.autoSync || e.installMethod === 'reference') return false;
  const pSec = parseUtcSec(e.pushedAt);
  const sSec = parseUtcSec(e.lastSyncedPushedAt);
  if (pSec && sSec) return pSec > sSec;
  if (!e.seeded && !sSec && pSec > 0) return true;
  return false;
}

function formatRelativeDate(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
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

function setBusy(delta) {
  BUSY_COUNT = Math.max(0, BUSY_COUNT + delta);
  const bar = $('busyBar');
  if (bar) bar.classList.toggle('active', BUSY_COUNT > 0);
}

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (method === 'POST') {
    opts.headers['Content-Type'] = 'application/json';
    opts.headers['X-AgyStars-Token'] = CSRF;
    opts.body = JSON.stringify(body || {});
  }
  setBusy(1);
  try {
    const res = await fetch(path, opts);
    const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (json.logs) addLogs(json.logs);
    if (json.bootstrap) { DATA = json.bootstrap; renderAll(); }
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  } finally {
    setBusy(-1);
  }
}

function withBusy(btn, fn) {
  if (btn) btn.disabled = true;
  return fn()
    .catch((err) => { toast(`Error: ${err.message}`); addLogs([`ERROR: ${err.message}`]); })
    .finally(() => { if (btn) btn.disabled = false; });
}

function getManagedAndCustomLists() {
  const managedSet = new Set(Object.keys(DATA?.managedLists || {}));
  const managed = [...managedSet];
  const customSet = new Set();
  for (const l of (DATA?.githubLists?.lists || [])) {
    if (!managedSet.has(l.name)) customSet.add(l.name);
  }
  for (const r of Object.values(DATA?.state?.repos || {})) {
    if (r.customList && !managedSet.has(r.customList)) customSet.add(r.customList);
  }
  const custom = [...customSet].sort((a, b) => a.localeCompare(b));
  return { managed, custom };
}

function buildListOptionsHtml({ includePlaceholder = '', autoValue = '', autoLabel = '', selected = '' } = {}) {
  const { managed, custom } = getManagedAndCustomLists();
  const parts = [];
  if (includePlaceholder) parts.push(`<option value="">${escapeHtml(includePlaceholder)}</option>`);
  if (autoLabel) {
    parts.push(`<optgroup label="Automatic"><option value="${escapeHtml(autoValue)}" ${selected === autoValue ? 'selected' : ''}>${escapeHtml(autoLabel)}</option></optgroup>`);
  }
  if (managed.length) {
    parts.push(`<optgroup label="Antigravity Lists">${managed.map((n) => `<option value="${escapeHtml(n)}" ${selected === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}</optgroup>`);
  }
  if (custom.length) {
    parts.push(`<optgroup label="Your Custom Lists">${custom.map((n) => `<option value="${escapeHtml(n)}" ${selected === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}</optgroup>`);
  }
  return parts.join('');
}

function effectiveList(entry) {
  if (entry.customList) return entry.customList;
  if (entry.decision === 'skipped') return 'Antigravity - Skipped';
  if (entry.decision === 'reference') return 'Antigravity - Reference';
  if (entry.decision === 'approved' || entry.installedInAgy) return 'Antigravity - Installed';
  return isSkillRepo(entry) ? 'Antigravity - Skills Inbox' : 'Antigravity - Reference';
}

function isApprovedOrInstalled(e) {
  return e.decision === 'approved' || (Boolean(e.installedInAgy) && e.decision !== 'skipped' && e.decision !== 'reference');
}

function applyStatusSelection(statusId) {
  ACTIVE_STATUS = statusId;
  $('listFilter').value = '';
  if (statusId === 'inbox') {
    $('onlySkills').checked = true;
  } else if (statusId === 'all' || statusId === 'reference' || statusId === 'skipped' || statusId === 'local' || statusId === 'updates' || statusId === 'approved') {
    $('onlySkills').checked = false;
  }
  renderFiltersAndDropdowns();
  renderStars();
}

function getFilteredRows() {
  const repos = Object.entries(DATA?.state?.repos || {});
  const q = $('searchInput').value.trim().toLowerCase();
  const listF = $('listFilter').value;
  const onlySkills = $('onlySkills').checked;
  const sortMode = $('sortSelect').value || 'name';

  const filtered = repos.filter(([name, e]) => {
    const skill = isSkillRepo(e);
    if (ACTIVE_STATUS === 'all' && !isStarred(e)) return false;
    if (ACTIVE_STATUS === 'local' && isStarred(e)) return false;
    if (ACTIVE_STATUS === 'updates' && !isUpdateDue(e)) return false;
    if (ACTIVE_STATUS === 'inbox' && e.decision !== 'pending') return false;
    if (ACTIVE_STATUS === 'approved' && !isApprovedOrInstalled(e)) return false;
    if (ACTIVE_STATUS === 'skipped' && e.decision !== 'skipped') return false;
    if (ACTIVE_STATUS === 'reference' && e.decision !== 'reference') return false;
    if (onlySkills && !skill && !e.installedInAgy) return false;
    if (listF && effectiveList(e) !== listF) return false;
    if (q) {
      const hay = `${name} ${e.description} ${(e.detectedKinds || []).join(' ')} ${e.installedInAgy} ${e.customList || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const [nA, eA] = a;
    const [nB, eB] = b;
    if (sortMode === 'updated') {
      const tA = eA.pushedAt ? Date.parse(eA.pushedAt) : 0;
      const tB = eB.pushedAt ? Date.parse(eB.pushedAt) : 0;
      if (tA !== tB) return tB - tA;
    } else if (sortMode === 'skills') {
      const sA = (isUpdateDue(eA) ? 4 : 0) + (eA.decision === 'pending' ? 2 : 0) + (isSkillRepo(eA) ? 1 : 0);
      const sB = (isUpdateDue(eB) ? 4 : 0) + (eB.decision === 'pending' ? 2 : 0) + (isSkillRepo(eB) ? 1 : 0);
      if (sA !== sB) return sB - sA;
    } else if (sortMode === 'installed') {
      const iA = eA.installedInAgy ? 1 : 0;
      const iB = eB.installedInAgy ? 1 : 0;
      if (iA !== iB) return iB - iA;
    }
    return nA.localeCompare(nB);
  });
  return filtered;
}

function renderStatsAndCounts() {
  const entries = Object.values(DATA.state.repos || {});
  const counts = {
    starred: entries.filter((e) => isStarred(e)).length,
    local: entries.filter((e) => !isStarred(e)).length,
    inbox: entries.filter((e) => e.decision === 'pending' && isSkillRepo(e)).length,
    approved: entries.filter((e) => isApprovedOrInstalled(e)).length,
    updates: entries.filter((e) => isUpdateDue(e)).length,
    skipped: entries.filter((e) => e.decision === 'skipped').length,
    reference: entries.filter((e) => e.decision === 'reference').length,
  };
  const tiles = [
    ['all', counts.starred, 'GitHub Stars'],
    ['inbox', counts.inbox, 'Skills Inbox'],
    ['approved', counts.approved, 'Approved & Installed'],
    ['updates', counts.updates, 'Updates Due'],
  ];
  if (counts.local > 0) tiles.push(['local', counts.local, 'Local Only (not starred)']);

  $('statsStrip').innerHTML = tiles.map(([id, num, label]) =>
    `<button type="button" class="stat-tile ${ACTIVE_STATUS === id ? 'active' : ''}" data-status="${id}"><div class="stat-value">${num}</div><div class="stat-label">${escapeHtml(label)}</div></button>`
  ).join('');
  for (const b of $('statsStrip').querySelectorAll('button')) {
    b.addEventListener('click', () => applyStatusSelection(b.dataset.status));
  }
  return counts;
}

function renderFiltersAndDropdowns() {
  const counts = renderStatsAndCounts();
  const pills = [
    ['inbox', `Skills Inbox (${counts.inbox})`],
    ['approved', `Approved & Installed (${counts.approved})`],
    ['skipped', `Skipped (${counts.skipped})`],
    ['reference', `Reference (${counts.reference})`],
    ['all', `All GitHub Stars (${counts.starred})`],
  ];
  if (counts.local > 0) pills.push(['local', `Local Only (${counts.local})`]);
  if (counts.updates > 0) pills.push(['updates', `Updates Due (${counts.updates})`]);

  $('filterPills').innerHTML = pills.map(([id, label]) =>
    `<button type="button" class="pill ${ACTIVE_STATUS === id ? 'active' : ''}" data-status="${id}">${escapeHtml(label)}</button>`
  ).join('');
  for (const b of $('filterPills').querySelectorAll('button')) {
    b.addEventListener('click', () => applyStatusSelection(b.dataset.status));
  }

  const prevFilter = $('listFilter').value;
  $('listFilter').innerHTML = buildListOptionsHtml({ includePlaceholder: 'All lists' });
  $('listFilter').value = prevFilter;
  $('bulkListSelect').innerHTML = buildListOptionsHtml({
    includePlaceholder: 'Assign to GitHub List…',
    autoValue: '__AUTO__',
    autoLabel: 'Auto (by status)',
  });
  $('addRepoList').innerHTML = buildListOptionsHtml({
    includePlaceholder: 'Auto (based on status)',
  });
  $('scopeBanner').hidden = !DATA.githubLists?.scopeRequired;
}

function syncSelectVisibleCheckbox(rows) {
  const sv = $('selectVisible');
  if (!rows.length) {
    sv.checked = false;
    sv.indeterminate = false;
    return;
  }
  const checkedVisible = rows.filter(([name]) => SELECTED.has(name)).length;
  sv.checked = checkedVisible === rows.length;
  sv.indeterminate = checkedVisible > 0 && checkedVisible < rows.length;
}

function renderStars() {
  for (const k of [...SELECTED]) {
    if (!Object.prototype.hasOwnProperty.call(DATA?.state?.repos || {}, k)) SELECTED.delete(k);
  }
  const rows = getFilteredRows();
  const totalInState = Object.keys(DATA?.state?.repos || {}).length;
  const meta = $('resultsMeta');
  if (meta) meta.textContent = `Showing ${rows.length} of ${totalInState}`;
  const clearBtn = $('btnClearFilters');
  if (clearBtn) {
    clearBtn.hidden = !($('searchInput').value.trim() || $('listFilter').value || $('onlySkills').checked);
  }

  const tbody = $('starsBody');
  tbody.innerHTML = '';
  $('emptyState').hidden = rows.length > 0;

  for (const [name, e] of rows) {
    const tr = document.createElement('tr');
    const selected = SELECTED.has(name);
    if (selected) tr.classList.add('is-selected');

    const inAgyBadge = e.installedInAgy
      ? `<span class="badge ok">${escapeHtml(e.installedInAgy)}</span>`
      : `<span class="badge neutral">Not installed</span>`;
    const updateBadge = isUpdateDue(e) ? `<span class="badge warn">Update available</span>` : '';
    const notStarredBadge = !isStarred(e)
      ? `<span class="badge warn">Not starred</span> <button type="button" class="btn tiny star-one" data-repo="${escapeHtml(name)}">★ Star</button>`
      : '';
    const markers = (e.detectedKinds || []).map((m) => `<span class="badge ref">${escapeHtml(m)}</span>`).join('');
    const rel = formatRelativeDate(e.pushedAt);
    const relHtml = rel ? `<span class="meta-date">Updated ${escapeHtml(rel)}</span>` : '';
    const listOpts = buildListOptionsHtml({ autoValue: '', autoLabel: 'Auto (by status)', selected: e.customList || '' });

    const due = isUpdateDue(e);
    const btnLabel = !e.installedInAgy ? 'Install' : (due ? 'Update' : 'Reinstall');
    const btnClass = (!e.installedInAgy || due) ? 'primary' : '';
    const btnTitle = (!e.installedInAgy || due) ? '' : 'Already up to date — click to reinstall';

    tr.innerHTML = `
      <td class="col-check"><input type="checkbox" class="row-check" data-repo="${escapeHtml(name)}" ${selected ? 'checked' : ''} aria-label="Select ${escapeHtml(name)}" /></td>
      <td>
        <div class="repo-head">
          <a class="repo-link" href="${escapeHtml(e.htmlUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a>
          ${updateBadge}
          ${notStarredBadge}
        </div>
        <div class="repo-desc">${escapeHtml(e.description || 'No description')}</div>
        <div class="marker-row">${markers}${relHtml}</div>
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
        <button type="button" class="btn small ${btnClass} install-one" data-repo="${escapeHtml(name)}" title="${escapeHtml(btnTitle)}">${btnLabel}</button>
      </td>`;
    tbody.appendChild(tr);
  }

  for (const cb of tbody.querySelectorAll('.row-check')) {
    cb.addEventListener('change', () => {
      if (cb.checked) SELECTED.add(cb.dataset.repo); else SELECTED.delete(cb.dataset.repo);
      cb.closest('tr')?.classList.toggle('is-selected', cb.checked);
      syncSelectVisibleCheckbox(rows);
      renderBulkBar();
    });
  }
  for (const sel of tbody.querySelectorAll('.decision-sel')) {
    sel.addEventListener('change', (ev) => withBusy(sel, async () => {
      await api('/api/repos/update', 'POST', { repos: [sel.dataset.repo], decision: ev.target.value, syncLists: true });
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
      const orig = btn.textContent;
      btn.textContent = orig === 'Install' ? 'Installing…' : 'Updating…';
      try {
        toast(`${orig === 'Install' ? 'Installing' : 'Updating'} ${btn.dataset.repo}…`);
        const r = await api('/api/repos/install', 'POST', { repos: [btn.dataset.repo] });
        if (r.failed && r.failed.length > 0) {
          $('logDrawer').open = true;
          toast(`Failed: ${btn.dataset.repo} — check Activity Log`);
        } else {
          toast(`Updated: ${btn.dataset.repo}`);
        }
      } catch (err) {
        $('logDrawer').open = true;
        throw err;
      } finally {
        btn.textContent = orig;
      }
    }));
  }
  for (const btn of tbody.querySelectorAll('.star-one')) {
    btn.addEventListener('click', () => withBusy(btn, async () => {
      await api('/api/repos/star', 'POST', { repo: btn.dataset.repo, star: true });
      toast(`Starred ${btn.dataset.repo} on GitHub`);
    }));
  }
  syncSelectVisibleCheckbox(rows);
  renderBulkBar();
}

function renderBulkBar() {
  $('bulkBar').hidden = SELECTED.size === 0;
  $('bulkCount').textContent = `${SELECTED.size} selected`;
}

function jumpToList(listName) {
  ACTIVE_STATUS = 'all';
  $('onlySkills').checked = false;
  switchTab('stars');
  renderFiltersAndDropdowns();
  $('listFilter').value = listName;
  renderStars();
}

function renderListsTab() {
  const grid = $('listsGrid');
  const lists = DATA.githubLists?.lists || [];
  if (!lists.length) {
    grid.innerHTML = `<div class="card"><h3>No GitHub Star Lists yet</h3><p class="muted">Click <strong>Sync All Lists to GitHub</strong> to create the 4 managed lists automatically.</p></div>`;
    return;
  }
  grid.innerHTML = lists.map((l) => `
    <div class="card list-card" data-list-name="${escapeHtml(l.name)}">
      <h3><span>${escapeHtml(l.name)}</span><span class="badge ${l.isManaged ? 'ok' : 'ref'}">${l.isManaged ? 'Managed' : 'Custom'}</span></h3>
      <p class="muted">${escapeHtml(l.description || 'No description')}</p>
      <div><strong>${l.items.length}</strong> repo(s) ${l.isPrivate ? '· Private' : '· Public'}</div>
      <div class="card-actions">
        <button type="button" class="btn small list-view" data-list-name="${escapeHtml(l.name)}">View repos →</button>
        <span class="spacer"></span>
        ${l.isManaged ? '' : `<button type="button" class="btn small list-edit" data-list-id="${escapeHtml(l.id)}">Edit</button><button type="button" class="btn small danger list-del" data-list-id="${escapeHtml(l.id)}" data-list-name="${escapeHtml(l.name)}">Delete</button>`}
      </div>
    </div>
  `).join('');

  for (const card of grid.querySelectorAll('.list-card')) {
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      jumpToList(card.dataset.listName);
    });
  }
  for (const btn of grid.querySelectorAll('.list-view')) {
    btn.addEventListener('click', () => jumpToList(btn.dataset.listName));
  }
  for (const btn of grid.querySelectorAll('.list-edit')) {
    btn.addEventListener('click', () => {
      const target = lists.find((x) => x.id === btn.dataset.listId);
      if (!target) return;
      $('editListId').value = target.id;
      $('editListOldName').value = target.name;
      $('editListName').value = target.name;
      $('editListDesc').value = target.description || '';
      $('editListPrivate').checked = Boolean(target.isPrivate);
      $('editListDialog').showModal();
    });
  }
  for (const btn of grid.querySelectorAll('.list-del')) {
    btn.addEventListener('click', () => {
      const lName = btn.dataset.listName;
      if (!confirm(`Delete GitHub Star List "${lName}"? Your starred repos will remain starred.`)) return;
      withBusy(btn, async () => {
        await api('/api/lists/delete', 'POST', { listId: btn.dataset.listId, name: lName });
        toast(`Deleted list "${lName}"`);
      });
    });
  }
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
  if (!INITIALIZED) {
    INITIALIZED = true;
    const inboxCount = Object.values(DATA.state.repos || {}).filter((e) => e.decision === 'pending' && isSkillRepo(e)).length;
    if (inboxCount === 0) {
      ACTIVE_STATUS = 'approved';
      $('onlySkills').checked = false;
    } else {
      ACTIVE_STATUS = 'inbox';
      $('onlySkills').checked = true;
    }
  }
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
$('listFilter').addEventListener('change', () => {
  if ($('listFilter').value) {
    ACTIVE_STATUS = 'all';
    $('onlySkills').checked = false;
    renderFiltersAndDropdowns();
  }
  renderStars();
});
$('sortSelect').addEventListener('change', renderStars);
$('onlySkills').addEventListener('change', renderStars);
$('btnClearFilters').addEventListener('click', () => {
  $('searchInput').value = '';
  $('listFilter').value = '';
  $('onlySkills').checked = false;
  renderStars();
});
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
  const r = await api('/api/sync', 'POST', { dryRun: false });
  if (r.failed && r.failed.length > 0) {
    $('logDrawer').open = true;
    toast(`Sync finished: ${r.updated?.length || 0} updated, ${r.failed.length} failed — check Activity Log`);
  } else {
    toast(`Sync complete: ${r.updated?.length || 0} updated.`);
  }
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
const editListDlg = $('editListDialog');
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

editListDlg.addEventListener('close', () => {
  const val = editListDlg.returnValue;
  editListDlg.returnValue = '';
  if (val !== 'save') return;
  const listId = $('editListId').value;
  const oldName = $('editListOldName').value;
  const name = $('editListName').value.trim();
  if (!listId || !name) return;
  withBusy($('btnNewList'), async () => {
    await api('/api/lists/update', 'POST', {
      listId,
      oldName,
      name,
      description: $('editListDesc').value.trim(),
      isPrivate: $('editListPrivate').checked,
    });
    toast(`Updated list "${name}"`);
  });
});

document.addEventListener('keydown', (ev) => {
  if (document.querySelector('dialog[open]')) return;
  const tag = (ev.target?.tagName || '').toLowerCase();
  if (ev.key === '/' && tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
    ev.preventDefault();
    if (ACTIVE_TAB !== 'stars') switchTab('stars');
    $('searchInput').focus();
  } else if (ev.key === 'Escape' && SELECTED.size > 0) {
    SELECTED.clear();
    renderStars();
  }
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
