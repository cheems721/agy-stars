import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const HOME_DIR = os.homedir();
export const CONFIG_DIR = path.join(HOME_DIR, '.gemini', 'config');
export const STATE_PATH = path.join(CONFIG_DIR, 'star-sync-state.json');
export const SKILLS_JSON_PATH = path.join(CONFIG_DIR, 'skills.json');
export const PLUGINS_DIR = path.join(CONFIG_DIR, 'plugins');
export const SKILLS_DIR = path.join(CONFIG_DIR, 'skills');
export const DEFAULT_GUIDE = '';
export const TASK_NAME = 'Antigravity-Star-Sync';
export const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
export const PROMPT_PREFIX = 'Use agy-fast (batch_search, apply_edits, run_checks) FIRST for all reads, edits, and checks.';

export const CORE_PLUGINS = [];
export const KEEP_EXCLUDES = [];
export const MARKERS = ['plugin.json', '.claude-plugin', '.antigravity-plugin', 'SKILL.md', 'skills', 'hooks.json', 'mcp.json', 'mcp_config.json'];
export const MANAGED_LISTS = {
  'Antigravity - Installed': 'Approved & installed Antigravity plugins/skills',
  'Antigravity - Skills Inbox': 'Starred AI skills/plugins pending review in agy-stars',
  'Antigravity - Reference': 'Reference apps, routers, and non-skill starred repos',
  'Antigravity - Skipped': 'Skipped starred repos (bookmark only)',
};
export const BUNDLES = {
  'web-ui': ['chrome-devtools-plugin', 'modern-web-guidance-plugin', 'unslop'],
  'ui-alt': ['ui-ux-pro-max', 'open-design', 'emil'],
  'robotics': ['robotics-overview', 'robotics-hardware-design', 'robotics-planning-and-control', 'robotics-simulation', 'human-robot-interaction'],
  'flutter': ['flutter', 'android-cli-plugin'],
  'spec': ['egm'],
  'superpowers': ['superpowers', 'ponytail', 'andrej-karpathy-skills', 'i-have-adhd'],
  'mattpocock': ['mattpocock-skills'],
  'review': ['agent-skills', 'graphify', 'understand-anything'],
  'media': ['hyperframes', 'diagram-design'],
  'growth': ['marketing-skills', 'instagram-agent', 'humanizer', 'last30days-skill'],
  'career': ['career-ops'],
  'google-dev': ['gemini-api', 'google-developer-knowledge', 'google-antigravity-sdk', 'google_maps_platform'],
  'science': ['science-overview', 'scientific-literature', 'genomics', 'structural-biology', 'chemistry'],
  'sci-pack': ['scientific-agent-skills'],
  'gcp-data': ['data-agent-kit-plugin'],
  'web-cloud': ['cloudflare', 'vercel-plugin', 'netlify', 'firebase', 'supabase', 'railway'],
  'ops': ['dynatrace', 'linear', 'stripe', 'zapier', 'atlassian-twg-cli'],
  'cli-gen': ['cli-anything'],
  'notes': ['obsidian'],
  'caveman': ['caveman'],
  'gstack': ['gstack'],
  'ecc': ['ecc'],
  'mem': ['claude-mem'],
};
const KNOWN_PLUGINS = {
  'google/elephant-goldfish-model': 'egm',
  'ink-q/agy-fast': 'agy-fast',
  'hkuds/cli-anything': 'cli-anything',
  'upstash/context7': 'context7',
  'obsidianmd/obsidian-skills': 'obsidian',
};
const KNOWN_SKILLS = {
  'morluto/rea': 'reverse-engineer-anything',
  'googleworkspace/cli': 'gws-shared',
};

