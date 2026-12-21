import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  REPO_RE, PROMPT_PREFIX, MANAGED_LISTS, BUNDLES,
  normalizeIsoUtc, isUpdateDue, checkEnvironment,
  readState, saveState, findKeyCI, inferMethod, getInstalledIndex, resolveInstalledStatus,
  scanStars, fetchGitHubLists, createGitHubList, updateGitHubList, deleteGitHubList,
  setRepoStarred, fetchRepoPreview, applyAutoGroup, assignReposToGitHubList, ghRest,
  installRepo, uninstallRepo, resetToCore, ensureSkillsJson, getPluginsAndBundles, togglePlugins,
  getConversations, getScheduleStatus, setSchedule, notifyChat,
} from './core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSRF_TOKEN = crypto.randomBytes(24).toString('hex');
const args = process.argv.slice(2);
const shouldOpen = args.includes('--open');
const portArgIdx = args.indexOf('--port');
const desiredPort = portArgIdx >= 0 ? Number(args[portArgIdx + 1]) : 47291;

const CACHE = {
  ghLists: null,
  pluginsData: null,
  scheduleState: null,
  envCheck: null,
  readme: new Map(),
};
const README_TTL_MS = 10 * 60 * 1000;

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) { reject(new Error('Body too large')); req.destroy(); }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function isLoopbackHost(req) {
  const host = String(req.headers.host || '').toLowerCase();
  return /^127\.0\.0\.1(:\d+)?$/.test(host) || /^localhost(:\d+)?$/.test(host);
}

async function getCachedBootstrap(state, { refreshLists = false, refreshPlugins = false, refreshSchedule = false, refreshEnv = false } = {}) {
  const st = state || readState();
  const tasks = [];
  if (refreshLists || !CACHE.ghLists) {
    tasks.push(fetchGitHubLists().then((r) => { CACHE.ghLists = r; }));
  }
  if (refreshPlugins || !CACHE.pluginsData) {
    tasks.push(getPluginsAndBundles(st.customBundles, st.corePlugins).then((r) => { CACHE.pluginsData = r; }));
  }
  if (refreshSchedule || !CACHE.scheduleState) {
    tasks.push(getScheduleStatus().then((r) => { CACHE.scheduleState = r; }));
  }
  if (refreshEnv || !CACHE.envCheck) {
    tasks.push(checkEnvironment().then((r) => { CACHE.envCheck = r; }));
  }
  if (tasks.length) await Promise.all(tasks);
  if (CACHE.pluginsData) {
    CACHE.pluginsData.customBundles = st.customBundles || {};
    CACHE.pluginsData.core = st.corePlugins || [];
  }
  return {
    state: st,
    env: CACHE.envCheck,
    managedLists: MANAGED_LISTS,
    githubLists: CACHE.ghLists,
    pluginsData: CACHE.pluginsData,
    scheduleState: CACHE.scheduleState,
    corePlugins: st.corePlugins || [],
    keepExcludes: st.keepExcludes || [],
  };
}

