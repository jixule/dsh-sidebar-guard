// Host half of the sidebar-guard bundle.
//
// Serves one loopback-only POST route that permanently deletes a stored
// Session's local artifact directory on behalf of the Client confirmation
// dialog. Workspace lock needs no Host behavior.
import { rm, stat } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'

export const inject = ['sessionPersistence', 'sessions', 'webServer']

const ROUTE_PATH = '/api/sidebar-guard/delete'
const MAX_BODY_BYTES = 64 * 1024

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

export function apply(ctx) {
  const webServer = findWebServer(ctx)
  if (webServer === undefined || typeof webServer.register !== 'function') {
    ctx.logger?.warn?.('sidebar-guard: webServer unavailable; delete route not registered')
    return
  }

  async function deleteSessionArtifact(sessionId) {
    // A live (opened) Session still owns in-memory state that would rewrite its
    // log; refuse instead of producing a half-deleted conversation.
    if (ctx.sessions.get(sessionId) !== undefined) {
      return { status: 409, body: { ok: false, error: '该对话正在打开，请先切换到其他对话后再试' } }
    }
    const snapshot = await ctx.sessionPersistence.stat(sessionId)
    if (snapshot === undefined) {
      return { status: 404, body: { ok: false, error: '未找到该对话的本地记录' } }
    }
    const location = snapshot.location
    if (location === undefined || typeof location.path !== 'string' || !isAbsolute(location.path)) {
      return { status: 404, body: { ok: false, error: '该对话没有可删除的本地文件' } }
    }
    let target = location.path
    try {
      const info = await stat(target)
      if (!info.isDirectory()) target = dirname(target)
    } catch {
      target = dirname(target)
    }
    if (!isAbsolute(target) || target === dirname(target)) {
      return { status: 400, body: { ok: false, error: '拒绝删除不安全的路径' } }
    }
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    return { status: 200, body: { ok: true, sessionId } }
  }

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
      if (sessionId === undefined || sessionId.length === 0 || sessionId.length > 200 || /[\\/\s]/.test(sessionId)) {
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
}
