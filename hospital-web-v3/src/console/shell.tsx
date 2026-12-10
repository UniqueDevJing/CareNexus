import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowRight,
  Command as CommandIcon,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  Type,
  X
} from 'lucide-react'
import type { Role, User } from '../lib/types'
import { AgentLine, Key, Pill } from './primitives'
import { useOutlineSpy } from './theme'
import { cn } from '../lib/cn'

/* ============================================================================
   外壳 —— 三层：命令条（全局）/ 工作区（病案脊 · 主面 · 大纲）/ 动作坞
   整套外壳服务一个判断：医生在同一屏里读完一条病案并做出决定，不需要换页。
   ========================================================================== */

export interface OutlineItem {
  id: string
  label: string
  tone?: 'critical' | 'caution' | 'signal' | 'verified'
}

export interface NavTab {
  key: string
  label: string
  icon?: ReactNode
  active?: boolean
  onClick?: () => void
}

const ROLE_LABEL: Record<Role, string> = {
  doctor: '临床判断台',
  patient: '我的就医',
  receptionist: '门诊服务台',
  triage_nurse: '风险分流台',
  clinical_lead: '临床治理台',
  ops_admin: '平台运营台'
}

export function AppShell({
  user,
  nav,
  agentState = 'idle',
  agentLabel,
  banner,
  onLogout,
  theme,
  onToggleTheme,
  careToggle,
  search,
  children
}: {
  user: User
  nav: NavTab[]
  agentState?: 'idle' | 'busy' | 'degraded' | 'down'
  agentLabel?: string
  banner?: ReactNode
  onLogout?: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  careToggle?: { on: boolean; toggle: () => void }
  search?: ReactNode
  children: ReactNode
}) {
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const paletteItems = useMemo(
    () =>
      nav.map(item => ({
        key: item.key,
        label: `前往 ${item.label}`,
        hint: '切换工作区',
        icon: item.icon,
        run: () => {
          item.onClick?.()
          setPaletteOpen(false)
        }
      })),
    [nav]
  )

  return (
    <div className="cx-app">
      <a className="cx-skip" href="#cx-main-content">跳到主要内容</a>

      <header className="cx-bar">
        <div className="cx-brand">
          <span className="cx-brand-mark" aria-hidden="true">CN</span>
          <span className="cx-brand-name">CareNexus</span>
          <span className="cx-brand-role">{ROLE_LABEL[user.role]}</span>
        </div>

        <nav className="cx-bar-nav" aria-label="工作区">
          {nav.map(item => (
            <button
              key={item.key}
              type="button"
              className="cx-bar-tab"
              data-active={item.active ? 'true' : undefined}
              aria-current={item.active ? 'page' : undefined}
              onClick={item.onClick}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="cx-bar-spacer" />

        {search}

        <div className="cx-bar-actions">
          <button type="button" className="cx-btn" data-size="sm" data-variant="quiet" onClick={() => setPaletteOpen(true)}>
            <Search aria-hidden="true" />
            <span className="faint" style={{ marginRight: 2 }}>搜索与跳转</span>
            <Key>⌘K</Key>
          </button>

          {agentLabel ? <AgentLine state={agentState}>{agentLabel}</AgentLine> : null}

          {careToggle ? (
            <button
              type="button"
              className="cx-iconbtn"
              aria-pressed={careToggle.on}
              aria-label={careToggle.on ? '关闭大字模式' : '开启大字模式'}
              title={careToggle.on ? '关闭大字模式' : '开启大字模式'}
              onClick={careToggle.toggle}
              style={careToggle.on ? { color: 'var(--signal)' } : undefined}
            >
              <Type />
            </button>
          ) : null}

          <button
            type="button"
            className="cx-iconbtn"
            aria-label={theme === 'dark' ? '切换到亮色' : '切换到暗色'}
            title={theme === 'dark' ? '切换到亮色' : '切换到暗色'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>

          <UserMenu user={user} onLogout={onLogout} />
        </div>
      </header>

      {banner}

      {children}

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
    </div>
  )
}

/* ---------------------------------------------------------------- 用户菜单 */
function UserMenu({ user, onLogout }: { user: User; onLogout?: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="cx-iconbtn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`账号 ${user.name}`}
        onClick={() => setOpen(v => !v)}
      >
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 'var(--r-full)',
            background: 'var(--surface-hover)',
            border: '1px solid var(--line-strong)',
            display: 'grid',
            placeItems: 'center',
            fontSize: 10,
            fontWeight: 600,
            color: 'var(--ink-secondary)'
          }}
          aria-hidden="true"
        >
          {user.name.slice(0, 1)}
        </span>
      </button>
      {open ? (
        <div
          role="menu"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 6px)',
            minWidth: 208,
            background: 'var(--surface)',
            border: '1px solid var(--line-strong)',
            borderRadius: 'var(--r-md)',
            boxShadow: 'var(--shadow-pop)',
            padding: 'var(--s3)',
            zIndex: 90
          }}
        >
          <div style={{ padding: 'var(--s3) var(--s4)' }}>
            <div className="strong" style={{ fontSize: 'var(--fs-sm)' }}>{user.name}</div>
            <div className="t-meta" style={{ marginTop: 1 }}>{user.username}</div>
            <div style={{ marginTop: 'var(--s3)' }}>
              <Pill variant="outline" noDot>{ROLE_LABEL[user.role]}</Pill>
            </div>
          </div>
          <div style={{ height: 1, background: 'var(--line)', margin: 'var(--s3) 0' }} />
          <button
            type="button"
            role="menuitem"
            className="cx-bar-tab"
            style={{ width: '100%', color: 'var(--critical)' }}
            onClick={() => { setOpen(false); onLogout?.() }}
          >
            <LogOut style={{ width: 14, height: 14 }} aria-hidden="true" />
            退出登录
          </button>
        </div>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------- 命令面板 */
type PaletteItem = { key: string; label: string; hint: string; icon?: ReactNode; run: () => void }

export function CommandPalette({
  open,
  onOpenChange,
  items
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: PaletteItem[]
}) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(item => item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q))
  }, [items, query])

  useEffect(() => { if (open) { setQuery(''); setCursor(0) } }, [open])
  useEffect(() => { if (cursor >= filtered.length) setCursor(0) }, [filtered, cursor])

  if (!open) return null

  return (
    <div className="cx-cmd-scrim" role="presentation" onMouseDown={() => onOpenChange(false)}>
      <div
        className="cx-cmd"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        onMouseDown={event => event.stopPropagation()}
      >
        <input
          className="cx-cmd-input"
          autoFocus
          value={query}
          placeholder="去哪里、做什么…"
          aria-label="搜索"
          onChange={event => { setQuery(event.target.value); setCursor(0) }}
          onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); onOpenChange(false) }
            if (event.key === 'ArrowDown') { event.preventDefault(); setCursor(c => Math.min(c + 1, filtered.length - 1)) }
            if (event.key === 'ArrowUp') { event.preventDefault(); setCursor(c => Math.max(c - 1, 0)) }
            if (event.key === 'Enter') {
              event.preventDefault()
              filtered[cursor]?.run()
            }
          }}
        />
        <div className="cx-cmd-list">
          {filtered.length === 0 ? (
            <div style={{ padding: 'var(--s6)', textAlign: 'center', color: 'var(--ink-tertiary)', fontSize: 'var(--fs-sm)' }}>
              没有匹配项
            </div>
          ) : (
            filtered.map((item, index) => (
              <button
                key={item.key}
                type="button"
                className="cx-cmd-item"
                data-active={index === cursor ? 'true' : undefined}
                onMouseEnter={() => setCursor(index)}
                onClick={item.run}
              >
                {item.icon ?? <CommandIcon />}
                {item.label}
                <span className="cx-cmd-hint">{item.hint}</span>
              </button>
            ))
          )}
        </div>
        <div
          style={{
            borderTop: '1px solid var(--line)',
            padding: 'var(--s3) var(--s5)',
            display: 'flex',
            gap: 'var(--s5)',
            background: 'var(--canvas-gutter)'
          }}
        >
          <span className="cx-hint"><Key>↑</Key><Key>↓</Key> 选择</span>
          <span className="cx-hint"><Key>⏎</Key> 执行</span>
          <span className="cx-hint"><Key>esc</Key> 关闭</span>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ 病案脊 */