const server = http.createServer(async (req, res) => {
  try {
    if (!isLoopbackHost(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden host');
      return;
    }
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const p = url.pathname;

    if (req.method === 'GET' && p === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replaceAll('__AGY_CSRF_TOKEN__', CSRF_TOKEN);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (req.method === 'GET' && p === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8'));
      return;
    }
    if (req.method === 'GET' && p === '/client.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(__dirname, 'client.js'), 'utf8'));
      return;
    }

    if (req.method === 'GET' && p === '/api/bootstrap') {
      const force = url.searchParams.get('refresh') === '1';
      return sendJson(res, 200, await getCachedBootstrap(null, { refreshLists: force, refreshPlugins: force, refreshSchedule: force, refreshEnv: force }));
    }
    if (req.method === 'GET' && p === '/api/conversations') {
      return sendJson(res, 200, await getConversations());
    }
    if (req.method === 'GET' && p === '/api/repos/preview') {
      const repo = String(url.searchParams.get('repo') || '').trim();
      if (!REPO_RE.test(repo)) return sendJson(res, 400, { ok: false, error: 'Invalid repo name.' });
      const cached = CACHE.readme.get(repo.toLowerCase());
      if (cached && (Date.now() - cached.ts) < README_TTL_MS) {
        return sendJson(res, 200, { ...cached.data, cached: true });
      }
      const data = await fetchRepoPreview(repo);
      if (data.ok) CACHE.readme.set(repo.toLowerCase(), { ts: Date.now(), data });
      return sendJson(res, data.ok ? 200 : 404, data);
    }

    if (req.method === 'POST' && p.startsWith('/api/')) {
      const tok = String(req.headers['x-agystars-token'] || '');
      if (tok !== CSRF_TOKEN) return sendJson(res, 403, { ok: false, error: 'Invalid CSRF token' });
      const body = await readJsonBody(req);
      const state = readState();

      if (p === '/api/scan') {
        const sr = await scanStars(state);
        if (!sr.ok) return sendJson(res, 502, sr);
        if (sr.githubLists) CACHE.ghLists = sr.githubLists;
        return sendJson(res, 200, {
          ok: true,
          scanned: sr.scanned,
          added: sr.added,
          removed: sr.removed,
          logs: sr.logs,
          bootstrap: await getCachedBootstrap(state, { refreshPlugins: true }),
        });
      }
      if (p === '/api/repos/add') {
        const repo = String(body.repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
        if (!REPO_RE.test(repo)) return sendJson(res, 400, { ok: false, error: 'Enter a valid owner/repo (e.g. obra/superpowers).' });
        const logs = [];
        let starredOk = false;
        if (body.starOnGitHub) {
          const stRes = await ghRest('PUT', `/user/starred/${repo}`);
          starredOk = Boolean(stRes.ok);
          logs.push(stRes.ok ? `Starred ${repo} on GitHub.` : `Star note: ${stRes.error}`);
        }
        const meta = await ghRest('GET', `/repos/${repo}`);
        const contents = await ghRest('GET', `/repos/${repo}/contents`);
        const names = Array.isArray(contents.data) ? contents.data.map((x) => String(x.name)) : [];
        const markers = names.filter((n) => ['plugin.json', '.claude-plugin', '.antigravity-plugin', 'SKILL.md', 'skills', 'hooks.json', 'mcp.json', 'mcp_config.json'].includes(n));
        const inferred = inferMethod(markers);
        const idx = await getInstalledIndex();
        const inAgy = resolveInstalledStatus(repo, null, idx);
        const key = findKeyCI(state.repos, repo) || repo;
        const decision = body.decision || (body.installNow ? 'approved' : 'pending');
        state.repos[key] = {
          ...(state.repos[key] || {}),
          decision,
          autoSync: decision === 'approved',
          installMethod: body.installMethod || (inferred === 'reference' && decision === 'approved' ? 'agy-plugin' : inferred),
          pluginId: state.repos[key]?.pluginId ?? null,
          skillName: state.repos[key]?.skillName ?? null,
          bundle: state.repos[key]?.bundle || 'standalone',
          detectedKinds: markers,
          pushedAt: normalizeIsoUtc(meta.data?.pushed_at),
          lastSyncedPushedAt: state.repos[key]?.lastSyncedPushedAt ?? null,
          seeded: false,
          description: String(meta.data?.description || state.repos[key]?.description || ''),
          htmlUrl: String(meta.data?.html_url || `https://github.com/${key}`),
          nodeId: meta.data?.node_id || state.repos[key]?.nodeId || null,
          installedInAgy: inAgy,
          isSkillOrPlugin: markers.length > 0 || inferred !== 'reference' || Boolean(inAgy),
          customList: '',
          starredOnGitHub: Boolean(body.starOnGitHub ? starredOk : state.repos[key]?.starredOnGitHub),
          starredAt: state.repos[key]?.starredAt || (starredOk ? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') : null),
          stargazerCount: Number(meta.data?.stargazers_count ?? state.repos[key]?.stargazerCount ?? 0),
          language: String(meta.data?.language || state.repos[key]?.language || ''),
          githubLists: state.repos[key]?.githubLists || [],
        };
        let refreshPlugins = false;
        let refreshLists = false;
        if (body.installNow) {
          const ir = await installRepo(key, state.repos[key]);
          logs.push(`${key}: ${ir.ok ? 'Installed OK' : 'FAILED'} ${ir.log}`);
          if (ir.ok) {
            state.repos[key].lastSyncedPushedAt = normalizeIsoUtc(state.repos[key].pushedAt) || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
            if (state.autoResetCore && state.corePlugins.length > 0) logs.push(await resetToCore(state.corePlugins));
            if (state.keepExcludes.length > 0) ensureSkillsJson(state.keepExcludes);
            refreshPlugins = true;
          }
        }
        saveState(state);
        if (body.customList) {
          const ar = await assignReposToGitHubList(state, { repos: [key], listName: body.customList, action: 'add' });
          logs.push(...(ar.logs || []));
          if (ar.githubLists) CACHE.ghLists = ar.githubLists;
          refreshLists = !ar.githubLists;
        }
        return sendJson(res, 200, { ok: true, repo: key, logs, bootstrap: await getCachedBootstrap(state, { refreshLists, refreshPlugins }) });
      }
      if (p === '/api/repos/set-lists') {
        const repos = Array.isArray(body.repos) ? body.repos : [];
        const listName = String(body.listName || '').trim();
        const action = body.action === 'remove' ? 'remove' : 'add';
        if (!repos.length || !listName) return sendJson(res, 400, { ok: false, error: 'Select repos and a GitHub list.' });
        const ar = await assignReposToGitHubList(state, { repos, listName, action });
        if (!ar.ok) return sendJson(res, 502, ar);
        if (ar.githubLists) CACHE.ghLists = ar.githubLists;
        return sendJson(res, 200, { ok: true, changed: ar.changed, logs: ar.logs, bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/repos/star') {
        const rawRepo = String(body.repo || '').trim();
        if (!REPO_RE.test(rawRepo)) return sendJson(res, 400, { ok: false, error: 'Invalid repo name.' });
        const star = body.star !== false;
        const key = findKeyCI(state.repos, rawRepo) || rawRepo;
        const sr = await setRepoStarred(key, star);
        if (!sr.ok) return sendJson(res, 502, sr);
        const logs = [star ? `Starred ${key} on GitHub.` : `Unstarred ${key} on GitHub.`];
        const e = state.repos[key];
        if (e) {
          if (star) {
            e.starredOnGitHub = true;
            e.starredAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
            if (sr.nodeId) e.nodeId = sr.nodeId;
            if (sr.pushedAt) e.pushedAt = normalizeIsoUtc(sr.pushedAt);
            if (sr.description) e.description = sr.description;
            if (sr.htmlUrl) e.htmlUrl = sr.htmlUrl;
          } else if (e.installedInAgy || e.decision === 'approved') {
            e.starredOnGitHub = false;
            e.nodeId = null;
            e.githubLists = [];
          } else {
            delete state.repos[key];
          }
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, logs, bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/repos/install') {
        const repos = Array.isArray(body.repos) ? body.repos : [];
        const logs = [];
        const installed = [];
        const failed = [];
        for (const rName of repos) {
          const key = findKeyCI(state.repos, rName);
          if (!key) continue;
          const e = state.repos[key];
          e.decision = 'approved';
          e.autoSync = true;
          if (e.installMethod === 'reference') e.installMethod = 'agy-plugin';
          const ir = await installRepo(key, e);
          logs.push(`${key}: ${ir.ok ? 'Updated/Installed OK' : 'FAILED'} ${ir.log ? '- ' + ir.log : ''}`);
          if (ir.ok) {
            e.lastSyncedPushedAt = normalizeIsoUtc(e.pushedAt) || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
            installed.push(key);
          } else {
            failed.push({ repo: key, error: ir.log || 'Install failed' });
          }
        }
        if (installed.length > 0) {
          if (state.autoResetCore && state.corePlugins.length > 0) logs.push(await resetToCore(state.corePlugins));
          if (state.keepExcludes.length > 0) ensureSkillsJson(state.keepExcludes);
          const idx = await getInstalledIndex();
          for (const k of installed) state.repos[k].installedInAgy = resolveInstalledStatus(k, state.repos[k], idx);
          state.lastSyncUtc = new Date().toISOString();
        }
        saveState(state);
        const boot = await getCachedBootstrap(state, { refreshPlugins: installed.length > 0 });
        if (installed.length === 0 && failed.length > 0) {
          return sendJson(res, 502, {
            ok: false,
            error: failed.map((f) => `${f.repo}: ${f.error}`).join('; '),
            installed,
            failed,
            logs,
            bootstrap: boot,
          });
        }
        return sendJson(res, 200, { ok: true, installed, failed, logs, bootstrap: boot });
      }
      if (p === '/api/repos/uninstall') {
        const rawRepo = String(body.repo || '').trim();
        if (!REPO_RE.test(rawRepo)) return sendJson(res, 400, { ok: false, error: 'Invalid repo name.' });
        const key = findKeyCI(state.repos, rawRepo);
        if (!key) return sendJson(res, 404, { ok: false, error: 'Repo not found in state.' });
        const e = state.repos[key];
        const ur = await uninstallRepo(key, e);
        if (!ur.ok) return sendJson(res, 502, { ok: false, error: ur.log, logs: [ur.log] });
        e.installedInAgy = '';
        e.autoSync = false;
        e.decision = 'pending';
        saveState(state);
        return sendJson(res, 200, {
          ok: true,
          logs: [`${key}: ${ur.log}`],
          bootstrap: await getCachedBootstrap(state, { refreshPlugins: true }),
        });
      }
      if (p === '/api/sync') {
        const dryRun = Boolean(body.dryRun);
        const force = Boolean(body.force);
        const logs = [];
        const updated = [];
        const failed = [];
        let pendingCount = 0;
        for (const [k, e] of Object.entries(state.repos)) {
          if (e.decision === 'pending') pendingCount++;
          if (!e.autoSync || e.installMethod === 'reference') continue;
          const due = force || isUpdateDue(e);
          if (!due) continue;
          if (dryRun) {
            logs.push(`[DRY-RUN] Would update ${k} via ${e.installMethod}`);
            updated.push(k);
          } else {
            const ir = await installRepo(k, e);
            logs.push(`${k}: ${ir.ok ? 'Updated OK' : 'FAILED'} ${ir.log ? '- ' + ir.log : ''}`);
            if (ir.ok) {
              e.lastSyncedPushedAt = normalizeIsoUtc(e.pushedAt) || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
              updated.push(k);
            } else {
              failed.push({ repo: k, error: ir.log || 'Update failed' });
            }
          }
        }
        if (!updated.length && !failed.length) logs.push('All approved autoSync repos are up to date.');
        if (!dryRun && updated.length > 0) {
          if (state.autoResetCore && state.corePlugins.length > 0) logs.push(await resetToCore(state.corePlugins));
          if (state.keepExcludes.length > 0) ensureSkillsJson(state.keepExcludes);
          state.lastSyncUtc = new Date().toISOString();
          saveState(state);
        } else if (dryRun) {
          if (state.autoResetCore && state.corePlugins.length > 0) logs.push(`[DRY-RUN] Would reset to core: ${state.corePlugins.join(', ')}`);
          if (state.keepExcludes.length > 0) logs.push(`[DRY-RUN] Would preserve skills.json excludes: ${state.keepExcludes.join(', ')}`);
        }
        const guidePart = state.guidePath ? `; guidePath=${state.guidePath}` : '';
        const prompt = `${PROMPT_PREFIX} agy-stars sync summary: updated=[${updated.length ? updated.join(', ') : 'none'}]; failed=[${failed.length ? failed.map((f) => f.repo).join(', ') : 'none'}]; pending=${pendingCount}${guidePart}. Review updates and update README.md only if needed.`;
        if (!dryRun && updated.length > 0 && state.chatId) {
          const nr = await notifyChat(state.chatId, prompt);
          logs.push(nr.ok ? 'Notified dedicated Antigravity chat.' : `Chat notify: ${nr.log}`);
        } else if (dryRun) {
          logs.push(`[DRY-RUN] Prompt preview: ${prompt}`);
        }
        const boot = await getCachedBootstrap(state, { refreshPlugins: !dryRun && updated.length > 0 });
        return sendJson(res, failed.length > 0 && updated.length === 0 ? 502 : 200, {
          ok: failed.length === 0 || updated.length > 0,
          updated,
          failed,
          logs,
          bootstrap: boot,
        });
      }
      if (p === '/api/lists/create') {
        const name = String(body.name || '').trim();
        if (!name) return sendJson(res, 400, { ok: false, error: 'List name is required.' });
        const cr = await createGitHubList({ name, description: String(body.description || ''), isPrivate: Boolean(body.isPrivate) });
        if (!cr.ok) return sendJson(res, 502, cr);
        return sendJson(res, 200, { ok: true, logs: [`Created GitHub Star List: ${name}`], bootstrap: await getCachedBootstrap(state, { refreshLists: true }) });
      }
      if (p === '/api/lists/update') {
        const listId = String(body.listId || '').trim();
        const oldName = String(body.oldName || '').trim();
        const name = String(body.name || '').trim();
        if (!listId || !name) return sendJson(res, 400, { ok: false, error: 'List ID and name are required.' });
        if (Object.prototype.hasOwnProperty.call(MANAGED_LISTS, oldName)) {
          return sendJson(res, 400, { ok: false, error: 'Managed Antigravity lists cannot be renamed.' });
        }
        const ur = await updateGitHubList({ listId, name, description: String(body.description || ''), isPrivate: Boolean(body.isPrivate) });
        if (!ur.ok) return sendJson(res, 502, ur);
        if (oldName && oldName !== name) {
          for (const e of Object.values(state.repos)) {
            e.githubLists = (e.githubLists || []).map((ln) => (ln === oldName ? name : ln));
          }
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, logs: [`Updated GitHub Star List: ${name}`], bootstrap: await getCachedBootstrap(state, { refreshLists: true }) });
      }
      if (p === '/api/lists/delete') {
        const listId = String(body.listId || '').trim();
        const name = String(body.name || '').trim();
        if (!listId) return sendJson(res, 400, { ok: false, error: 'List ID is required.' });
        if (Object.prototype.hasOwnProperty.call(MANAGED_LISTS, name)) {
          return sendJson(res, 400, { ok: false, error: 'Managed Antigravity lists cannot be deleted.' });
        }
        const dr = await deleteGitHubList({ listId });
        if (!dr.ok) return sendJson(res, 502, dr);
        if (name) {
          for (const e of Object.values(state.repos)) {
            e.githubLists = (e.githubLists || []).filter((ln) => ln !== name);
          }
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, logs: [`Deleted GitHub Star List: ${name || listId}`], bootstrap: await getCachedBootstrap(state, { refreshLists: true }) });
      }
      if (p === '/api/lists/autogroup') {
        const mode = body.mode === 'all' ? 'all' : 'unlisted';
        const dryRun = Boolean(body.dryRun);
        const ag = await applyAutoGroup(state, { mode, dryRun });
        if (!ag.ok) return sendJson(res, 502, ag);
        if (!dryRun && ag.githubLists) CACHE.ghLists = ag.githubLists;
        return sendJson(res, 200, dryRun ? ag : { ...ag, bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/bundles/save') {
        const name = String(body.name || '').trim();
        const plugins = Array.isArray(body.plugins) ? [...new Set(body.plugins.map(String).filter((x) => /^[A-Za-z0-9._-]+$/.test(x)))] : [];
        if (!name || name.length > 40) return sendJson(res, 400, { ok: false, error: 'Bundle name is required (max 40 chars).' });
        if (name.toLowerCase() === 'core' || Object.prototype.hasOwnProperty.call(BUNDLES, name)) {
          return sendJson(res, 400, { ok: false, error: `Cannot overwrite built-in bundle "${name}".` });
        }
        if (!plugins.length) return sendJson(res, 400, { ok: false, error: 'Pick at least one plugin for the bundle.' });
        state.customBundles[name] = plugins;
        saveState(state);
        return sendJson(res, 200, { ok: true, logs: [`Saved custom bundle "${name}" (${plugins.length} plugin(s)).`], bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/bundles/delete') {
        const name = String(body.name || '').trim();
        if (!name || !Object.prototype.hasOwnProperty.call(state.customBundles, name)) {
          return sendJson(res, 404, { ok: false, error: `Custom bundle not found: ${name}` });
        }
        delete state.customBundles[name];
        saveState(state);
        return sendJson(res, 200, { ok: true, logs: [`Deleted custom bundle "${name}".`], bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/core/save') {
        const plugins = Array.isArray(body.plugins) ? [...new Set(body.plugins.map(String).filter((x) => /^[A-Za-z0-9._-]+$/.test(x)))] : [];
        state.corePlugins = plugins;
        saveState(state);
        return sendJson(res, 200, { ok: true, logs: [`Saved Core plugins (${plugins.length}).`], bootstrap: await getCachedBootstrap(state) });
      }
      if (p === '/api/plugins/toggle') {
        if (body.resetCore && (!state.corePlugins || !state.corePlugins.length)) {
          return sendJson(res, 400, { ok: false, error: 'Set your Core plugins first (click Edit Core).' });
        }
        const tr = await togglePlugins({ ...body, customBundles: state.customBundles, corePlugins: state.corePlugins });
        return sendJson(res, tr.ok ? 200 : 400, {
          ...tr,
          logs: [tr.message || tr.error],
          bootstrap: await getCachedBootstrap(state, { refreshPlugins: true }),
        });
      }
      if (p === '/api/settings') {
        if (typeof body.chatId === 'string') state.chatId = body.chatId.trim();
        if (typeof body.guidePath === 'string') state.guidePath = body.guidePath.trim();
        if (typeof body.autoResetCore === 'boolean') state.autoResetCore = body.autoResetCore;
        saveState(state);
        const logs = ['Saved settings.'];
        let refreshSchedule = false;
        if (typeof body.scheduleEnabled === 'boolean') {
          const sr = await setSchedule({ enabled: body.scheduleEnabled, dailyAt: body.dailyAt || '09:30' });
          logs.push(sr.message || (sr.ok ? 'Schedule updated.' : sr.error));
          refreshSchedule = true;
        }
        return sendJson(res, 200, { ok: true, logs, bootstrap: await getCachedBootstrap(state, { refreshSchedule }) });
      }
      if (p === '/api/shutdown') {
        sendJson(res, 200, { ok: true });
        setTimeout(() => process.exit(0), 200);
        return;
      }
    }
    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err?.message || 'Internal server error' });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && desiredPort !== 0) {
    server.listen(0, '127.0.0.1');
  } else {
    console.error('Server error:', err.message);
    process.exit(1);
  }
});

server.listen(desiredPort, '127.0.0.1', () => {
  const addr = server.address();
  const url = `http://127.0.0.1:${addr.port}`;
  console.log(`AgyStars running at ${url}`);
  if (shouldOpen) {
    spawn('cmd.exe', ['/d', '/c', 'start', '', url], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
  }
});
