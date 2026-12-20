import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  REPO_RE, PROMPT_PREFIX, CORE_PLUGINS, KEEP_EXCLUDES, MANAGED_LISTS,
  normalizeIsoUtc, isUpdateDue,
  readState, saveState, findKeyCI, inferMethod, getInstalledIndex, resolveInstalledStatus,
  scanStars, fetchGitHubLists, createGitHubList, updateGitHubList, deleteGitHubList, setRepoStarred, syncGitHubLists, ghRest,
  installRepo, resetToCore, ensureSkillsJson, getPluginsAndBundles, togglePlugins,
  getConversations, getScheduleStatus, setSchedule, notifyChat,
} from './core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSRF_TOKEN = crypto.randomBytes(24).toString('hex');
const args = process.argv.slice(2);
const shouldOpen = args.includes('--open');
const portArgIdx = args.indexOf('--port');
const desiredPort = portArgIdx >= 0 ? Number(args[portArgIdx + 1]) : 47291;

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

async function buildBootstrap() {
  const state = readState();
  const [ghLists, pluginsData, scheduleState] = await Promise.all([
    fetchGitHubLists(),
    getPluginsAndBundles(),
    getScheduleStatus(),
  ]);
  return {
    state,
    managedLists: MANAGED_LISTS,
    githubLists: ghLists,
    pluginsData,
    scheduleState,
    corePlugins: CORE_PLUGINS,
    keepExcludes: KEEP_EXCLUDES,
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
      return sendJson(res, 200, await buildBootstrap());
    }
    if (req.method === 'GET' && p === '/api/conversations') {
      return sendJson(res, 200, await getConversations());
    }

    if (req.method === 'POST' && p.startsWith('/api/')) {
      const tok = String(req.headers['x-agystars-token'] || '');
      if (tok !== CSRF_TOKEN) return sendJson(res, 403, { ok: false, error: 'Invalid CSRF token' });
      const body = await readJsonBody(req);
      const state = readState();

      if (p === '/api/scan') {
        const sr = await scanStars(state);
        if (!sr.ok) return sendJson(res, 502, sr);
        const lr = body.skipLists ? { ok: true, logs: [] } : await syncGitHubLists(state, { dryRun: false });
        return sendJson(res, 200, { ok: true, scanned: sr.scanned, added: sr.added, removed: sr.removed, listSync: lr, logs: [...sr.logs, ...(lr.logs || [])], bootstrap: await buildBootstrap() });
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
          pushedAt: meta.data?.pushed_at || null,
          lastSyncedPushedAt: state.repos[key]?.lastSyncedPushedAt ?? null,
          seeded: false,
          description: String(meta.data?.description || state.repos[key]?.description || ''),
          htmlUrl: String(meta.data?.html_url || `https://github.com/${key}`),
          nodeId: meta.data?.node_id || state.repos[key]?.nodeId || null,
          installedInAgy: inAgy,
          isSkillOrPlugin: markers.length > 0 || inferred !== 'reference' || Boolean(inAgy),
          customList: String(body.customList || ''),
          starredOnGitHub: Boolean(body.starOnGitHub ? starredOk : state.repos[key]?.starredOnGitHub),
        };
        if (body.installNow) {
          const ir = await installRepo(key, state.repos[key]);
          logs.push(`${key}: ${ir.ok ? 'Installed' : 'Install failed'} ${ir.log}`);
          if (ir.ok) {
            state.repos[key].lastSyncedPushedAt = state.repos[key].pushedAt;
            logs.push(await resetToCore());
            ensureSkillsJson();
          }
        }
        saveState(state);
        const lr = await syncGitHubLists(state, { dryRun: false });
        logs.push(...(lr.logs || []));
        return sendJson(res, 200, { ok: true, repo: key, logs, bootstrap: await buildBootstrap() });
      }
      if (p === '/api/repos/update') {
        const list = Array.isArray(body.repos) ? body.repos : [];
        const dropCustomFor = new Map();
        let changed = 0;
        for (const rName of list) {
          const key = findKeyCI(state.repos, rName);
          if (!key) continue;
          const e = state.repos[key];
          if (body.decision) {
            e.decision = body.decision;
            e.autoSync = body.decision === 'approved';
            if (body.decision === 'approved' && e.installMethod === 'reference') e.installMethod = 'agy-plugin';
          }
          if (typeof body.autoSync === 'boolean') e.autoSync = body.autoSync;
          if (typeof body.customList === 'string') {
            if (e.customList && !Object.prototype.hasOwnProperty.call(MANAGED_LISTS, e.customList) && e.customList !== body.customList) {
              dropCustomFor.set(key.toLowerCase(), e.customList);
            }
            e.customList = body.customList;
          }
          if (body.installMethod) e.installMethod = body.installMethod;
          changed++;
        }
        saveState(state);
        const lr = body.syncLists ? await syncGitHubLists(state, { dryRun: false, dropCustomFor }) : { ok: true, logs: [] };
        return sendJson(res, 200, { ok: true, changed, logs: [`Updated ${changed} repo(s).`, ...(lr.logs || [])], bootstrap: await buildBootstrap() });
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
            if (sr.nodeId) e.nodeId = sr.nodeId;
            if (sr.pushedAt) e.pushedAt = sr.pushedAt;
            if (sr.description) e.description = sr.description;
            if (sr.htmlUrl) e.htmlUrl = sr.htmlUrl;
          } else if (e.installedInAgy || e.decision === 'approved') {
            e.starredOnGitHub = false;
            e.nodeId = null;
          } else {
            delete state.repos[key];
          }
          saveState(state);
        }
        if (star && e) {
          const lr = await syncGitHubLists(state, { dryRun: false });
          logs.push(...(lr.logs || []));
        }
        return sendJson(res, 200, { ok: true, logs, bootstrap: await buildBootstrap() });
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
          logs.push(await resetToCore());
          ensureSkillsJson();
          const idx = await getInstalledIndex();
          for (const k of installed) state.repos[k].installedInAgy = resolveInstalledStatus(k, state.repos[k], idx);
          state.lastSyncUtc = new Date().toISOString();
        }
        saveState(state);
        const lr = await syncGitHubLists(state, { dryRun: false });
        logs.push(...(lr.logs || []));
        if (installed.length === 0 && failed.length > 0) {
          return sendJson(res, 502, {
            ok: false,
            error: failed.map((f) => `${f.repo}: ${f.error}`).join('; '),
            installed,
            failed,
            logs,
            bootstrap: await buildBootstrap(),
          });
        }
        return sendJson(res, 200, { ok: true, installed, failed, logs, bootstrap: await buildBootstrap() });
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
        if (!dryRun) {
          logs.push(await resetToCore());
          ensureSkillsJson();
          state.lastSyncUtc = new Date().toISOString();
          saveState(state);
        } else {
          logs.push(`[DRY-RUN] Would reset to core: ${CORE_PLUGINS.join(', ')}`);
          logs.push(`[DRY-RUN] Would preserve skills.json excludes: ${KEEP_EXCLUDES.join(', ')}`);
        }
        const prompt = `${PROMPT_PREFIX} agy-stars sync summary: updated=[${updated.length ? updated.join(', ') : 'none'}]; failed=[${failed.length ? failed.map((f) => f.repo).join(', ') : 'none'}]; pending=${pendingCount}; guidePath=${state.guidePath}. Review updates and update README.md only if needed.`;
        if (!dryRun && updated.length > 0 && state.chatId) {
          const nr = await notifyChat(state.chatId, prompt);
          logs.push(nr.ok ? 'Notified dedicated Antigravity chat.' : `Chat notify: ${nr.log}`);
        } else if (dryRun) {
          logs.push(`[DRY-RUN] Prompt preview: ${prompt}`);
        }
        return sendJson(res, failed.length > 0 && updated.length === 0 ? 502 : 200, {
          ok: failed.length === 0 || updated.length > 0,
          updated,
          failed,
          logs,
          bootstrap: await buildBootstrap(),
        });
      }
      if (p === '/api/lists/create') {
        const name = String(body.name || '').trim();
        if (!name) return sendJson(res, 400, { ok: false, error: 'List name is required.' });
        const cr = await createGitHubList({ name, description: String(body.description || ''), isPrivate: Boolean(body.isPrivate) });
        if (!cr.ok) return sendJson(res, 502, cr);
        return sendJson(res, 200, { ok: true, logs: [`Created GitHub Star List: ${name}`], bootstrap: await buildBootstrap() });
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
            if (e.customList === oldName) e.customList = name;
          }
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, logs: [`Updated GitHub Star List: ${name}`], bootstrap: await buildBootstrap() });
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
            if (e.customList === name) e.customList = '';
          }
          saveState(state);
        }
        return sendJson(res, 200, { ok: true, logs: [`Deleted GitHub Star List: ${name || listId}`], bootstrap: await buildBootstrap() });
      }
      if (p === '/api/lists/sync') {
        const lr = await syncGitHubLists(state, { dryRun: Boolean(body.dryRun) });
        return sendJson(res, lr.ok ? 200 : 502, { ...lr, bootstrap: await buildBootstrap() });
      }
      if (p === '/api/plugins/toggle') {
        const tr = await togglePlugins(body);
        return sendJson(res, tr.ok ? 200 : 400, { ...tr, logs: [tr.message || tr.error], bootstrap: await buildBootstrap() });
      }
      if (p === '/api/settings') {
        if (typeof body.chatId === 'string') state.chatId = body.chatId.trim();
        if (typeof body.guidePath === 'string' && body.guidePath.trim()) state.guidePath = body.guidePath.trim();
        saveState(state);
        const logs = ['Saved settings.'];
        if (typeof body.scheduleEnabled === 'boolean') {
          const sr = await setSchedule({ enabled: body.scheduleEnabled, dailyAt: body.dailyAt || '09:30' });
          logs.push(sr.message || (sr.ok ? 'Schedule updated.' : sr.error));
        }
        return sendJson(res, 200, { ok: true, logs, bootstrap: await buildBootstrap() });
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
