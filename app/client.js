const CSRF = document.querySelector('meta[name="agy-csrf"]')?.content || '';
let DATA = null;
let ACTIVE_TAB = 'stars';
let ACTIVE_VIEW = { type: 'smart', id: 'all' };
let SKILL_FILTER = 'all';
let BUSY_COUNT = 0;
let PREVIEW_REPO = '';
let BUNDLE_DIALOG_MODE = 'bundle';
let BUNDLE_SELECTED = new Set();
const SELECTED = new Set();
let LOG_LINES = [];

const $ = (id) => document.getElementById(id);

const ICONS = {
  star: '<path d="M12 2.5 14.9 8.4l6.5.9-4.7 4.6 1.1 6.5L12 17.3l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

function icon(name, cls = 'ico') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isStarred(e) { return e.starredOnGitHub !== false; }
function isSkillRepo(e) { return Boolean(e.isSkillOrPlugin || (e.detectedKinds || []).length); }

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
  return Boolean(!e.seeded && !sSec && pSec > 0);
}

function formatStars(n) {
  const num = Number(n || 0);
  if (!num) return '';
  if (num >= 1000) return `${(num / 1000).toFixed(num >= 10000 ? 0 : 1)}k`;
  return String(num);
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

function renderSafeMarkdown(raw) {
  const text = String(raw || '');
  const codeBlocks = [];
  let work = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeHtml(code)}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });
  const lines = work.split(/\r?\n/);
  const out = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  const inlineFmt = (line) => {
    let s = escapeHtml(line);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  };
  for (const line of lines) {
    const mBlock = line.trim().match(/^@@CODEBLOCK_(\d+)@@$/);
    if (mBlock) { closeList(); out.push(codeBlocks[Number(mBlock[1])]); continue; }
    if (/^###\s+/.test(line)) { closeList(); out.push(`<h3>${inlineFmt(line.replace(/^###\s+/, ''))}</h3>`); continue; }
    if (/^##\s+/.test(line)) { closeList(); out.push(`<h2>${inlineFmt(line.replace(/^##\s+/, ''))}</h2>`); continue; }
    if (/^#\s+/.test(line)) { closeList(); out.push(`<h1>${inlineFmt(line.replace(/^#\s+/, ''))}</h1>`); continue; }
    if (/^\s*[-*]\s+/.test(line)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inlineFmt(line.replace(/^\s*[-*]\s+/, ''))}</li>`);
      continue;
    }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    out.push(`<p>${inlineFmt(line)}</p>`);
  }
  closeList();
  return out.join('\n');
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

function buildListMembershipMap() {
  const map = new Map();
  for (const l of (DATA?.githubLists?.lists || [])) {
    for (const rn of (l.items || [])) {
      const low = rn.toLowerCase();
      if (!map.has(low)) map.set(low, []);
      map.get(low).push(l.name);
    }
  }
  return map;
}

function getRepoLists(name, e, membership) {
  if (membership) return membership.get(name.toLowerCase()) || e.githubLists || [];
  return e.githubLists || [];
}

function getFilteredRows() {
  const repos = Object.entries(DATA?.state?.repos || {});
  const membership = buildListMembershipMap();
  const q = $('searchInput').value.trim().toLowerCase();
  const sortMode = $('sortSelect').value || 'starred_desc';

  const rows = repos.filter(([name, e]) => {
    const lists = getRepoLists(name, e, membership);
    if (ACTIVE_VIEW.type === 'smart') {
      if (ACTIVE_VIEW.id === 'all' && !isStarred(e)) return false;
      if (ACTIVE_VIEW.id === 'unlisted' && (!isStarred(e) || lists.length > 0)) return false;
      if (ACTIVE_VIEW.id === 'installed' && !e.installedInAgy) return false;
      if (ACTIVE_VIEW.id === 'updates' && !isUpdateDue(e)) return false;
      if (ACTIVE_VIEW.id === 'local' && isStarred(e)) return false;
    } else if (ACTIVE_VIEW.type === 'list') {
      if (!lists.includes(ACTIVE_VIEW.name)) return false;
    }
    const skill = isSkillRepo(e);
    if (SKILL_FILTER === 'skills' && !skill && !e.installedInAgy) return false;
    if (SKILL_FILTER === 'other' && (skill || e.installedInAgy)) return false;
    if (q) {
      const hay = `${name} ${e.description} ${e.language || ''} ${(e.detectedKinds || []).join(' ')} ${e.installedInAgy} ${lists.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  rows.sort((a, b) => {
    const [nA, eA] = a;
    const [nB, eB] = b;
    if (sortMode === 'starred_desc') {
      const d = parseUtcSec(eB.starredAt) - parseUtcSec(eA.starredAt);
      if (d !== 0) return d;
    } else if (sortMode === 'starred_asc') {
      const d = (parseUtcSec(eA.starredAt) || Infinity) - (parseUtcSec(eB.starredAt) || Infinity);
      if (d !== 0) return d;
    } else if (sortMode === 'stars_desc') {
      const d = Number(eB.stargazerCount || 0) - Number(eA.stargazerCount || 0);
      if (d !== 0) return d;
    } else if (sortMode === 'updated_desc') {
      const d = parseUtcSec(eB.pushedAt) - parseUtcSec(eA.pushedAt);
      if (d !== 0) return d;
    }
    return nA.localeCompare(nB);
  });
  return rows;
}

function renderSidebarAndHeader() {
  const entries = Object.entries(DATA?.state?.repos || {});
  const membership = buildListMembershipMap();
  const starred = entries.filter(([, e]) => isStarred(e)).length;
  const unlisted = entries.filter(([n, e]) => isStarred(e) && getRepoLists(n, e, membership).length === 0).length;
  const installed = entries.filter(([, e]) => Boolean(e.installedInAgy)).length;
  const updates = entries.filter(([, e]) => isUpdateDue(e)).length;
  const localOnly = entries.filter(([, e]) => !isStarred(e)).length;

  $('tabStarsCount').textContent = String(starred);
  const plugins = DATA?.pluginsData?.plugins || [];
  const enabledCount = plugins.filter((p) => p.enabled).length;
  $('tabPluginsCount').textContent = `${enabledCount}/${plugins.length}`;

  const updBtn = $('btnUpdateAll');
  updBtn.hidden = updates === 0;
  updBtn.textContent = `Update ${updates} due`;

  const smartItems = [
    ['all', 'All GitHub stars', starred, 'star'],
    ['unlisted', 'Unlisted', unlisted, 'inbox'],
    ['installed', 'Installed', installed, 'layers'],
    ['updates', 'Updates due', updates, 'refresh'],
  ];
  if (localOnly > 0) smartItems.push(['local', 'Local only', localOnly, 'folder']);

  $('smartViews').innerHTML = smartItems.map(([id, label, count, ico]) => {
    const active = ACTIVE_VIEW.type === 'smart' && ACTIVE_VIEW.id === id;
    return `<button type="button" class="nav-item ${active ? 'active' : ''}" data-smart="${id}">${icon(ico, 'ico')}<span class="nav-label">${escapeHtml(label)}</span><span class="nav-count">${count}</span></button>`;
  }).join('');
  for (const b of $('smartViews').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      ACTIVE_VIEW = { type: 'smart', id: b.dataset.smart };
      renderSidebarAndHeader();
      renderStars();
    });
  }

  const lists = DATA?.githubLists?.lists || [];
  if (!lists.length) {
    $('githubListsNav').innerHTML = `<p class="muted" style="padding:4px 8px">No lists yet</p>`;
  } else {
    $('githubListsNav').innerHTML = lists.map((l) => {
      const active = ACTIVE_VIEW.type === 'list' && ACTIVE_VIEW.name === l.name;
      const actions = l.isManaged ? '' : `<span class="nav-actions"><button type="button" class="icon-btn list-edit" data-list-id="${escapeHtml(l.id)}" title="Edit list" aria-label="Edit ${escapeHtml(l.name)}">${icon('edit', 'ico-sm')}</button><button type="button" class="icon-btn danger list-del" data-list-id="${escapeHtml(l.id)}" data-list-name="${escapeHtml(l.name)}" title="Delete list" aria-label="Delete ${escapeHtml(l.name)}">${icon('trash', 'ico-sm')}</button></span>`;
      return `<div class="nav-row"><button type="button" class="nav-item ${active ? 'active' : ''}" data-list-name="${escapeHtml(l.name)}">${icon('list', 'ico')}<span class="nav-label">${escapeHtml(l.name)}</span><span class="nav-count">${l.items.length}</span></button>${actions}</div>`;
    }).join('');
    for (const b of $('githubListsNav').querySelectorAll('.nav-item')) {
      b.addEventListener('click', () => {
        ACTIVE_VIEW = { type: 'list', name: b.dataset.listName };
        renderSidebarAndHeader();
        renderStars();
      });
    }
    for (const b of $('githubListsNav').querySelectorAll('.list-edit')) {
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const target = lists.find((x) => x.id === b.dataset.listId);
        if (!target) return;
        $('editListId').value = target.id;
        $('editListOldName').value = target.name;
        $('editListName').value = target.name;
        $('editListDesc').value = target.description || '';
        $('editListPrivate').checked = Boolean(target.isPrivate);
        $('editListDialog').showModal();
      });
    }
    for (const b of $('githubListsNav').querySelectorAll('.list-del')) {
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const lName = b.dataset.listName;
        if (!confirm(`Delete GitHub Star List "${lName}"? Your repos will stay starred.`)) return;
        withBusy(b, async () => {
          await api('/api/lists/delete', 'POST', { listId: b.dataset.listId, name: lName });
          if (ACTIVE_VIEW.type === 'list' && ACTIVE_VIEW.name === lName) ACTIVE_VIEW = { type: 'smart', id: 'all' };
          toast(`Deleted list "${lName}"`);
        });
      });
    }
  }

  const listOpts = lists.map((l) => `<option value="${escapeHtml(l.name)}">${escapeHtml(l.name)}</option>`).join('');
  $('bulkListSelect').innerHTML = `<option value="">Add to GitHub list</option>${listOpts}`;
  $('addRepoList').innerHTML = `<option value="">None (leave unlisted)</option>${listOpts}`;
  $('scopeBanner').hidden = !DATA?.githubLists?.scopeRequired;
  const env = DATA?.env || {};
  const envIssues = [];
  if (env.hasGitHubAuth === false) envIssues.push('GitHub CLI is not signed in — run <code>gh auth login</code> or set <code>GITHUB_TOKEN</code>');
  if (env.hasAgyCli === false) envIssues.push('Antigravity CLI (<code>agy</code>) was not found on PATH');
  $('envBanner').hidden = envIssues.length === 0;
  if (envIssues.length) $('envBanner').innerHTML = envIssues.join(' · ');

  const titleMap = {
    all: ['All GitHub stars', 'Read-only scan of your starred repositories'],
    unlisted: ['Unlisted', 'Stars not inside any GitHub Star List yet'],
    installed: ['Installed', 'Plugins and skills detected on this PC'],
    updates: ['Updates due', 'Approved plugins and skills with newer commits'],
    local: ['Local only', 'Installed locally without a GitHub star'],
  };
  if (ACTIVE_VIEW.type === 'smart') {
    const [t, s] = titleMap[ACTIVE_VIEW.id] || ['Stars', ''];
    $('activeViewTitle').textContent = t;
    $('activeViewSub').textContent = s;
  } else {
    const lObj = lists.find((x) => x.name === ACTIVE_VIEW.name);
    $('activeViewTitle').textContent = ACTIVE_VIEW.name;
    $('activeViewSub').textContent = lObj?.description || 'GitHub Star List';
  }
}