export function normalizeIsoUtc(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  const mUs = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  const dt = mUs
    ? new Date(Date.UTC(Number(mUs[3]), Number(mUs[1]) - 1, Number(mUs[2]), Number(mUs[4]), Number(mUs[5]), Number(mUs[6])))
    : new Date(s);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function isUpdateDue(entry) {
  if (!entry || !entry.autoSync || entry.installMethod === 'reference') return false;
  const pIso = normalizeIsoUtc(entry.pushedAt);
  const sIso = normalizeIsoUtc(entry.lastSyncedPushedAt);
  const pSec = pIso ? Math.floor(Date.parse(pIso) / 1000) : 0;
  const sSec = sIso ? Math.floor(Date.parse(sIso) / 1000) : 0;
  if (pSec && sSec) return pSec > sSec;
  if (!entry.seeded && !sSec && pSec > 0) return true;
  return false;
}

export function normalizeRepoUrl(url) {
  const m = String(url || '').trim().match(/github\.com[:/]([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(\.git)?([/?#].*)?$/i);
  return m ? m[1].toLowerCase() : '';
}

export function findKeyCI(obj, name) {
  const low = String(name || '').toLowerCase();
  return Object.keys(obj || {}).find((k) => k.toLowerCase() === low) || null;
}

export function readState() {
  if (!fs.existsSync(STATE_PATH)) {
    return {
      version: 2, githubUser: '', chatId: '', guidePath: DEFAULT_GUIDE,
      lastScanUtc: null, lastSyncUtc: null,
      corePlugins: [], autoResetCore: false, keepExcludes: [],
      customBundles: {}, repos: {},
    };
  }
  const raw = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  const repos = {};
  for (const [k, v] of Object.entries(raw.repos || {})) {
    repos[k] = {
      decision: v.decision || 'pending',
      autoSync: Boolean(v.autoSync),
      installMethod: v.installMethod || 'reference',
      pluginId: v.pluginId ?? null,
      skillName: v.skillName ?? null,
      bundle: v.bundle || 'standalone',
      detectedKinds: Array.isArray(v.detectedKinds) ? v.detectedKinds : [],
      pushedAt: normalizeIsoUtc(v.pushedAt),
      lastSyncedPushedAt: normalizeIsoUtc(v.lastSyncedPushedAt),
      seeded: Boolean(v.seeded),
      description: String(v.description || ''),
      htmlUrl: String(v.htmlUrl || `https://github.com/${k}`),
      nodeId: v.nodeId ?? null,
      installedInAgy: String(v.installedInAgy || ''),
      isSkillOrPlugin: Boolean(v.isSkillOrPlugin || (v.detectedKinds && v.detectedKinds.length > 0) || v.installMethod !== 'reference'),
      customList: String(v.customList || ''),
      starredOnGitHub: v.starredOnGitHub !== undefined ? Boolean(v.starredOnGitHub) : Boolean(v.nodeId || !v.seeded),
      starredAt: normalizeIsoUtc(v.starredAt),
      stargazerCount: Number(v.stargazerCount || 0),
      language: String(v.language || ''),
      githubLists: Array.isArray(v.githubLists) ? v.githubLists.map(String) : [],
    };
  }
  const customBundles = {};
  if (raw.customBundles && typeof raw.customBundles === 'object' && !Array.isArray(raw.customBundles)) {
    for (const [bName, arr] of Object.entries(raw.customBundles)) {
      if (bName && Array.isArray(arr)) customBundles[bName] = arr.map(String).filter(Boolean);
    }
  }
  return {
    version: raw.version || 2,
    githubUser: String(raw.githubUser || ''),
    chatId: String(raw.chatId || ''),
    guidePath: String(raw.guidePath || DEFAULT_GUIDE),
    lastScanUtc: raw.lastScanUtc ?? null,
    lastSyncUtc: raw.lastSyncUtc ?? null,
    corePlugins: Array.isArray(raw.corePlugins) ? raw.corePlugins.map(String).filter(Boolean) : [],
    autoResetCore: Boolean(raw.autoResetCore),
    keepExcludes: Array.isArray(raw.keepExcludes) ? raw.keepExcludes.map(String).filter(Boolean) : [],
    customBundles,
    repos,
  };
}

export function saveState(state) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), 'utf8');
}

export function inferMethod(markers) {
  if (markers.some((m) => ['plugin.json', '.claude-plugin', '.antigravity-plugin', 'hooks.json', 'mcp.json', 'mcp_config.json'].includes(m))) return 'agy-plugin';
  if (markers.some((m) => ['SKILL.md', 'skills'].includes(m))) return 'npx-skills';
  return 'reference';
}

export function targetListName(entry) {
  if (entry.customList) return entry.customList;
  if (entry.decision === 'skipped') return 'Antigravity - Skipped';
  if (entry.decision === 'reference') return 'Antigravity - Reference';
  if (entry.decision === 'approved' || entry.installedInAgy) return 'Antigravity - Installed';
  if (entry.decision === 'pending' && (entry.isSkillOrPlugin || (entry.detectedKinds || []).length > 0)) return 'Antigravity - Skills Inbox';
  return 'Antigravity - Reference';
}

export async function runCmd(cmd, args, timeoutMs = 180000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true, shell: false });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { child.kill(); } catch {} }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: 1, stdout, stderr: err.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        const msg = `\n[Timed out after ${Math.round(timeoutMs / 1000)}s]`;
        resolve({ code: 124, stdout, stderr: stderr + msg });
        return;
      }
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export async function getGitHubToken() {
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim()) return process.env.GITHUB_TOKEN.trim();
  try {
    const { stdout } = await execFileAsync('gh', ['auth', 'token'], { windowsHide: true, timeout: 10000 });
    return stdout.trim().split(/\r?\n/)[0] || '';
  } catch {
    return '';
  }
}

export async function ghGraphQL(query, variables = {}) {
  const token = await getGitHubToken();
  if (!token) return { ok: false, scopeRequired: true, error: 'Missing GitHub login. Run: gh auth login' };
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'agy-stars-app', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { return { ok: false, scopeRequired: false, error: `HTTP ${res.status}` }; }
  if (!res.ok) {
    const scopeRequired = res.status === 401 || res.status === 403 || /scope|permission/i.test(text);
    return { ok: false, scopeRequired, error: json.message || `HTTP ${res.status}` };
  }
  if (Array.isArray(json.errors) && json.errors.length) {
    const msgs = json.errors.map((e) => e.message).join('; ');
    const types = json.errors.map((e) => e.type || '').join(',');
    const scopeRequired = /INSUFFICIENT_SCOPES|FORBIDDEN/i.test(types) || /Resource not accessible|insufficient|scope|permission/i.test(msgs);
    return { ok: false, scopeRequired, error: msgs };
  }
  return { ok: true, scopeRequired: false, data: json.data };
}

