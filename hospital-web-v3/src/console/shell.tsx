import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowRight,
  Command as CommandIcon,
  LogOut,
  Menu,
  Moon,
  Sun,
  Type,
  X
} from 'lucide-react'
import type { Role, User } from '../lib/types'
import { AgentLine, Key, Pill } from './primitives'
import { useOutlineSpy } from './theme'
import { cn } from '../lib/cn'

/* ============================================================================
   外壳 —— 真实院内系统的四段结构：
     ① 应用条（当前用户/科室 · 工作区切换 · 全局动作）
     ② 患者上下文条（谁 · 什么就诊 · 过敏与危急标记 · 当前状态）
     ③ 活动标签条（这份病历里还没做完的几件事）
     ④ 工作区（左：患者队列 / 中：病历与表单 / 右：历史与辅助）
     ⑤ 底部状态栏（账号 · 科室 · 病案号 · 系统时间）
   这套结构照搬 Epic Storyboard 与国内三甲门诊医生工作站的共同做法：
   患者信息常驻、标签横排、少跳屏、信息密度优先。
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

/** 活动标签：一份病历里可以来回切的工作面（病历 / 诊断 / 处方 / 依据 …）。 */
export interface ChartTab {
  key: string
  label: string
  badge?: string | number
  tone?: 'critical' | 'caution'
  disabled?: boolean
}

const ROLE_LABEL: Record<Role, string> = {
  doctor: '门诊医生工作站',
  patient: '患者服务',
  receptionist: '门诊服务台',
  triage_nurse: '预检分诊',
  clinical_lead: '临床治理',
  ops_admin: '平台运维'
}

const HOSPITAL = '仁和医院'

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
  status,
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
  /** 底部状态栏中间那段（通常是当前病案号 / 队列规模） */
  status?: ReactNode
  children: ReactNode
}) {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const clock = useClock()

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
          <span className="cx-brand-mark" aria-hidden="true">仁</span>
          <span className="cx-brand-name">{HOSPITAL}</span>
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
          <span className="cx-bar-user">
            <span className="cx-bar-user-name">{user.name}</span>
          </span>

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

      <StatusBar
        left={
          <>
            <span className="cx-status-item">{user.name}</span>
            <span className="cx-status-item">{ROLE_LABEL[user.role]}</span>
          </>
        }
        middle={status}
        right={
          <>
            <span className="cx-status-item">CareNexus</span>
            <span className="cx-status-item">v3.0</span>
            <span className="cx-status-item cx-status-clock">{clock}</span>
          </>
        }
      />

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
    </div>
  )
}