function renderViewBreakdown(membership) {
  const wrap = $('viewBreakdown');
  if (!wrap) return;
  const allEntries = Object.entries(DATA?.state?.repos || {});
  const inView = allEntries.filter(([name, e]) => {
    const lists = getRepoLists(name, e, membership);
    if (ACTIVE_VIEW.type === 'smart') {
      if (ACTIVE_VIEW.id === 'all') return isStarred(e);
      if (ACTIVE_VIEW.id === 'unlisted') return isStarred(e) && lists.length === 0;
      if (ACTIVE_VIEW.id === 'installed') return Boolean(e.installedInAgy);
      if (ACTIVE_VIEW.id === 'updates') return isUpdateDue(e);
      if (ACTIVE_VIEW.id === 'local') return !isStarred(e);
    }
    if (ACTIVE_VIEW.type === 'list') return lists.includes(ACTIVE_VIEW.name);
    return true;
  });
  if (!inView.length) { wrap.hidden = true; return; }
  wrap.hidden = false;
  let dueCount = 0;
  let instCount = 0;
  let skillCount = 0;
  let otherCount = 0;
  for (const [, e] of inView) {
    if (isUpdateDue(e)) dueCount++;
    else if (e.installedInAgy) instCount++;
    else if (isSkillRepo(e)) skillCount++;
    else otherCount++;
  }
  const segs = [
    ['seg-installed', 'ok', instCount, 'installed'],
    ['seg-due', 'warn', dueCount, 'updates due'],
    ['seg-skill', 'skill', skillCount, 'skills'],
    ['seg-other', 'neutral', otherCount, 'other'],
  ].filter(([, , n]) => n > 0);
  $('breakdownBar').innerHTML = segs.map(([cls, , n, label]) =>
    `<span class="${cls}" style="flex:${n} 1 0" title="${n} ${label}"></span>`
  ).join('');
  $('breakdownLegend').innerHTML = segs.map(([, dotCls, n, label]) =>
    `<span class="legend-item"><span class="dot ${dotCls}"></span><span class="mono">${n}</span> ${label}</span>`
  ).join('');
}

