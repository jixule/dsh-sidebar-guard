// Client half of the sidebar-guard bundle.
//
// Workspace lock: right-click a workspace → lock/unlock; a locked workspace
// shows a yellow padlock beside its icon and its Delete entry is disabled with
// an explanatory tooltip.
// Session purge: right-click a conversation → 彻底删除; confirm in a native-style
// dialog, then the Host removes the stored conversation from local disk.
window.__ModuleLoader__.load({
  id: 'dsh-sidebar-guard',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let ReactDOM = null
    try { ReactDOM = require('react-dom') } catch { ReactDOM = null }

    const SEP = String.fromCharCode(0)

    /* =====================================================================
     * Workspace lock
     * ===================================================================== */
    const workspaceLock = (function () {
      const STORAGE_KEY = 'dsh.workspace-lock.v1'
      const YELLOW = '#f5b301'
      const LOCK_PATH = 'M12 1a5 5 0 0 0-5 5v3H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-7a3 3 0 0 0-3-3h-1V6a5 5 0 0 0-5-5zm-3 8V6a3 3 0 0 1 6 0v3H9z'
      const TRASH_PATH = 'M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 9zm3 2v9h2v-9H9zm4 0v9h2v-9h-2z'

      function readStored() {
        try {
          const raw = window.localStorage.getItem(STORAGE_KEY)
          const parsed = raw === null ? [] : JSON.parse(raw)
          return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : [])
        } catch {
          return new Set()
        }
      }

      const lockedIds = readStored()
      const subscribers = new Set()

      function persist() {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...lockedIds]))
        } catch {
          /* storage may be unavailable; keep the in-memory state */
        }
      }
      function subscribe(listener) {
        subscribers.add(listener)
        return () => subscribers.delete(listener)
      }
      function notify() {
        for (const listener of [...subscribers]) {
          try { listener() } catch { /* one bad subscriber must not break the rest */ }
        }
      }
      function isLocked(workspaceId) { return lockedIds.has(workspaceId) }
      function setLocked(workspaceId, value) {
        if (value) lockedIds.add(workspaceId)
        else lockedIds.delete(workspaceId)
        persist()
        notify()
      }
      function useLockRevision() {
        const [, setRevision] = React.useState(0)
        React.useEffect(() => subscribe(() => setRevision(value => value + 1)), [])
      }

      function glyph(path, size, color) {
        return h('svg', {
          viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
          style: { display: 'block', flex: 'none' },
        }, h('path', { fill: color, d: path }))
      }
      function LockMenuIcon() { return glyph(LOCK_PATH, 16, 'currentColor') }

      const LOCK_DATA_URL = 'data:image/svg+xml,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="' + YELLOW + '" d="' + LOCK_PATH + '"/></svg>',
      )

      function escapeAttribute(value) {
        return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      }

      function buildStyleText() {
        let text = ''
        for (const workspaceId of lockedIds) {
          const row = '[data-row-key="workspace:' + escapeAttribute(workspaceId) + '"]'
          text += row + '::after{'
            + 'content:"";order:1;flex:0 0 auto;'
            + 'width:16px;height:16px;'
            + 'margin-left:calc(2px - var(--dsh-sidebar-label-gap, 8px));'
            + 'background:url("' + LOCK_DATA_URL + '") center / contain no-repeat;'
            + '}'
            + row + ' > span:nth-child(3){order:2;}'
            + row + ' > span:nth-child(4){order:3;}'
        }
        return text
      }

      function LockBadgeStyles() {
        useLockRevision()
        return h('style', { 'data-sidebar-guard': 'badge-styles' }, buildStyleText())
      }

      const DELETE_HINT = '工作区已上锁，如需删除请先解锁'
      function LockedDeleteRow() {
        return h('div', {
          role: 'menuitem', 'aria-disabled': 'true', title: DELETE_HINT,
          style: {
            display: 'flex', alignItems: 'center', gap: '8px',
            boxSizing: 'border-box', width: '100%',
            marginTop: '4px', padding: '6px 10px', borderRadius: '6px',
            borderTop: '1px solid var(--dsw-alias-border-subtle, rgba(128,128,128,0.28))',
            fontSize: '13px', lineHeight: '20px',
            color: 'var(--dsw-alias-text-disabled, #9aa0a6)',
            cursor: 'not-allowed', userSelect: 'none',
          },
          onClick: event => { event.preventDefault(); event.stopPropagation() },
        }, glyph(TRASH_PATH, 14, 'currentColor'), h('span', null, '删除工作区'))
      }

      function WorkspaceLockMenuContent(props) {
        useLockRevision()
        const target = props === undefined ? undefined : props.target
        if (!target || target.kind !== 'workspace') return null
        const workspaceId = target.value && target.value.workspaceId
        if (workspaceId === undefined || !isLocked(workspaceId)) return null
        return h(LockedDeleteRow)
      }

      /**
       * Wrap remoteAccess.source so a locked workspace reports workspace/delete
       * as unavailable; the shipped Delete entry disappears and our disabled
       * replacement becomes the only one.
       */
      function hideDeleteWhileLocked(ctx) {
        const handle = ctx.get('remoteAccess')
        if (handle === undefined) return () => {}
        const raw = handle[Symbol.for('cordis.original')] ?? handle
        const prototype = Object.getPrototypeOf(raw)
        const hadOwn = Object.prototype.hasOwnProperty.call(raw, 'source')
        const previous = hadOwn ? raw.source : prototype && prototype.source
        if (typeof previous !== 'function') return () => {}

        const callOriginal = (kind, id, action) => previous.call(raw, kind, id, action)
        const wrappers = new Map()
        function wrap(kind, id, action) {
          const key = kind + SEP + id + SEP + action
          let wrapped = wrappers.get(key)
          if (wrapped !== undefined) return wrapped
          const base = callOriginal(kind, id, action)
          wrapped = {
            getSnapshot: () => base.getSnapshot() && !isLocked(id),
            subscribe: listener => {
              const stopBase = base.subscribe(listener)
              const stopStore = subscribe(listener)
              return () => { stopBase(); stopStore() }
            },
          }
          wrappers.set(key, wrapped)
          return wrapped
        }
        const patched = function (kind, id, action) {
          if (kind === 'workspace' && action === 'workspace/delete') return wrap(kind, id, action)
          return callOriginal(kind, id, action)
        }
        try {
          Object.defineProperty(raw, 'source', { value: patched, configurable: true, writable: true })
        } catch {
          return () => {}
        }
        return () => {
          wrappers.clear()
          try {
            if (hadOwn) Object.defineProperty(raw, 'source', { value: previous, configurable: true, writable: true })
            else delete raw.source
          } catch { /* leave the override in place on a hostile object */ }
        }
      }

      const LOCK_MENU_ID = 'sidebar-guard.lock'
      const LOCK_ICON_KEY = 'sidebar-guard.lockIcon'

      function install(ctx) {
        ctx.effect(() => ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
          { name: 'contextMenu.icon', key: LOCK_ICON_KEY }, LockMenuIcon,
        )), 'sidebar-guard: lock icon')

        const lockStateSource = { getSnapshot: () => 0, subscribe: listener => subscribe(listener) }
        ctx.effect(() => ctx.contextMenus.register({
          id: LOCK_MENU_ID,
          target: 'workspace',
          order: 150,
          observe: () => [lockStateSource],
          resolve: target => {
            const locked = isLocked(target.workspaceId)
            return [{
              id: 'lock',
              label: locked ? '解锁工作区' : '锁定工作区',
              icon: { key: LOCK_ICON_KEY },
              run: () => { setLocked(target.workspaceId, !locked) },
            }]
          },
        }), 'sidebar-guard: lock action')

        ctx.effect(() => ctx.slots.inject('contextMenu.content', () => ctx.slots.register(
          { name: 'contextMenu.content', key: 'workspace' }, WorkspaceLockMenuContent,
        )), 'sidebar-guard: locked delete entry')

        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'sidebar-guard-badge', order: 1000 }, LockBadgeStyles,
        )), 'sidebar-guard: row badge')

        ctx.effect(() => hideDeleteWhileLocked(ctx), 'sidebar-guard: delete guard')
      }

      return { install }
    })()

    /* =====================================================================
     * Session purge
     * ===================================================================== */
    const sessionPurge = (function () {
      const DELETE_ENDPOINT = '/api/sidebar-guard/delete'
      const TRASH_PATH = 'M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 9zm3 2v9h2v-9H9zm4 0v9h2v-9h-2z'

      let runtimeCtx
      let dialog = null
      const listeners = new Set()

      function publish() {
        for (const listener of [...listeners]) {
          try { listener() } catch { /* isolate one bad subscriber */ }
        }
      }
      function subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
      function openDialog(sessionId, title) {
        dialog = { sessionId, title: title && title.length > 0 ? title : '该对话', busy: false, error: null }
        publish()
      }
      function patchDialog(patch) {
        if (dialog === null) return
        dialog = { ...dialog, ...patch }
        publish()
      }
      function closeDialog() { dialog = null; publish() }
      function useDialog() {
        const [value, setValue] = React.useState(dialog)
        React.useEffect(() => {
          const listener = () => setValue(dialog)
          listeners.add(listener)
          listener()
          return () => listeners.delete(listener)
        }, [])
        return value
      }

      function TrashIcon() {
        return h('svg', {
          viewBox: '0 0 24 24', width: 16, height: 16, 'aria-hidden': true,
          style: { display: 'block', flex: 'none' },
        }, h('path', { fill: 'currentColor', d: TRASH_PATH }))
      }

      async function confirmDelete() {
        const current = dialog
        if (current === null || current.busy) return
        patchDialog({ busy: true, error: null })
        try {
          const response = await fetch(DELETE_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-sidebar-guard': '1' },
            body: JSON.stringify({ sessionId: current.sessionId }),
          })
          let payload = null
          try { payload = await response.json() } catch { payload = null }
          if (payload !== null && payload.pending === true) {
            closeDialog()
            if (runtimeCtx !== undefined && runtimeCtx.contextMenus !== undefined && typeof runtimeCtx.contextMenus.notify === 'function') {
              runtimeCtx.contextMenus.notify(
                typeof payload.message === 'string'
                  ? payload.message
                  : '该对话正在本次运行中打开，已登记为待删除；重启应用后将自动彻底删除。',
                true,
              )
            }
            return
          }
          if (!response.ok || payload === null || payload.ok !== true) {
            const message = payload !== null && typeof payload.error === 'string'
              ? payload.error
              : response.status === 404
                ? '删除服务不可用（HTTP 404），请重启应用后重试'
                : `删除失败（HTTP ${response.status}）`
            throw new Error(message)
          }
          closeDialog()
          if (runtimeCtx !== undefined) {
            const sessions = runtimeCtx.get('sessions')
            if (sessions !== undefined && typeof sessions.refresh === 'function') {
              void sessions.refresh().catch(() => {})
            }
            if (runtimeCtx.contextMenus !== undefined && typeof runtimeCtx.contextMenus.notify === 'function') {
              runtimeCtx.contextMenus.notify('已彻底删除该对话', true)
            }
          }
        } catch (error) {
          patchDialog({ busy: false, error: error instanceof Error ? error.message : String(error) })
        }
      }

      const buttonBase = {
        appearance: 'none', boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        gap: '4px', height: '36px', padding: '0 14px', border: '0', borderRadius: 'var(--dsw-radius-md)',
        background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
        fontSize: '14px', lineHeight: '22px', color: 'var(--dsw-alias-label-primary)',
        boxShadow: 'inset 0 0 0 0.5px var(--dsw-alias-border-l3)', whiteSpace: 'nowrap',
        transition: 'background-color 120ms ease',
      }

      function HoverButton(props) {
        const [hovered, setHovered] = React.useState(false)
        const disabled = props.disabled === true
        const style = { ...props.style }
        if (hovered && !disabled) style.background = props.hoverBackground
        return h('button', {
          type: 'button', disabled, onClick: props.onClick, 'aria-label': props.ariaLabel,
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style,
        }, props.children)
      }

      function DeleteSessionDialog() {
        const state = useDialog()
        React.useEffect(() => {
          if (state === null) return undefined
          const onKeyDown = (event) => {
            if (event.key === 'Escape' && !state.busy) {
              event.preventDefault()
              event.stopPropagation()
              closeDialog()
            }
          }
          window.addEventListener('keydown', onKeyDown, true)
          return () => window.removeEventListener('keydown', onKeyDown, true)
        }, [state])
        if (state === null) return null
        const stop = (event) => event.stopPropagation()

        const title = h('h2', {
          id: 'sidebar-guard-dialog-title',
          style: { margin: 0, fontSize: '16px', lineHeight: '24px', fontWeight: 500, color: 'var(--dsw-alias-label-primary)' },
        }, '彻底删除对话')

        const closeButton = h(HoverButton, {
          disabled: state.busy, ariaLabel: '关闭',
          onClick: () => { if (!state.busy) closeDialog() },
          hoverBackground: 'var(--dsw-alias-interactive-bg-hover)',
          style: {
            flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: '28px', height: '28px', padding: 0, border: 'none',
            borderRadius: 'var(--dsw-radius-sm)', background: 'transparent',
            color: 'var(--dsw-alias-label-secondary)', cursor: state.busy ? 'default' : 'pointer',
          },
        }, h('svg', {
          viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none',
          stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
        }, h('path', { d: 'M6 6l12 12M18 6L6 18' })))

        const header = h('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '22px 14px 8px 24px' },
        }, title, closeButton)

        const description = h('p', {
          style: {
            margin: 0, padding: '0 24px', fontSize: '14px', lineHeight: '22px', fontWeight: 400,
            color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-word',
          },
        },
        '确定要彻底删除「',
        h('strong', { style: { fontWeight: 500 } }, state.title),
        '」吗？此操作会从本地删除该对话的全部记录，且不可恢复。')

        const errorLine = state.error !== null
          ? h('div', {
              role: 'alert',
              style: { marginTop: '8px', padding: '0 24px', fontSize: '12px', lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary)' },
            }, state.error)
          : null

        const cancelButton = h(HoverButton, {
          disabled: state.busy, onClick: closeDialog,
          hoverBackground: 'var(--dsw-alias-interactive-bg-hover)',
          style: { ...buttonBase, opacity: state.busy ? 0.4 : 1 },
        }, '取消')

        const confirmButton = h(HoverButton, {
          disabled: state.busy, onClick: () => { void confirmDelete() },
          hoverBackground: 'var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent))',
          style: { ...buttonBase, color: 'var(--dsw-alias-state-error-primary)', opacity: state.busy ? 0.4 : 1 },
        }, state.busy ? '正在删除…' : '彻底删除')

        const footer = h('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '20px', padding: '0 24px' },
        }, cancelButton, confirmButton)

        const card = h('div', {
          role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sidebar-guard-dialog-title',
          onPointerDown: stop, onClick: stop,
          style: {
            boxSizing: 'border-box', position: 'relative', zIndex: 1,
            display: 'flex', flexDirection: 'column',
            width: 'min(380px, 100%)', padding: '0 0 24px', overflow: 'hidden',
            border: '0', borderRadius: 'var(--dsw-radius-panel)',
            background: 'var(--dsw-alias-bg-layer-2)',
            boxShadow: 'var(--dsw-elevation-prominent)',
            color: 'var(--dsw-alias-label-primary)', fontFamily: 'inherit',
          },
        }, header, description, errorLine, footer)

        const mask = h('div', {
          'aria-hidden': true,
          onPointerDown: (event) => { if (event.target === event.currentTarget && !state.busy) closeDialog() },
          style: {
            position: 'absolute', top: 'var(--dsh-frame-chrome-top, 0px)', right: 0, bottom: 0, left: 0,
            background: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.3))',
            backdropFilter: 'var(--dsw-mask-blur, blur(2px))',
            WebkitBackdropFilter: 'var(--dsw-mask-blur, blur(2px))',
          },
        })

        const overlay = h('div', {
          role: 'presentation',
          onPointerDown: (event) => { if (event.target === event.currentTarget && !state.busy) closeDialog() },
          style: {
            pointerEvents: 'auto', position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 'max(24px, var(--dsh-frame-overlay-top, 24px)) 24px',
          },
        }, mask, card)

        return ReactDOM !== null && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined'
          ? ReactDOM.createPortal(overlay, document.body)
          : overlay
      }

      function install(ctx) {
        runtimeCtx = ctx
        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
          { name: 'contextMenu.icon', key: 'sidebar-guard.trash' }, TrashIcon,
        ))
        ctx.effect(() => ctx.contextMenus.register({
          id: 'sidebar-guard.delete',
          target: 'session',
          order: 800,
          resolve: target => [{
            id: 'purge',
            label: '彻底删除',
            icon: { key: 'sidebar-guard.trash' },
            danger: true,
            separatorBefore: true,
            afterContent: true,
            run: () => openDialog(target.sessionId, target.displayTitle),
          }],
        }), 'sidebar-guard: delete action')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'sidebar-guard-dialog', order: 1000 }, DeleteSessionDialog,
        ))
      }

      return { install }
    })()

    return {
      inject: ['contextMenus', 'slots', 'sessions', 'remoteAccess'],
      apply(ctx) {
        workspaceLock.install(ctx)
        sessionPurge.install(ctx)
      },
    }
  },
})