/* ------------------------------------------------------------ 系统时钟 */
function useClock() {
  const [text, setText] = useState(() => stamp())
  useEffect(() => {
    const timer = setInterval(() => setText(stamp()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return text
}

function stamp() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/* ------------------------------------------------------------ 底部状态栏 */
export function StatusBar({
  left,
  middle,
  right
}: {
  left?: ReactNode
  middle?: ReactNode
  right?: ReactNode
}) {
  return (
    <footer className="cx-status" aria-label="系统状态">
      <span className="cx-status-group">{left}</span>
      <span className="cx-status-group cx-status-mid">{middle}</span>
      <span className="cx-status-group">{right}</span>
    </footer>
  )
}

/* --------------------------------------------------------- 患者上下文条 */
/**
 * 真实院内系统最标志性的一块：你是谁、这次是什么就诊、有没有过敏和危急提示、
 * 现在卡在哪个环节。它必须常驻——医生滚到病历第三屏时仍然要能看见过敏史。
 */
export interface PatientFact {
  label: string
  value?: string
  tone?: 'critical' | 'caution' | 'verified' | 'normal'
}

export function PatientBanner({
  name,
  subtitle,
  facts = [],
  flags = [],
  actions
}: {
  name?: string
  subtitle?: string
  facts?: PatientFact[]
  flags?: PatientFact[]
  actions?: ReactNode
}) {
  const hasPatient = Boolean(name)
  return (
    <section className="cx-pt" aria-label="患者上下文">
      <div className="cx-pt-id">
        <div className="cx-pt-name">
          {hasPatient ? name : '未选择患者'}
          {subtitle ? <span className="cx-pt-sub">{subtitle}</span> : null}
        </div>
        <div className="cx-pt-alert" aria-live="polite">
          {flags.length ? (
            flags.map(flag => (
              <span key={flag.label} className="cx-pt-flag" data-tone={flag.tone ?? 'caution'}>
                <span className="cx-pt-flag-label">{flag.label}</span>
                <span className="cx-pt-flag-value">{flag.value ?? '未记录'}</span>
              </span>
            ))
          ) : (
            <span className="cx-pt-flag" data-tone="normal">
              <span className="cx-pt-flag-label">过敏</span>
              <span className="cx-pt-flag-value">未记录</span>
            </span>
          )}
        </div>
      </div>

      {facts.length ? (
        <dl className="cx-pt-facts">
          {facts.map(fact => (
            <div className="cx-pt-fact" key={fact.label}>
              <dt>{fact.label}</dt>
              <dd data-tone={fact.tone}>{fact.value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {actions ? <div className="cx-pt-actions">{actions}</div> : null}
    </section>
  )
}

/* ------------------------------------------------------------ 活动标签条 */
/**
 * 一份病历里的几件事。Epic 2004 起把左侧活动图标改成顶部活动标签，
 * 2019 年的 Storyboard 又把它从顶部左侧移到正中——横排标签是这套系统的骨架。
 */
export function ChartTabs({
  tabs,
  active,
  onChange,
  label = '病历活动'
}: {
  tabs: ChartTab[]
  active: string
  onChange: (key: string) => void
  label?: string
}) {
  return (
    <div className="cx-tabs" role="tablist" aria-label={label}>
      {tabs.map(tab => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={`cx-tab-${tab.key}`}
          aria-selected={tab.key === active}
          aria-controls={`cx-panel-${tab.key}`}
          tabIndex={tab.key === active ? 0 : -1}
          className="cx-tab"
          data-tone={tab.tone}
          onClick={() => onChange(tab.key)}
          onKeyDown={event => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
            event.preventDefault()
            const index = tabs.findIndex(item => item.key === active)
            const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length
            onChange(tabs[next].key)
            document.getElementById(`cx-tab-${tabs[next].key}`)?.focus()
          }}
        >
          {tab.label}
          {tab.badge !== undefined && tab.badge !== '' ? <span className="cx-tab-badge">{tab.badge}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function ChartPanel({
  tabKey,
  active,
  children
}: {
  tabKey: string
  active: string
  children: ReactNode
}) {
  return (
    <div
      role="tabpanel"
      id={`cx-panel-${tabKey}`}
      aria-labelledby={`cx-tab-${tabKey}`}
      hidden={tabKey !== active}
      className="cx-panel"
    >
      {children}
    </div>
  )
}

/* ---------------------------------------------------------------- 用户菜单 */function UserMenu({ user, onLogout }: { user: User; onLogout?: () => void }) {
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
  banner,
  header,
  spine,
  outline,
  main,
  dock,
  spineHidden,
  children
}: {
  /** 整行跨栏的患者上下文条：常驻、不随正文滚动 */
  banner?: ReactNode
  /** 主列内、滚动区之上的固定头（通常是活动标签条） */
  header?: ReactNode
  spine?: ReactNode
  outline?: ReactNode
  main: ReactNode
  dock?: ReactNode
  spineHidden?: boolean
  children?: ReactNode
}) {
  return (
    <div
      className="cx-body"
      data-spine={spineHidden || !spine ? 'off' : undefined}
      data-outline={!outline ? 'off' : undefined}
      data-banner={banner ? 'on' : undefined}
    >
      {banner ? <div className="cx-banner-row">{banner}</div> : null}
      {spine}
      <div className={cn('cx-column')}>
        {header}
        {/* tabIndex 必须是 0，不能是 -1：.cx-main 是滚动容器，axe 的
            scrollable-region-focusable 要求可滚动区域能进 Tab 序列，否则键盘用户
            根本滚不动正文。改成 -1 实测会让「患者 · 我的就医」4 个 a11y 用例直接红。
            Sonar 的 S6845 认为 main 不是交互元素，这里按真实无障碍要求豁免。 */}
        <main
          className="cx-main"
          id="cx-main-content"
          tabIndex={0} /* NOSONAR */
        >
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