function syncSelectVisibleCheckbox(rows) {
  const sv = $('selectVisible');
  if (!rows.length) { sv.checked = false; sv.indeterminate = false; return; }
  const checkedVisible = rows.filter(([name]) => SELECTED.has(name)).length;
  sv.checked = checkedVisible === rows.length;
  sv.indeterminate = checkedVisible > 0 && checkedVisible < rows.length;
}

function renderStars() {
  for (const k of [...SELECTED]) {
    if (!Object.prototype.hasOwnProperty.call(DATA?.state?.repos || {}, k)) SELECTED.delete(k);
  }
  const totalRepos = Object.keys(DATA?.state?.repos || {}).length;
  const rows = getFilteredRows();
  const membership = buildListMembershipMap();
  renderViewBreakdown(membership);
  $('resultsMeta').textContent = `${rows.length} shown`;
  $('btnClearFilters').hidden = !($('searchInput').value.trim() || SKILL_FILTER !== 'all');

  const tableWrap = document.querySelector('.table-wrapper');
  const welcome = $('welcomeState');
  if (totalRepos === 0) {
    if (welcome) welcome.hidden = false;
    if (tableWrap) tableWrap.hidden = true;
    $('emptyState').hidden = true;
    renderBulkBar();
    return;
  }
  if (welcome) welcome.hidden = true;
  if (tableWrap) tableWrap.hidden = false;

  const tbody = $('starsBody');
  tbody.innerHTML = '';
  $('emptyState').hidden = rows.length > 0;

  for (const [name, e] of rows) {
    const tr = document.createElement('tr');
    const selected = SELECTED.has(name);
    if (selected) tr.classList.add('is-selected');
    const due = isUpdateDue(e);
    const lists = getRepoLists(name, e, membership);

    const starMeta = e.stargazerCount ? `<span class="meta-item mono">${icon('star', 'ico-sm')}${escapeHtml(formatStars(e.stargazerCount))}</span>` : '';
    const langMeta = e.language ? `<span class="meta-item">${escapeHtml(e.language)}</span>` : '';
    const starredRel = formatRelativeDate(e.starredAt);
    const updatedRel = formatRelativeDate(e.pushedAt);
    const markers = (e.detectedKinds || []).slice(0, 3).map((m) => `<span class="tag">${escapeHtml(m)}</span>`).join('');
    const listTags = lists.slice(0, 2).map((ln) => `<span class="tag-list">${escapeHtml(ln)}</span>`).join('');
    const extraLists = lists.length > 2 ? `<span class="tag-list mono">+${lists.length - 2}</span>` : '';
    const notStarredHtml = !isStarred(e)
      ? `<span class="tag-warn">Not starred</span> <button type="button" class="btn tiny star-one" data-repo="${escapeHtml(name)}">Star</button>`
      : '';
    const statusDot = due ? 'warn' : (e.installedInAgy ? 'ok' : (isSkillRepo(e) ? 'skill' : 'neutral'));
    const statusLabel = due ? `${e.installedInAgy || 'Approved'} (due)` : (e.installedInAgy || 'Not installed');
    const statusHtml = `<span class="status-cell"><span class="dot ${statusDot}"></span><span class="${e.installedInAgy ? 'mono' : ''}">${escapeHtml(statusLabel)}</span></span>`;

    const primaryLabel = !e.installedInAgy ? 'Install' : (due ? 'Update' : 'Reinstall');
    const primaryClass = (!e.installedInAgy || due) ? 'primary' : '';
    const uninstallBtn = e.installedInAgy
      ? `<button type="button" class="icon-btn danger uninstall-one" data-repo="${escapeHtml(name)}" title="Uninstall from Antigravity" aria-label="Uninstall ${escapeHtml(name)}">${icon('trash', 'ico-sm')}</button>`
      : '';

    tr.innerHTML = `
      <td class="col-check"><input type="checkbox" class="row-check" data-repo="${escapeHtml(name)}" ${selected ? 'checked' : ''} aria-label="Select ${escapeHtml(name)}" /></td>
      <td>
        <div class="repo-head">
          <button type="button" class="repo-btn preview-one" data-repo="${escapeHtml(name)}">${escapeHtml(name)}</button>
          <a class="ext-link" href="${escapeHtml(e.htmlUrl)}" target="_blank" rel="noopener noreferrer" title="Open on GitHub" aria-label="Open ${escapeHtml(name)} on GitHub">${icon('external', 'ico-sm')}</a>
          ${notStarredHtml}
        </div>
        <div class="repo-desc">${escapeHtml(e.description || 'No description')}</div>
        <div class="meta-row">
          ${starMeta}${langMeta}${markers}${listTags}${extraLists}
          ${starredRel ? `<span>Starred ${escapeHtml(starredRel)}</span>` : ''}
          ${updatedRel ? `<span>Updated ${escapeHtml(updatedRel)}</span>` : ''}
        </div>
      </td>
      <td class="col-status">${statusHtml}</td>
      <td class="col-actions">
        <div class="row-actions">
          <button type="button" class="btn small ${primaryClass} install-one" data-repo="${escapeHtml(name)}">${primaryLabel}</button>
          <button type="button" class="icon-btn preview-one" data-repo="${escapeHtml(name)}" title="Preview SKILL.md / README.md" aria-label="Preview ${escapeHtml(name)}">${icon('eye', 'ico-sm')}</button>
          ${uninstallBtn}
        </div>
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
  for (const btn of tbody.querySelectorAll('.preview-one')) {
    btn.addEventListener('click', () => openPreview(btn.dataset.repo));
  }
  for (const btn of tbody.querySelectorAll('.install-one')) {
    btn.addEventListener('click', () => runInstallOne(btn.dataset.repo, btn));
  }
  for (const btn of tbody.querySelectorAll('.uninstall-one')) {
    btn.addEventListener('click', () => {
      const repo = btn.dataset.repo;
      if (!confirm(`Uninstall "${repo}" from Antigravity? It will stay starred on GitHub.`)) return;
      withBusy(btn, async () => {
        await api('/api/repos/uninstall', 'POST', { repo });
        toast(`Uninstalled ${repo}`);
      });
    });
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

async function runInstallOne(repo, btn) {
  const orig = btn ? btn.textContent : 'Install';
  if (btn) btn.textContent = orig === 'Install' ? 'Installing…' : 'Updating…';
  return withBusy(btn, async () => {
    try {
      toast(`${orig === 'Install' ? 'Installing' : 'Updating'} ${repo}…`);
      const r = await api('/api/repos/install', 'POST', { repos: [repo] });
      if (r.failed && r.failed.length > 0) {
        $('logDrawer').open = true;
        toast(`Failed: ${repo} — check Activity Log`);
      } else {
        toast(`Done: ${repo}`);
      }
    } catch (err) {
      $('logDrawer').open = true;
      throw err;
    } finally {
      if (btn) btn.textContent = orig;
    }
  });
}

async function openPreview(repo) {
  PREVIEW_REPO = repo;
  const e = DATA?.state?.repos?.[repo] || {};
  $('previewTitle').textContent = repo;
  $('previewMeta').textContent = 'Loading SKILL.md / README.md…';
  $('previewGitHubLink').href = e.htmlUrl || `https://github.com/${repo}`;
  const due = isUpdateDue(e);
  $('previewInstallBtn').textContent = !e.installedInAgy ? 'Install' : (due ? 'Update' : 'Reinstall');
  $('previewBody').innerHTML = '<p class="muted">Loading preview…</p>';
  $('previewDialog').showModal();
  try {
    const r = await api(`/api/repos/preview?repo=${encodeURIComponent(repo)}`);
    $('previewMeta').textContent = `${r.file}${r.cached ? ' (cached)' : ''}`;
    $('previewBody').innerHTML = renderSafeMarkdown(r.content);
  } catch (err) {
    $('previewMeta').textContent = 'Preview unavailable';
    $('previewBody').innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

function renderPluginsTab() {
  const { core, bundles, customBundles = {}, plugins } = DATA.pluginsData;
  const byName = new Map(plugins.map((p) => [p.name, p]));
  const q = $('pluginSearch').value.trim().toLowerCase();
  const enabledOnly = $('pluginEnabledOnly').checked;

  const grouped = [
    { name: 'core (Always On)', list: core, kind: 'core' },
    ...Object.entries(customBundles).map(([k, arr]) => ({ name: k, list: arr, kind: 'custom' })),
    ...Object.entries(bundles)
      .filter(([, arr]) => arr.some((n) => byName.has(n)))
      .map(([k, arr]) => ({ name: k, list: arr, kind: 'builtin' })),
  ];
  const assigned = new Set(grouped.flatMap((g) => g.list));
  const others = plugins.map((p) => p.name).filter((n) => !assigned.has(n));
  if (others.length) grouped.push({ name: 'other (Unbundled)', list: others, kind: 'other' });

  const html = [];
  for (const g of grouped) {
    const visible = g.list.filter((n) => {
      const p = byName.get(n);
      if (enabledOnly && !p?.enabled) return false;
      if (q && !g.name.toLowerCase().includes(q) && !n.toLowerCase().includes(q)) return false;
      return true;
    });
    if (g.kind === 'core' && !core.length && !q && !enabledOnly) {
      html.push(`<div class="card"><h3><span>core</span><span class="card-meta">0</span></h3><p class="muted">No Core plugins configured yet. Click Edit Core to choose which plugins stay enabled on reset.</p></div>`);
      continue;
    }
    if (!visible.length) continue;
    const metaTxt = g.kind === 'custom' ? `Custom · ${visible.length}` : String(visible.length);
    const buttons = g.kind === 'core' || g.kind === 'other'
      ? ''
      : `<div class="row-gap">
           <button type="button" class="btn small bundle-btn" data-bundle="${escapeHtml(g.name)}" data-enable="1">Enable all</button>
           <button type="button" class="btn small bundle-btn" data-bundle="${escapeHtml(g.name)}" data-enable="0">Disable all</button>
           ${g.kind === 'custom' ? `<button type="button" class="btn small bundle-edit" data-bundle="${escapeHtml(g.name)}">Edit</button><button type="button" class="btn small danger bundle-del" data-bundle="${escapeHtml(g.name)}">Delete</button>` : ''}
         </div>`;
    const items = visible.map((n) => {
      const p = byName.get(n);
      const checked = p?.enabled ? 'checked' : '';
      return `<div class="plugin-item"><span>${escapeHtml(n)}${p?.version ? `<span class="plugin-ver">${escapeHtml(p.version)}</span>` : ''}</span><input type="checkbox" class="plug-toggle" data-plugin="${escapeHtml(n)}" ${checked} ${p ? '' : 'disabled'} aria-label="Toggle ${escapeHtml(n)}" /></div>`;
    }).join('');
    html.push(`<div class="card"><h3><span>${escapeHtml(g.name)}</span><span class="card-meta">${metaTxt}</span></h3>${buttons}<div class="plugin-list">${items}</div></div>`);
  }
  $('bundlesGrid').innerHTML = html.join('') || '<p class="empty">No matching plugins found.</p>';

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
  for (const b of $('bundlesGrid').querySelectorAll('.bundle-edit')) {
    b.addEventListener('click', () => openBundleDialog(b.dataset.bundle));
  }
  for (const b of $('bundlesGrid').querySelectorAll('.bundle-del')) {
    b.addEventListener('click', () => {
      const bName = b.dataset.bundle;
      if (!confirm(`Delete custom bundle "${bName}"? Plugins stay installed.`)) return;
      withBusy(b, async () => {
        await api('/api/bundles/delete', 'POST', { name: bName });
        toast(`Deleted bundle "${bName}"`);
      });
    });
  }
}

function renderBundlePluginPicker() {
  const q = $('bundlePluginSearch').value.trim().toLowerCase();
  const plugins = DATA?.pluginsData?.plugins || [];
  const filtered = plugins.filter((p) => !q || p.name.toLowerCase().includes(q));
  $('bundlePluginPicker').innerHTML = filtered.map((p) =>
    `<label><input type="checkbox" class="bp-check" value="${escapeHtml(p.name)}" ${BUNDLE_SELECTED.has(p.name) ? 'checked' : ''} /><span>${escapeHtml(p.name)}</span></label>`
  ).join('') || '<p class="muted">No matching plugins.</p>';
  for (const cb of $('bundlePluginPicker').querySelectorAll('.bp-check')) {
    cb.addEventListener('change', () => { if (cb.checked) BUNDLE_SELECTED.add(cb.value); else BUNDLE_SELECTED.delete(cb.value); });
  }
}

function openBundleDialog(existingName = '', mode = 'bundle') {
  BUNDLE_DIALOG_MODE = mode;
  const nameField = $('bundleNameInput').closest('.field');
  if (mode === 'core') {
    $('bundleDialogTitle').textContent = 'Edit Core Plugins';
    $('bundleNameInput').value = 'core';
    $('bundleNameInput').required = false;
    if (nameField) nameField.hidden = true;
    BUNDLE_SELECTED = new Set(DATA?.pluginsData?.core || []);
  } else {
    const custom = DATA?.pluginsData?.customBundles || {};
    $('bundleDialogTitle').textContent = existingName ? `Edit Bundle: ${existingName}` : 'New Custom Bundle';
    $('bundleNameInput').value = existingName;
    $('bundleNameInput').required = true;
    if (nameField) nameField.hidden = false;
    BUNDLE_SELECTED = new Set(existingName && custom[existingName] ? custom[existingName] : []);
  }
  $('bundlePluginSearch').value = '';
  renderBundlePluginPicker();
  $('bundleDialog').showModal();
}

function renderSettingsTab() {
  $('settingChatId').value = DATA.state.chatId || '';
  $('settingGuidePath').value = DATA.state.guidePath || '';
  $('settingAutoResetCore').checked = Boolean(DATA.state.autoResetCore);
  $('scheduleStateLabel').textContent = DATA.scheduleState || 'Not scheduled';
  $('settingScheduleEnabled').checked = DATA.scheduleState !== 'Not scheduled';
  $('lastScanLabel').textContent = DATA.state.lastScanUtc ? new Date(DATA.state.lastScanUtc).toLocaleString() : 'Never';
  $('lastSyncLabel').textContent = DATA.state.lastSyncUtc ? new Date(DATA.state.lastSyncUtc).toLocaleString() : 'Never';
}

function renderAll() {
  if (!DATA) return;
  renderSidebarAndHeader();
  renderStars();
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
  for (const id of ['stars', 'plugins', 'settings']) $(`tab-${id}`).hidden = id !== name;
}

for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => switchTab(b.dataset.tab));
for (const b of document.querySelectorAll('.seg-btn')) {
  b.addEventListener('click', () => {
    SKILL_FILTER = b.dataset.skillFilter;
    for (const x of document.querySelectorAll('.seg-btn')) x.classList.toggle('active', x === b);
    renderStars();
  });
}
$('searchInput').addEventListener('input', renderStars);
$('sortSelect').addEventListener('change', renderStars);
$('btnClearFilters').addEventListener('click', () => {
  $('searchInput').value = '';
  SKILL_FILTER = 'all';
  for (const x of document.querySelectorAll('.seg-btn')) x.classList.toggle('active', x.dataset.skillFilter === 'all');
  renderStars();
});
$('selectVisible').addEventListener('change', (ev) => {
  for (const [name] of getFilteredRows()) { if (ev.target.checked) SELECTED.add(name); else SELECTED.delete(name); }
  renderStars();
});
$('bulkClear').addEventListener('click', () => { SELECTED.clear(); $('selectVisible').checked = false; renderStars(); });
$('bulkInstall').addEventListener('click', () => withBusy($('bulkInstall'), async () => {
  const repos = [...SELECTED];
  toast(`Installing/updating ${repos.length} repo(s)…`);
  const r = await api('/api/repos/install', 'POST', { repos });
  SELECTED.clear();
  if (r.failed && r.failed.length > 0) {
    $('logDrawer').open = true;
    toast(`Done: ${r.installed?.length || 0} ok, ${r.failed.length} failed`);
  } else {
    toast(`Finished: ${r.installed?.length || 0} repo(s).`);
  }
}));
$('bulkListSelect').addEventListener('change', (ev) => {
  const listName = ev.target.value;
  if (!listName) return;
  withBusy(ev.target, async () => {
    await api('/api/repos/set-lists', 'POST', { repos: [...SELECTED], listName, action: 'add' });
    ev.target.value = '';
    toast(`Added selected to "${listName}".`);
  });
});

$('btnScan').addEventListener('click', () => withBusy($('btnScan'), async () => {
  toast('Scanning GitHub stars (read-only)…');
  await api('/api/scan', 'POST', {});
  toast('Scan complete.');
}));
$('btnWelcomeScan').addEventListener('click', () => $('btnScan').click());
$('btnUpdateAll').addEventListener('click', () => withBusy($('btnUpdateAll'), async () => {
  toast('Updating all due plugins & skills…');
  const r = await api('/api/sync', 'POST', { dryRun: false });
  if (r.failed && r.failed.length > 0) {
    $('logDrawer').open = true;
    toast(`Updated ${r.updated?.length || 0}, failed ${r.failed.length} — check Activity Log`);
  } else {
    toast(`Updated ${r.updated?.length || 0} repo(s).`);
  }
}));
$('btnResetCore').addEventListener('click', () => {
  if (!(DATA?.pluginsData?.core || []).length) { openBundleDialog('', 'core'); return; }
  withBusy($('btnResetCore'), async () => {
    await api('/api/plugins/toggle', 'POST', { resetCore: true });
    toast('Reset to Core plugins.');
  });
});
$('btnEditCore').addEventListener('click', () => openBundleDialog('', 'core'));
$('pluginSearch').addEventListener('input', renderPluginsTab);
$('pluginEnabledOnly').addEventListener('change', renderPluginsTab);
$('btnNewBundle').addEventListener('click', () => openBundleDialog(''));
$('bundlePluginSearch').addEventListener('input', renderBundlePluginPicker);
$('btnLoadChats').addEventListener('click', () => withBusy($('btnLoadChats'), async () => {
  const r = await api('/api/conversations');
  $('chatsOutput').hidden = false;
  $('chatsOutput').textContent = r.raw || 'No conversations found.';
}));
$('btnSaveSettings').addEventListener('click', () => withBusy($('btnSaveSettings'), async () => {
  await api('/api/settings', 'POST', {
    chatId: $('settingChatId').value,
    guidePath: $('settingGuidePath').value,
    autoResetCore: $('settingAutoResetCore').checked,
    scheduleEnabled: $('settingScheduleEnabled').checked,
    dailyAt: $('settingDailyAt').value || '09:30',
  });
  toast('Settings saved.');
}));
$('btnRefreshAll').addEventListener('click', () => withBusy($('btnRefreshAll'), async () => {
  DATA = await api('/api/bootstrap?refresh=1');
  renderAll();
  toast('Refreshed all data.');
}));
$('btnQuit').addEventListener('click', async () => {
  try { await api('/api/shutdown', 'POST', {}); } catch {}
  document.body.innerHTML = '<main style="text-align:center;padding:80px"><h1>AgyStars closed</h1><p class="muted">You can close this browser tab now.</p></main>';
});

const addDlg = $('addRepoDialog');
const listDlg = $('newListDialog');
const editListDlg = $('editListDialog');
const autoGroupDlg = $('autoGroupDialog');
const bundleDlg = $('bundleDialog');
const previewDlg = $('previewDialog');

$('btnOpenAdd').addEventListener('click', () => addDlg.showModal());
$('btnNewList').addEventListener('click', () => listDlg.showModal());
$('btnOpenAutoGroup').addEventListener('click', () => {
  $('autoGroupPreviewBox').hidden = true;
  autoGroupDlg.showModal();
});
$('btnAutoGroupCancel').addEventListener('click', () => autoGroupDlg.close());
$('previewCloseBtn').addEventListener('click', () => previewDlg.close());
$('previewInstallBtn').addEventListener('click', () => {
  if (PREVIEW_REPO) runInstallOne(PREVIEW_REPO, $('previewInstallBtn'));
});

function selectedAutoGroupMode() {
  return document.querySelector('input[name="autoGroupMode"]:checked')?.value || 'unlisted';
}
$('btnAutoGroupPreview').addEventListener('click', () => withBusy($('btnAutoGroupPreview'), async () => {
  const mode = selectedAutoGroupMode();
  const r = await api('/api/lists/autogroup', 'POST', { mode, dryRun: true });
  const lines = [`Mode: ${mode} | Planned moves: ${r.totalMoves}`];
  for (const [k, v] of Object.entries(r.summary || {})) lines.push(`  - ${k}: ${v}`);
  if (r.preview && r.preview.length) {
    lines.push('', ...r.preview.slice(0, 15).map((p) => `  ${p.repo} -> ${p.targetList}`));
    if (r.totalMoves > 15) lines.push(`  …and ${r.totalMoves - 15} more`);
  }
  $('autoGroupPreviewBox').textContent = lines.join('\n');
  $('autoGroupPreviewBox').hidden = false;
}));
$('btnAutoGroupApply').addEventListener('click', () => withBusy($('btnAutoGroupApply'), async () => {
  const mode = selectedAutoGroupMode();
  const r = await api('/api/lists/autogroup', 'POST', { mode, dryRun: false });
  autoGroupDlg.close();
  toast(`Auto-grouped ${r.moved || 0} repo(s).`);
}));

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
    if (ACTIVE_VIEW.type === 'list' && ACTIVE_VIEW.name === oldName) ACTIVE_VIEW.name = name;
    toast(`Updated list "${name}"`);
  });
});

