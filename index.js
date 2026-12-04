// Host half of the sidebar-guard bundle.
//
// Serves one loopback-only POST route that permanently deletes a stored
// Session's local artifact directory on behalf of the Client confirmation
// dialog. When the target Agent is still live, it either disposes a tracked
// AgentHandle or records the id for deletion on the next application start.
// Workspace lock needs no Host behavior.
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

export const inject = ['agents', 'sessionPersistence', 'sessions', 'webServer']

const ROUTE_PATH = '/api/sidebar-guard/delete'
const MAX_BODY_BYTES = 64 * 1024
const DISPOSE_TIMEOUT_MS = 5_000

/** Live AgentHandles captured from AgentRegistry.create/resume, keyed by session id. */
const liveHandles = new Map()

function pendingFilePath() {
  const home = process.env.DSH_HOME !== undefined && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
  return join(home, 'sidebar-guard', 'pending-deletes.json')
}

async function loadPendingIds() {
  try {
    const raw = await readFile(pendingFilePath(), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(value => typeof value === 'string' && value.length > 0) : []
  } catch {
    return []
  }
}

async function savePendingIds(ids) {
  const path = pendingFilePath()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(ids), 'utf8')
}

async function enqueuePending(sessionId) {
  const ids = await loadPendingIds()
  if (!ids.includes(sessionId)) {
    ids.push(sessionId)
    await savePendingIds(ids)
  }
}

async function dequeuePending(sessionId) {
  const ids = await loadPendingIds()
  const next = ids.filter(id => id !== sessionId)
  if (next.length !== ids.length) await savePendingIds(next)
}

function writeJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  res.end(JSON.stringify(body))
}

/** Accept only same-origin loopback browser requests carrying our marker header. */
function isSafeLocalRequest(req) {
  const address = req.socket.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const host = req.headers.host
  if (typeof host !== 'string') return false
  let hostUrl
  try { hostUrl = new URL('http://' + host) } catch { return false }
  const hostname = hostUrl.hostname
  if (hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '[::1]') return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin !== undefined) {
    try { if (new URL(origin).host !== hostUrl.host) return false } catch { return false }
  }
  return req.headers['x-sidebar-guard'] === '1'
}

async function readJsonObject(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk
    size += buffer.length
    if (size > limit) return undefined
    chunks.push(buffer)
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function findWebServer(ctx) {
  try {
    const viaGet = ctx.get('webServer')
    if (viaGet !== undefined) return viaGet
  } catch { /* not provided in this composition */ }
  try { return ctx.webServer } catch { return undefined }
}

/**
 * Wrap AgentRegistry.create/resume so every handle it produces is remembered.
 * The handle is the only public capability that can fully tear down an Agent.
 */
function trackAgentHandles(ctx) {
  let registry
  try { registry = ctx.get('agents') } catch { return () => {} }
  if (registry === undefined) return () => {}
  const originalCreate = registry.create
  const originalResume = registry.resume
  if (typeof originalCreate !== 'function' || typeof originalResume !== 'function') return () => {}

  const remember = result => {
    if (result !== null && typeof result === 'object') {
      const id = result.agent !== undefined && result.agent !== null ? result.agent.id : undefined
      if (typeof id === 'string' && typeof result.dispose === 'function') liveHandles.set(id, result)
    }
    return result
  }
  const wrap = original => async function tracked(...args) { return remember(await original.apply(this, args)) }

  let createPatched = false
  try {
    registry.create = wrap(originalCreate)
    createPatched = true
    registry.resume = wrap(originalResume)
  } catch {
    if (createPatched) {
      try { registry.create = originalCreate } catch { /* ignore */ }
    }
    return () => {}
  }
  return () => {
    try { registry.create = originalCreate } catch { /* ignore */ }
    try { registry.resume = originalResume } catch { /* ignore */ }
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('teardown timed out')), ms)
    promise.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) },
    )
  })
}