export async function ghRest(method, apiPath) {
  const token = await getGitHubToken();
  const headers = { 'User-Agent': 'agy-stars-app', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${apiPath}`, { method, headers, signal: AbortSignal.timeout(20000) });
  if (res.status === 204) return { ok: true, data: null };
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data, error: res.ok ? null : (data?.message || `HTTP ${res.status}`) };
}

export async function getInstalledIndex() {
  const pluginIds = new Map();
  const pluginEnabled = new Map();
  const repoToPlugin = new Map(Object.entries(KNOWN_PLUGINS));
  const skillNames = new Map();

  if (fs.existsSync(PLUGINS_DIR)) {
    for (const ent of fs.readdirSync(PLUGINS_DIR, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const id = ent.name;
      pluginIds.set(id.toLowerCase(), id);
      let repoNorm = '';
      const pj = path.join(PLUGINS_DIR, id, 'plugin.json');
      if (fs.existsSync(pj)) {
        try {
          const meta = JSON.parse(fs.readFileSync(pj, 'utf8'));
          const cand = typeof meta.repository === 'string' ? meta.repository : (meta.repository?.url || meta.homepage || '');
          repoNorm = normalizeRepoUrl(cand);
        } catch {}
      }
      if (!repoNorm) {
        const gc = path.join(PLUGINS_DIR, id, '.git', 'config');
        if (fs.existsSync(gc)) {
          const m = fs.readFileSync(gc, 'utf8').match(/url\s*=\s*(.+)/);
          if (m) repoNorm = normalizeRepoUrl(m[1]);
        }
      }
      if (repoNorm && !repoToPlugin.has(repoNorm)) repoToPlugin.set(repoNorm, id);
    }
  }
  const pl = await runCmd('agy', ['plugin', 'list'], 20000);
  if (pl.code === 0) {
    for (const line of pl.stdout.split(/\r?\n/)) {
      const m = line.match(/^-\s+(\S+)\s+\((enabled|disabled)/i);
      if (m) {
        pluginIds.set(m[1].toLowerCase(), m[1]);
        pluginEnabled.set(m[1], m[2].toLowerCase() === 'enabled');
      }
    }
  }
  if (fs.existsSync(SKILLS_DIR)) {
    for (const ent of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
      if (ent.isDirectory()) skillNames.set(ent.name.toLowerCase(), ent.name);
    }
  }
  return { pluginIds, pluginEnabled, repoToPlugin, skillNames };
}

export function resolveInstalledStatus(repo, entry, idx) {
  const norm = repo.toLowerCase();
  if (idx.repoToPlugin.has(norm)) return `plugin:${idx.repoToPlugin.get(norm)}`;
  if (KNOWN_SKILLS[norm]) return `skill:${KNOWN_SKILLS[norm]}`;
  if (entry?.pluginId && idx.pluginIds.has(entry.pluginId.toLowerCase())) return `plugin:${idx.pluginIds.get(entry.pluginId.toLowerCase())}`;
  if (entry?.skillName && idx.skillNames.has(entry.skillName.toLowerCase())) return `skill:${idx.skillNames.get(entry.skillName.toLowerCase())}`;
  const allowShort = Boolean((entry?.detectedKinds || []).length > 0 || entry?.isSkillOrPlugin || entry?.decision === 'approved');
  if (allowShort) {
    const short = repo.split('/')[1].toLowerCase();
    if (idx.pluginIds.has(short)) return `plugin:${idx.pluginIds.get(short)}`;
    if (idx.skillNames.has(short)) return `skill:${idx.skillNames.get(short)}`;
  }
  return '';
}

export async function checkEnvironment() {
  const [token, agyRes] = await Promise.all([
    getGitHubToken(),
    runCmd('agy', ['--version'], 10000),
  ]);
  return { hasGitHubAuth: Boolean(token), hasAgyCli: agyRes.code === 0 };
}

export async function scanStars(state) {
  const logs = [];
  const idx = await getInstalledIndex();
  const q = 'query($after: String) { viewer { login starredRepositories(first: 50, after: $after, orderBy: { field: STARRED_AT, direction: DESC }) { totalCount pageInfo { hasNextPage endCursor } edges { starredAt node { id nameWithOwner description pushedAt url stargazerCount primaryLanguage { name } object(expression: "HEAD:") { ... on Tree { entries { name } } } } } } } }';
  let cursor = null;
  let scanned = 0;
  let added = 0;
  let removed = 0;
  const seenKeys = new Set();
  for (let page = 0; page < 20; page++) {
    const sr = await ghGraphQL(q, cursor ? { after: cursor } : {});
    if (!sr.ok) return { ok: false, scopeRequired: sr.scopeRequired, error: sr.error, logs };
    if (sr.data?.viewer?.login) state.githubUser = String(sr.data.viewer.login);
    const conn = sr.data.viewer.starredRepositories;
    for (const edge of conn.edges || []) {
      const item = edge?.node;
      if (!item) continue;
      const full = String(item.nameWithOwner || '');
      if (!REPO_RE.test(full)) continue;
      scanned++;
      seenKeys.add(full.toLowerCase());
      const entryNames = (item.object?.entries || []).map((e) => String(e.name));
      const markers = MARKERS.filter((m) => entryNames.includes(m));
      const inferred = inferMethod(markers);
      const starredAt = normalizeIsoUtc(edge.starredAt);
      const pushedAt = normalizeIsoUtc(item.pushedAt);
      const stargazerCount = Number(item.stargazerCount || 0);
      const language = String(item.primaryLanguage?.name || '');
      const existing = findKeyCI(state.repos, full);
      if (existing) {
        const e = state.repos[existing];
        e.pushedAt = pushedAt || e.pushedAt;
        if (starredAt) e.starredAt = starredAt;
        e.stargazerCount = stargazerCount;
        e.language = language;
        if (item.description) e.description = String(item.description);
        if (item.url) e.htmlUrl = String(item.url);
        if (item.id) e.nodeId = String(item.id);
        if (markers.length) e.detectedKinds = markers;
        if (e.seeded && !e.lastSyncedPushedAt && e.pushedAt) e.lastSyncedPushedAt = e.pushedAt;
        e.installedInAgy = resolveInstalledStatus(existing, e, idx);
        if (e.installedInAgy || e.installMethod !== 'reference' || e.detectedKinds.length) e.isSkillOrPlugin = true;
        e.starredOnGitHub = true;
      } else {
        const inAgy = resolveInstalledStatus(full, null, idx);
        const isSkill = markers.length > 0 || inferred !== 'reference' || Boolean(inAgy);
        state.repos[full] = {
          decision: 'pending', autoSync: false, installMethod: inferred, pluginId: null, skillName: null,
          bundle: 'standalone', detectedKinds: markers, pushedAt, lastSyncedPushedAt: null,
          seeded: false, description: String(item.description || ''), htmlUrl: String(item.url || `https://github.com/${full}`),
          nodeId: item.id || null, installedInAgy: inAgy, isSkillOrPlugin: isSkill, customList: '',
          starredOnGitHub: true, starredAt, stargazerCount, language, githubLists: [],
        };
        added++;
      }
    }
    if (!conn.pageInfo.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  for (const rk of Object.keys(state.repos)) {
    const e = state.repos[rk];
    e.installedInAgy = resolveInstalledStatus(rk, e, idx);
    if (!seenKeys.has(rk.toLowerCase())) {
      if (e.installedInAgy || e.decision === 'approved') {
        e.starredOnGitHub = false;
        e.nodeId = null;
        e.githubLists = [];
      } else {
        delete state.repos[rk];
        removed++;
      }
    }
  }
  const ghLists = await fetchGitHubLists();
  if (ghLists.ok) {
    const membership = new Map();
    for (const l of ghLists.lists) {
      for (const rn of l.items) {
        const low = rn.toLowerCase();
        if (!membership.has(low)) membership.set(low, []);
        membership.get(low).push(l.name);
      }
    }
    for (const [rk, e] of Object.entries(state.repos)) {
      e.githubLists = membership.get(rk.toLowerCase()) || [];
    }
  }
  state.lastScanUtc = new Date().toISOString();
  saveState(state);
  logs.push(`Scanned ${scanned} starred repo(s) (read-only); ${added} new; ${removed} unstarred removed.`);
  return { ok: true, scanned, added, removed, githubLists: ghLists, logs };
}