bundleDlg.addEventListener('close', () => {
  const val = bundleDlg.returnValue;
  bundleDlg.returnValue = '';
  if (val !== 'save') return;
  const plugins = [...BUNDLE_SELECTED];
  if (BUNDLE_DIALOG_MODE === 'core') {
    withBusy($('btnEditCore'), async () => {
      await api('/api/core/save', 'POST', { plugins });
      toast(`Saved Core plugins (${plugins.length})`);
    });
    return;
  }
  const name = $('bundleNameInput').value.trim();
  if (!name || !plugins.length) return;
  withBusy($('btnNewBundle'), async () => {
    await api('/api/bundles/save', 'POST', { name, plugins });
    toast(`Saved bundle "${name}"`);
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

let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}
function supportsTopLayerExit() {
  return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
}
async function closeTopLayer(element) {
  if (!supportsTopLayerExit()) {
    element.setAttribute('data-closing', '');
    const anims = element.getAnimations({ subtree: true });
    if (anims.length > 0) {
      await Promise.race([Promise.allSettled(anims.map((a) => a.finished)), new Promise((r) => setTimeout(r, 400))]);
    }
    if (!element.hasAttribute('data-closing')) return;
    element.removeAttribute('data-closing');
  }
  element.close();
}
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); closeTopLayer(d); });
}

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
    let downOutside = false;
    d.addEventListener('pointerdown', (e) => { downOutside = outside(e, d); });
    d.addEventListener('pointerup', (e) => { if (downOutside && outside(e, d)) closeTopLayer(d); });
  }
}

api('/api/bootstrap').then((d) => { DATA = d; renderAll(); addLogs(['Connected to AgyStars dashboard']); }).catch((err) => toast(`Failed to load: ${err.message}`));