async function disposeLiveHandle(sessionId, logger) {
  const handle = liveHandles.get(sessionId)
  if (handle === undefined) return false
  try {
    await withTimeout(Promise.resolve(handle.dispose()), DISPOSE_TIMEOUT_MS)
  } catch (error) {
    logger?.warn?.(`sidebar-guard: disposing live session "${sessionId}" failed: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
  liveHandles.delete(sessionId)
  return true
}

export function apply(ctx) {
  const restoreTracking = trackAgentHandles(ctx)
  ctx.effect(() => restoreTracking, 'sidebar-guard: agent handle tracking')

  async function deleteStoredArtifact(sessionId) {
    const snapshot = await ctx.sessionPersistence.stat(sessionId)
    if (snapshot === undefined) return { found: false }
    const location = snapshot.location
    if (location === undefined || typeof location.path !== 'string' || !isAbsolute(location.path)) {
      return { found: false }
    }
    let target = location.path
    try {
      const info = await stat(target)
      if (!info.isDirectory()) target = dirname(target)
    } catch {
      target = dirname(target)
    }
    if (!isAbsolute(target) || target === dirname(target)) {
      throw new Error('拒绝删除不安全的路径')
    }
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    return { found: true }
  }

  async function drainPendingDeletes() {
    const pending = await loadPendingIds()
    if (pending.length === 0) return
    const remaining = []
    for (const sessionId of pending) {
      try {
        if (ctx.sessions.get(sessionId) !== undefined) {
          remaining.push(sessionId)
          continue
        }
        await deleteStoredArtifact(sessionId)
        liveHandles.delete(sessionId)
      } catch (error) {
        ctx.logger?.warn?.(`sidebar-guard: deferred delete of "${sessionId}" failed: ${error instanceof Error ? error.message : String(error)}`)
        remaining.push(sessionId)
      }
    }
    await savePendingIds(remaining)
  }

  async function deleteSessionArtifact(sessionId) {
    // A live Agent owns in-memory state that can rewrite its log. Try to dispose
    // it through a previously captured AgentHandle; otherwise defer the delete
    // until the next application start, when the session is cold.
    if (ctx.sessions.get(sessionId) !== undefined) {
      const disposed = await disposeLiveHandle(sessionId, ctx.logger)
      if (!disposed || ctx.sessions.get(sessionId) !== undefined) {
        await enqueuePending(sessionId)
        return {
          status: 202,
          body: {
            ok: true,
            pending: true,
            message: '该对话正在本次运行中打开，已登记为待删除；重启应用后将自动彻底删除。',
          },
        }
      }
    }

    const result = await deleteStoredArtifact(sessionId)
    await dequeuePending(sessionId)
    if (!result.found) {
      return { status: 404, body: { ok: false, error: '未找到该对话的本地记录' } }
    }
    return { status: 200, body: { ok: true, sessionId } }
  }

  const webServer = findWebServer(ctx)
  if (webServer !== undefined && typeof webServer.register === 'function') {
    const route = {
      kind: 'exact',
      path: ROUTE_PATH,
      handler: async (req, res) => {
        if (!isSafeLocalRequest(req)) {
          writeJson(res, 403, { ok: false, error: 'forbidden' })
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST' })
          res.end()
          return
        }
        const body = await readJsonObject(req, MAX_BODY_BYTES)
        const sessionId = body !== undefined && typeof body.sessionId === 'string' ? body.sessionId : undefined
        if (sessionId === undefined || sessionId.length === 0 || sessionId.length > 200 || !/^[A-Za-z0-9_-]{1,200}$/.test(sessionId)) {
          writeJson(res, 400, { ok: false, error: '无效的会话 ID' })
          return
        }
        try {
          const result = await deleteSessionArtifact(sessionId)
          writeJson(res, result.status, result.body)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          ctx.logger?.warn?.(`sidebar-guard: deleting "${sessionId}" failed: ${message}`)
          writeJson(res, 500, { ok: false, error: message })
        }
      },
    }
    ctx.effect(() => webServer.register(route), 'sidebar-guard: delete route')
  } else {
    ctx.logger?.warn?.('sidebar-guard: webServer unavailable; delete route not registered')
  }

  // Deletes requested while a session was still live in a previous run.
  void drainPendingDeletes().catch(error => {
    ctx.logger?.warn?.(`sidebar-guard: pending deletes failed: ${error instanceof Error ? error.message : String(error)}`)
  })
}