export function Spine({
  title,
  count,
  children,
  mobileOpen,
  onMobileClose
}: {
  title: string
  count?: number
  children: ReactNode
  mobileOpen?: boolean
  onMobileClose?: () => void
}) {
  return (
    <aside
      className="cx-spine"
      data-mobile={mobileOpen ? 'open' : undefined}
      aria-label={title}
    >
      <div className="cx-spine-head">
        <div className="cx-spine-title">
          {title}
          {count !== undefined ? <span className="cx-spine-count">{count}</span> : null}
        </div>
        {mobileOpen ? (
          <button type="button" className="cx-iconbtn" aria-label="关闭列表" onClick={onMobileClose}>
            <X />
          </button>
        ) : null}
      </div>
      <div className="cx-spine-scroll">{children}</div>
    </aside>
  )
}

export function SpineToggle({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="cx-iconbtn cx-spine-toggle" aria-label={label} onClick={onClick}>
      <Menu />
    </button>
  )
}

/* --------------------------------------------------------------- 大纲 */
export function Outline({ items }: { items: OutlineItem[] }) {
  const ids = useMemo(() => items.map(item => item.id), [items])
  const active = useOutlineSpy(ids)

  if (!items.length) return null

  return (
    <aside className="cx-outline" aria-label="本文快速定位">
      <div className="cx-outline-head">本文</div>
      {items.map(item => (
        <a
          key={item.id}
          className="cx-outline-item"
          href={`#${item.id}`}
          data-active={active === item.id ? 'true' : undefined}
          data-tone={item.tone}
          onClick={event => {
            event.preventDefault()
            document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          <span className="cx-outline-dot" aria-hidden="true" />
          {item.label}
        </a>
      ))}
    </aside>
  )
}

/* -------------------------------------------------------------- 动作坞 */
export function Dock({ primary, hints, children }: { primary?: ReactNode; hints?: Array<{ key: string; label: string }>; children?: ReactNode }) {
  return (
    <div className="cx-dock">
      {children}
      {primary}
      {hints?.length ? (
        <div className="cx-dock-hints">
          {hints.map(hint => (
            <span className="cx-hint" key={hint.key}>
              <Key>{hint.key}</Key>
              {hint.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- 抽屉 */
export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  footer
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="cx-scrim" />
        <Dialog.Content className="cx-sheet" aria-describedby={undefined}>
          <div className="cx-sheet-head">
            <Dialog.Title className="cx-sheet-title">{title}</Dialog.Title>
            <div style={{ marginLeft: 'auto' }}>
              <Dialog.Close asChild>
                <button type="button" className="cx-iconbtn" aria-label="关闭">
                  <X />
                </button>
              </Dialog.Close>
            </div>
          </div>
          <div className="cx-sheet-body">{children}</div>
          {footer ? <div className="cx-sheet-foot">{footer}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/* ------------------------------------------------------- 主面容器 */
export function Workspace({
  spine,
  outline,
  main,
  dock,
  spineHidden,
  children
}: {
  spine?: ReactNode
  outline?: ReactNode
  main: ReactNode
  dock?: ReactNode
  spineHidden?: boolean
  children?: ReactNode
}) {
  return (
    <div className="cx-body" data-spine={spineHidden || !spine ? 'off' : undefined} data-outline={!outline ? 'off' : undefined}>
      {spine}
      <div className={cn('cx-column')}>
        <main className="cx-main" id="cx-main-content" tabIndex={0}>
          {main}
        </main>
        {dock}
      </div>
      {outline}
      {children}
    </div>
  )
}

export { ArrowRight }