export async function fetchRepoPreview(repo) {
  if (!REPO_RE.test(String(repo || ''))) return { ok: false, error: 'Invalid repo name.' };
  const candidates = ['SKILL.md', 'README.md', 'readme.md'];
  for (const file of candidates) {
    try {
      const res = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${file}`, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const text = await res.text();
        return { ok: true, repo, file, content: text.slice(0, 40000) };
      }
    } catch {}
  }
  const rr = await ghRest('GET', `/repos/${repo}/readme`);
  if (rr.ok && rr.data?.content) {
    try {
      const text = Buffer.from(String(rr.data.content), 'base64').toString('utf8');
      return { ok: true, repo, file: String(rr.data.name || 'README.md'), content: text.slice(0, 40000) };
    } catch {}
  }
  return { ok: false, error: 'No SKILL.md or README.md found for this repo.' };
}

export async function uninstallRepo(repo, entry) {
  if (!REPO_RE.test(String(repo || ''))) return { ok: false, log: `Invalid repo: ${repo}` };
  const idx = await getInstalledIndex();
  const status = resolveInstalledStatus(repo, entry, idx);
  if (!status) return { ok: false, log: `${repo} is not currently installed in Antigravity.` };
  if (status.startsWith('plugin:')) {
    const plugId = status.slice(7);
    const r = await runCmd('agy', ['plugin', 'uninstall', plugId], 60000);
    return { ok: r.code === 0, removed: status, log: (r.stdout + r.stderr).trim().slice(-600) || `Uninstalled plugin ${plugId}.` };
  }
  if (status.startsWith('skill:')) {
    const skillName = status.slice(6);
    const skillsRoot = path.resolve(SKILLS_DIR);
    const target = path.resolve(skillsRoot, skillName);
    if (!target.startsWith(skillsRoot + path.sep)) {
      return { ok: false, log: `Refused unsafe skill path: ${skillName}` };
    }
    if (!fs.existsSync(target)) return { ok: false, log: `Skill folder not found: ${skillName}` };
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true, removed: status, log: `Removed skill folder: ${skillName}` };
  }
  return { ok: false, log: `Unsupported installed type: ${status}` };
}

export function planAutoGroup(state, ghLists, { mode = 'unlisted' } = {}) {
  const lists = ghLists?.lists || [];
  const repoToLists = new Map();
  for (const l of lists) {
    for (const rn of l.items) {
      const low = rn.toLowerCase();
      if (!repoToLists.has(low)) repoToLists.set(low, []);
      repoToLists.get(low).push({ id: l.id, name: l.name, isManaged: Boolean(l.isManaged) });
    }
  }
  const plan = [];
  const summary = {};
  for (const [repo, e] of Object.entries(state.repos)) {
    if (e.starredOnGitHub === false || !e.nodeId) continue;
    const cur = repoToLists.get(repo.toLowerCase()) || [];
    if (mode === 'unlisted' && cur.length > 0) continue;
    let targetList = 'Antigravity - Reference';
    if (e.decision === 'skipped') targetList = 'Antigravity - Skipped';
    else if (e.installedInAgy || e.decision === 'approved') targetList = 'Antigravity - Installed';
    else if (e.isSkillOrPlugin || (e.detectedKinds || []).length > 0) targetList = 'Antigravity - Skills Inbox';

    const curManaged = cur.filter((x) => x.isManaged).map((x) => x.name);
    if (curManaged.length === 1 && curManaged[0] === targetList) continue;
    const keepCustomIds = cur.filter((x) => !x.isManaged).map((x) => x.id);
    summary[targetList] = (summary[targetList] || 0) + 1;
    plan.push({
      repo,
      nodeId: e.nodeId,
      targetList,
      currentLists: cur.map((x) => x.name),
      keepCustomIds,
    });
  }
  return { plan, summary };
}

export async function applyAutoGroup(state, { mode = 'unlisted', dryRun = true } = {}) {
  const logs = [];
  const ghLists = await fetchGitHubLists();
  if (!ghLists.ok) return { ok: false, scopeRequired: ghLists.scopeRequired, error: ghLists.error, logs };
  const { plan, summary } = planAutoGroup(state, ghLists, { mode });
  if (dryRun) {
    return { ok: true, dryRun: true, mode, totalMoves: plan.length, summary, preview: plan.slice(0, 60), logs: [`[DRY-RUN] ${plan.length} repo(s) would be grouped (mode=${mode}).`] };
  }
  const idByName = new Map(ghLists.lists.map((l) => [l.name, l.id]));
  const neededLists = [...new Set(plan.map((p) => p.targetList))];
  for (const name of neededLists) {
    if (idByName.has(name)) continue;
    const cr = await createGitHubList({ name, description: MANAGED_LISTS[name] || 'Managed by AgyStars', isPrivate: false });
    if (!cr.ok) return { ok: false, scopeRequired: cr.scopeRequired, error: cr.error, logs };
    idByName.set(name, String(cr.data.createUserList.list.id));
    logs.push(`Created list: ${name}`);
  }
  let moved = 0;
  for (const item of plan) {
    const tId = idByName.get(item.targetList);
    if (!tId) continue;
    const listIds = [...new Set([...item.keepCustomIds, tId])];
    const mut = 'mutation($itemId: ID!, $listIds: [ID!]!) { updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) { item { __typename } } }';
    const ur = await ghGraphQL(mut, { itemId: String(item.nodeId), listIds });
    if (!ur.ok) {
      if (ur.scopeRequired) return { ok: false, scopeRequired: true, error: ur.error, logs };
      logs.push(`Failed moving ${item.repo}: ${ur.error}`);
    } else {
      moved++;
    }
  }
  const refreshed = await fetchGitHubLists();
  if (refreshed.ok) {
    const membership = new Map();
    for (const l of refreshed.lists) {
      for (const rn of l.items) {
        const low = rn.toLowerCase();
        if (!membership.has(low)) membership.set(low, []);
        membership.get(low).push(l.name);
      }
    }
    for (const [rk, e] of Object.entries(state.repos)) {
      e.githubLists = membership.get(rk.toLowerCase()) || [];
    }
    saveState(state);
  }
  logs.push(`Auto-Group (${mode}): moved ${moved} repo(s).`);
  return { ok: true, dryRun: false, mode, moved, githubLists: refreshed, logs };
}

export async function assignReposToGitHubList(state, { repos, listName, action = 'add' }) {
  const logs = [];
  const ghLists = await fetchGitHubLists();
  if (!ghLists.ok) return { ok: false, scopeRequired: ghLists.scopeRequired, error: ghLists.error, logs };
  const target = ghLists.lists.find((l) => l.name === listName);
  if (!target) return { ok: false, error: `GitHub Star List not found: ${listName}`, logs };
  const repoToIds = new Map();
  for (const l of ghLists.lists) {
    for (const rn of l.items) {
      const low = rn.toLowerCase();
      if (!repoToIds.has(low)) repoToIds.set(low, []);
      repoToIds.get(low).push(l.id);
    }
  }
  let changed = 0;
  for (const rName of repos) {
    const key = findKeyCI(state.repos, rName);
    if (!key) continue;
    const e = state.repos[key];
    if (!e.nodeId) { logs.push(`Skipped ${key}: not starred on GitHub.`); continue; }
    const cur = new Set(repoToIds.get(key.toLowerCase()) || []);
    if (action === 'remove') {
      if (!cur.has(target.id)) continue;
      cur.delete(target.id);
    } else {
      if (cur.has(target.id)) continue;
      cur.add(target.id);
    }
    const mut = 'mutation($itemId: ID!, $listIds: [ID!]!) { updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) { item { __typename } } }';
    const ur = await ghGraphQL(mut, { itemId: String(e.nodeId), listIds: [...cur] });
    if (!ur.ok) {
      if (ur.scopeRequired) return { ok: false, scopeRequired: true, error: ur.error, logs };
      logs.push(`Failed updating ${key}: ${ur.error}`);
    } else {
      changed++;
    }
  }
  const refreshed = await fetchGitHubLists();
  if (refreshed.ok) {
    const membership = new Map();
    for (const l of refreshed.lists) {
      for (const rn of l.items) {
        const low = rn.toLowerCase();
        if (!membership.has(low)) membership.set(low, []);
        membership.get(low).push(l.name);
      }
    }
    for (const [rk, e] of Object.entries(state.repos)) {
      e.githubLists = membership.get(rk.toLowerCase()) || [];
    }
    saveState(state);
  }
  logs.push(`${action === 'remove' ? 'Removed' : 'Added'} ${changed} repo(s) ${action === 'remove' ? 'from' : 'to'} "${listName}".`);
  return { ok: true, changed, githubLists: refreshed, logs };
}

export async function fetchGitHubLists() {
  const q = 'query { viewer { lists(first: 50) { nodes { id name description isPrivate items(first: 100) { nodes { ... on Repository { id nameWithOwner } } } } } } }';
  const res = await ghGraphQL(q);
  if (!res.ok) return { ok: false, scopeRequired: res.scopeRequired, error: res.error, lists: [] };
  const lists = (res.data.viewer.lists.nodes || []).map((n) => ({
    id: String(n.id),
    name: String(n.name),
    description: String(n.description || ''),
    isPrivate: Boolean(n.isPrivate),
    isManaged: Object.prototype.hasOwnProperty.call(MANAGED_LISTS, n.name),
    items: (n.items?.nodes || []).filter((x) => x && x.nameWithOwner).map((x) => String(x.nameWithOwner)),
  }));
  return { ok: true, scopeRequired: false, lists };
}

export async function createGitHubList({ name, description = '', isPrivate = false }) {
  const mut = 'mutation($name: String!, $desc: String!, $priv: Boolean!) { createUserList(input: { name: $name, description: $desc, isPrivate: $priv }) { list { id name description isPrivate } } }';
  return ghGraphQL(mut, { name: String(name).trim(), desc: String(description || ''), priv: Boolean(isPrivate) });
}

export async function updateGitHubList({ listId, name, description = '', isPrivate = false }) {
  const mut = 'mutation($listId: ID!, $name: String!, $desc: String!, $priv: Boolean!) { updateUserList(input: { listId: $listId, name: $name, description: $desc, isPrivate: $priv }) { list { id name description isPrivate } } }';
  return ghGraphQL(mut, { listId: String(listId), name: String(name).trim(), desc: String(description || ''), priv: Boolean(isPrivate) });
}

export async function deleteGitHubList({ listId }) {
  const mut = 'mutation($listId: ID!) { deleteUserList(input: { listId: $listId }) { user { login } } }';
  return ghGraphQL(mut, { listId: String(listId) });
}

export async function setRepoStarred(repo, star = true) {
  const res = await ghRest(star ? 'PUT' : 'DELETE', `/user/starred/${repo}`);
  if (!res.ok) return { ok: false, error: res.error || `HTTP ${res.status}` };
  if (star) {
    const meta = await ghRest('GET', `/repos/${repo}`);
    return {
      ok: true,
      starred: true,
      nodeId: meta.data?.node_id || null,
      pushedAt: meta.data?.pushed_at || null,
      description: meta.data?.description || '',
      htmlUrl: meta.data?.html_url || `https://github.com/${repo}`,
    };
  }
  return { ok: true, starred: false };
}

export async function syncGitHubLists(state, { dryRun = false, dropCustomFor = null } = {}) {
  const logs = [];
  const fetched = await fetchGitHubLists();
  if (!fetched.ok) return { ok: false, scopeRequired: fetched.scopeRequired, error: fetched.error, moved: 0, lists: [], logs };
  const idByName = new Map();
  const managedIds = new Set();
  const repoLists = new Map();
  for (const l of fetched.lists) {
    idByName.set(l.name, l.id);
    if (l.isManaged) managedIds.add(l.id);
    for (const rn of l.items) {
      const low = rn.toLowerCase();
      if (!repoLists.has(low)) repoLists.set(low, []);
      repoLists.get(low).push({ id: l.id, name: l.name, isManaged: l.isManaged });
    }
  }
  const ensureList = async (name, desc) => {
    if (idByName.has(name)) return idByName.get(name);
    if (dryRun) { logs.push(`[DRY-RUN] Would create list: ${name}`); return null; }
    const cr = await createGitHubList({ name, description: desc, isPrivate: false });
    if (!cr.ok) throw Object.assign(new Error(cr.error), { scopeRequired: cr.scopeRequired });
    const id = String(cr.data.createUserList.list.id);
    idByName.set(name, id);
    managedIds.add(id);
    logs.push(`Created list: ${name}`);
    return id;
  };
  try {
    for (const [mName, mDesc] of Object.entries(MANAGED_LISTS)) await ensureList(mName, mDesc);
    for (const e of Object.values(state.repos)) {
      if (e.customList && !idByName.has(e.customList)) await ensureList(e.customList, 'Custom list managed via agy-stars');
    }
  } catch (err) {
    return { ok: false, scopeRequired: Boolean(err.scopeRequired), error: err.message, moved: 0, lists: fetched.lists, logs };
  }
  let moved = 0;
  let cursor = null;
  const qStars = 'query($after: String) { viewer { starredRepositories(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id nameWithOwner } } } }';
  for (let p = 0; p < 20; p++) {
    const sr = await ghGraphQL(qStars, cursor ? { after: cursor } : {});
    if (!sr.ok) return { ok: false, scopeRequired: sr.scopeRequired, error: sr.error, moved, lists: fetched.lists, logs };
    const conn = sr.data.viewer.starredRepositories;
    for (const rn of conn.nodes || []) {
      const key = findKeyCI(state.repos, rn.nameWithOwner);
      if (!key) continue;
      const entry = state.repos[key];
      entry.nodeId = String(rn.id);
      const tName = targetListName(entry);
      const cur = repoLists.get(rn.nameWithOwner.toLowerCase()) || [];
      const curManaged = cur.filter((x) => x.isManaged).map((x) => x.name);
      const dropOld = dropCustomFor instanceof Map ? dropCustomFor.get(rn.nameWithOwner.toLowerCase()) : null;
      const keepIds = cur.filter((x) => !x.isManaged && (!dropOld || x.name !== dropOld)).map((x) => x.id);
      const droppedPresent = Boolean(dropOld && cur.some((x) => x.name === dropOld));
      if (!droppedPresent) {
        if (entry.customList) {
          if (cur.some((x) => x.name === entry.customList)) continue;
        } else if (curManaged.length === 1 && curManaged[0] === tName) {
          continue;
        }
      }
      if (dryRun) {
        logs.push(`[DRY-RUN] ${key} -> [${tName}]`);
        moved++;
      } else {
        const tId = idByName.get(tName);
        if (!tId) continue;
        const listIds = [...new Set([...keepIds, tId])];
        const mut = 'mutation($itemId: ID!, $listIds: [ID!]!) { updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) { item { __typename } } }';
        const ur = await ghGraphQL(mut, { itemId: String(rn.id), listIds });
        if (!ur.ok) {
          if (ur.scopeRequired) return { ok: false, scopeRequired: true, error: ur.error, moved, lists: fetched.lists, logs };
          logs.push(`Failed moving ${key}: ${ur.error}`);
        } else {
          moved++;
        }
      }
    }
    if (!conn.pageInfo.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  logs.push(`${dryRun ? '[DRY-RUN] ' : ''}GitHub Star Lists: ${moved} repo(s) ${dryRun ? 'would be ' : ''}updated.`);
  if (!dryRun) saveState(state);
  const refreshed = dryRun ? fetched.lists : (await fetchGitHubLists()).lists;
  return { ok: true, scopeRequired: false, moved, lists: refreshed, logs };
}

async function clonePluginShallow(repo, tmpDir) {
  const meta = await ghRest('GET', `/repos/${repo}`);
  const sizeKb = Number(meta.data?.size || 0);
  const repoUrl = `https://github.com/${repo}.git`;
  const tmpRoot = path.resolve(tmpDir);
  const isHuge = sizeKb > 100000;

  if (isHuge) {
    const cl = await runCmd('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', '--single-branch', repoUrl, tmpDir], 120000);
    if (cl.code !== 0) return { ok: false, log: `[sparse-shallow clone failed] ${(cl.stdout + cl.stderr).trim().slice(-600)}` };
    const ls = await runCmd('git', ['-C', tmpDir, 'ls-tree', '-d', '--name-only', 'HEAD'], 30000);
    const topDirs = new Set((ls.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    await runCmd('git', ['-C', tmpDir, 'sparse-checkout', 'init', '--cone'], 30000);
    const manifestDirs = ['.claude-plugin', '.antigravity-plugin'].filter((d) => topDirs.has(d));
    if (manifestDirs.length) {
      await runCmd('git', ['-C', tmpDir, 'sparse-checkout', 'set', ...manifestDirs], 30000);
      await runCmd('git', ['-C', tmpDir, 'checkout'], 60000);
    }
    const marketplaceSources = [];
    const mpPath = path.join(tmpDir, '.claude-plugin', 'marketplace.json');
    if (fs.existsSync(mpPath)) {
      try {
        const mp = JSON.parse(fs.readFileSync(mpPath, 'utf8'));
        for (const p of (Array.isArray(mp.plugins) ? mp.plugins : [])) {
          const src = String(p?.source || '').trim().replace(/^\.\//, '');
          if (src && src !== '.' && !src.includes('..')) marketplaceSources.push(src);
        }
      } catch {}
    }
    const commonDirs = ['.claude-plugin', '.antigravity-plugin', 'plugins', 'skills', 'hooks', 'agents', 'commands', 'rules', 'scripts']
      .filter((d) => topDirs.has(d));
    const wantDirs = marketplaceSources.length > 0
      ? [...new Set([...manifestDirs, ...marketplaceSources])]
      : [...new Set([...manifestDirs, ...commonDirs])];
    if (wantDirs.length) {
      const sc = await runCmd('git', ['-C', tmpDir, 'sparse-checkout', 'set', ...wantDirs], 60000);
      if (sc.code !== 0) return { ok: false, log: `[sparse-checkout failed] ${(sc.stdout + sc.stderr).trim().slice(-600)}` };
    }
    const co = await runCmd('git', ['-C', tmpDir, 'checkout'], 120000);
    if (co.code !== 0) return { ok: false, log: `[sparse checkout failed] ${(co.stdout + co.stderr).trim().slice(-600)}` };
  } else {
    const cl = await runCmd('git', ['clone', '--depth', '1', '--single-branch', repoUrl, tmpDir], 180000);
    if (cl.code !== 0) return { ok: false, log: `[shallow clone failed] ${(cl.stdout + cl.stderr).trim().slice(-600)}` };
  }

  let installTarget = tmpDir;
  const mpPath = path.join(tmpDir, '.claude-plugin', 'marketplace.json');
  if (fs.existsSync(mpPath)) {
    try {
      const mp = JSON.parse(fs.readFileSync(mpPath, 'utf8'));
      const plugs = Array.isArray(mp.plugins) ? mp.plugins : [];
      if (plugs.length === 1 && plugs[0]?.source) {
        const rawSrc = String(plugs[0].source).trim();
        if (rawSrc && rawSrc !== '.' && rawSrc !== './') {
          const sub = path.resolve(tmpDir, rawSrc);
          if (
            sub.startsWith(tmpRoot + path.sep) &&
            fs.existsSync(sub) &&
            fs.statSync(sub).isDirectory() &&
            (fs.existsSync(path.join(sub, 'plugin.json')) || fs.existsSync(path.join(sub, '.claude-plugin')))
          ) {
            installTarget = sub;
          }
        }
      }
    } catch {}
  }
  return { ok: true, installTarget, mode: isHuge ? 'sparse-shallow' : 'shallow' };
}

export async function installRepo(repo, entry) {
  if (!REPO_RE.test(repo)) return { ok: false, log: `Invalid repo: ${repo}` };
  const method = entry.installMethod || 'agy-plugin';
  if (method === 'agy-plugin') {
    const plugName = String(entry.pluginId || (String(entry.installedInAgy || '').startsWith('plugin:') ? String(entry.installedInAgy).slice(7) : '')).trim();
    const plugDir = plugName ? path.join(PLUGINS_DIR, plugName) : '';
    const hasGit = Boolean(plugDir && fs.existsSync(path.join(plugDir, '.git')));
    if (hasGit) {
      const pull = await runCmd('git', ['-C', plugDir, 'pull', '--ff-only'], 180000);
      if (pull.code === 0) {
        return { ok: true, log: `Updated via git pull: ${(pull.stdout + pull.stderr).trim().slice(-400)}` };
      }
    }
    const tmpDir = path.join(os.tmpdir(), `agystars-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    try {
      const cl = await clonePluginShallow(repo, tmpDir);
      if (!cl.ok) return { ok: false, log: cl.log };
      let r = await runCmd('agy', ['plugin', 'install', cl.installTarget], 180000);
      const out = (r.stdout + r.stderr).trim();
      if (r.code !== 0 && /Access is denied|already installed|already exists/i.test(out) && plugName) {
        await runCmd('agy', ['plugin', 'uninstall', plugName], 60000);
        r = await runCmd('agy', ['plugin', 'install', cl.installTarget], 180000);
      }
      return { ok: r.code === 0, log: `[${cl.mode}] ${(r.stdout + r.stderr).trim().slice(-750)}` };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }
  if (method === 'agy-fast') {
    const updater = path.join(PLUGINS_DIR, 'agy-fast', 'scripts', 'install.mjs');
    const r = fs.existsSync(updater)
      ? await runCmd('node', [updater, 'update'], 180000)
      : await runCmd('cmd.exe', ['/d', '/c', 'npx', '-y', 'agy-fast', 'install'], 180000);
    return { ok: r.code === 0, log: (r.stdout + r.stderr).trim().slice(-800) };
  }
  if (method === 'skills-archify') {
    const r = await runCmd('cmd.exe', ['/d', '/c', 'npx', '-y', 'skills@latest', 'add', 'https://archify.si', '--skill', 'archify', '--skill', 'archify-pr', '--agent', 'antigravity', '--global', '--copy', '--yes'], 240000);
    return { ok: r.code === 0, log: (r.stdout + r.stderr).trim().slice(-800) };
  }
  if (method === 'skills-all' || method === 'npx-skills') {
    const r = await runCmd('cmd.exe', ['/d', '/c', 'npx', '-y', 'skills@latest', 'add', `https://github.com/${repo}`, '--skill', '*', '--agent', 'antigravity', '--global', '--copy', '--yes'], 240000);
    return { ok: r.code === 0, log: (r.stdout + r.stderr).trim().slice(-800) };
  }
  if (method === 'skills-single') {
    const r = await runCmd('cmd.exe', ['/d', '/c', 'npx', '-y', 'skills@latest', 'add', `https://github.com/${repo}`, '--skill', String(entry.skillName || ''), '--agent', 'antigravity', '--global', '--copy', '--yes'], 240000);
    return { ok: r.code === 0, log: (r.stdout + r.stderr).trim().slice(-800) };
  }
  if (method === 'pip-agent-reach') {
    const r = await runCmd('python', ['-m', 'pip', 'install', '--user', '--upgrade', 'https://github.com/Panniantong/Agent-Reach/archive/main.zip'], 240000);
    if (r.code !== 0) return { ok: false, log: (r.stdout + r.stderr).trim().slice(-800) };
    const dest = path.join(SKILLS_DIR, 'agent-reach', 'SKILL.md');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const raw = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/agent_reach/skill/SKILL_en.md`, { signal: AbortSignal.timeout(20000) });
    if (raw.ok) fs.writeFileSync(dest, await raw.text(), 'utf8');
    return { ok: raw.ok, log: raw.ok ? 'Updated agent-reach CLI and SKILL.md' : `SKILL_en.md HTTP ${raw.status}` };
  }
  if (method === 'raw-video-use') {
    const vuDir = path.join(SKILLS_DIR, 'video-use');
    fs.mkdirSync(path.join(vuDir, 'helpers'), { recursive: true });
    const sRes = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/SKILL.md`, { signal: AbortSignal.timeout(20000) });
    if (!sRes.ok) return { ok: false, log: `SKILL.md HTTP ${sRes.status}` };
    fs.writeFileSync(path.join(vuDir, 'SKILL.md'), await sRes.text(), 'utf8');
    const hRes = await ghRest('GET', `/repos/${repo}/contents/helpers`);
    if (hRes.ok && Array.isArray(hRes.data)) {
      for (const h of hRes.data) {
        if (h.type === 'file' && h.download_url) {
          const fr = await fetch(h.download_url, { signal: AbortSignal.timeout(20000) });
          if (fr.ok) fs.writeFileSync(path.join(vuDir, 'helpers', path.basename(h.name)), await fr.text(), 'utf8');
        }
      }
    }
    return { ok: true, log: 'Updated video-use SKILL.md and helpers' };
  }
  return { ok: false, log: `Unsupported install method: ${method}` };
}

export async function resetToCore(corePlugins = []) {
  const list = Array.isArray(corePlugins) ? corePlugins.filter(Boolean) : [];
  if (!list.length) return 'No core plugins configured — skipped reset.';
  const pl = await runCmd('agy', ['plugin', 'list'], 20000);
  const installed = new Set();
  const enabled = [];
  for (const line of pl.stdout.split(/\r?\n/)) {
    const m = line.match(/^-\s+(\S+)\s+\((enabled|disabled)/i);
    if (m) {
      installed.add(m[1]);
      if (m[2].toLowerCase() === 'enabled') enabled.push(m[1]);
    }
  }
  for (const p of enabled) { if (!list.includes(p)) await runCmd('agy', ['plugin', 'disable', p], 20000); }
  for (const p of list) { if (installed.has(p) && !enabled.includes(p)) await runCmd('agy', ['plugin', 'enable', p], 20000); }
  const mcp = await runCmd('agy', ['mcp', 'list'], 15000);
  if (mcp.stdout.split(/\r?\n/).some((l) => /(^|\s)rea(\s|:|$)/.test(l) && !/disabled/i.test(l))) {
    await runCmd('agy', ['mcp', 'disable', 'rea'], 15000);
  }
  return `Reset to core: ${list.join(', ')}`;
}

export function ensureSkillsJson(keepExcludes = []) {
  const reqList = Array.isArray(keepExcludes) ? keepExcludes.filter(Boolean) : [];
  if (!reqList.length) return [];
  let obj = {};
  if (fs.existsSync(SKILLS_JSON_PATH)) {
    try { obj = JSON.parse(fs.readFileSync(SKILLS_JSON_PATH, 'utf8')); } catch { obj = {}; }
  }
  const ex = new Set((Array.isArray(obj.exclude) ? obj.exclude : []).map(String).filter((s) => s && s !== 'reverse-engineer-anything'));
  for (const req of reqList) ex.add(req);
  obj.exclude = [...ex];
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(SKILLS_JSON_PATH, JSON.stringify(obj, null, 2), 'utf8');
  return obj.exclude;
}

export async function getPluginsAndBundles(customBundles = {}, corePlugins = []) {
  const pl = await runCmd('agy', ['plugin', 'list'], 20000);
  const plugins = [];
  let cur = null;
  for (const line of pl.stdout.split(/\r?\n/)) {
    const m = line.match(/^-\s+(\S+)\s+\((enabled|disabled)(?:,\s*([^)]+))?\)/i);
    if (m) {
      cur = { name: m[1], enabled: m[2].toLowerCase() === 'enabled', version: m[3] || '', components: '' };
      plugins.push(cur);
    } else if (cur && /Components:\s*(.+)/.test(line)) {
      cur.components = line.replace(/^\s*Components:\s*/, '').trim();
    }
  }
  return { core: Array.isArray(corePlugins) ? corePlugins : [], bundles: BUNDLES, customBundles, plugins };
}

export async function togglePlugins({ plugin, bundle, enable, resetCore, customBundles = {}, corePlugins = [] }) {
  if (resetCore) return { ok: true, message: await resetToCore(corePlugins) };
  if (bundle) {
    const list = Object.prototype.hasOwnProperty.call(customBundles, bundle)
      ? customBundles[bundle]
      : (Object.prototype.hasOwnProperty.call(BUNDLES, bundle) ? BUNDLES[bundle] : null);
    if (!list) return { ok: false, error: `Unknown bundle: ${bundle}` };
    const act = enable ? 'enable' : 'disable';
    for (const p of list) await runCmd('agy', ['plugin', act, p], 20000);
    return { ok: true, message: `${enable ? 'Enabled' : 'Disabled'} bundle '${bundle}'.` };
  }
  if (plugin && /^[A-Za-z0-9._-]+$/.test(plugin)) {
    const act = enable ? 'enable' : 'disable';
    const r = await runCmd('agy', ['plugin', act, plugin], 20000);
    return { ok: r.code === 0, message: `${enable ? 'Enabled' : 'Disabled'} plugin '${plugin}'.`, error: r.code === 0 ? null : r.stderr };
  }
  return { ok: false, error: 'Missing plugin or bundle name.' };
}

export async function getConversations() {
  const r = await runCmd('agy', ['conversations', 'list'], 15000);
  return { ok: r.code === 0, raw: (r.stdout + r.stderr).trim() };
}

export async function getScheduleStatus() {
  const r = await runCmd('powershell.exe', ['-NoProfile', '-Command', `$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; if ($t) { $t.State } else { 'Not scheduled' }`], 15000);
  return (r.stdout || 'Not scheduled').trim() || 'Not scheduled';
}

export async function setSchedule({ enabled, dailyAt = '09:30' }) {
  const psScript = path.join(CONFIG_DIR, 'agy-stars.ps1');
  if (!/^\d{2}:\d{2}$/.test(String(dailyAt))) return { ok: false, error: 'Time must be HH:mm (e.g. 09:30).' };
  const cmd = enabled
    ? `. '${psScript.replace(/'/g, "''")}'; agy-stars schedule -DailyAt '${dailyAt}'`
    : `. '${psScript.replace(/'/g, "''")}'; agy-stars unschedule`;
  const r = await runCmd('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], 20000);
  return { ok: r.code === 0, message: (r.stdout + r.stderr).trim() };
}

export async function notifyChat(chatId, prompt) {
  if (!chatId) return { ok: false, skipped: true, log: 'No chatId bound.' };
  const r = await runCmd('agy', ['--conversation', chatId, '--model', 'gemini-helium-medium', '--mode', 'accept-edits', '-p', prompt], 120000);
  return { ok: r.code === 0, log: (r.stdout + r.stderr).trim().slice(-800) };
}


