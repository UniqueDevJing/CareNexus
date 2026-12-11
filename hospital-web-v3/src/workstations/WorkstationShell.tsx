import { useEffect, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Activity,
  Command as CommandIcon,
  LogOut,
  Moon,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Type,
  X
} from 'lucide-react'
import type { Role, User } from '../lib/types'
import { cn } from '../lib/cn'
import { useNow } from '../console/theme'
import { Badge } from '../components/ui/primitives'

export interface NavItem {
  key: string
  label: string
  icon?: ReactNode
  badge?: string | number
  active?: boolean
  onClick: () => void
}

export interface CommandAction {
  id: string
  label: string
  group: string
  shortcut?: string
  onSelect: () => void
}

const ROLE_WORKSTATION: Record<Role, string> = {
  patient: '患者全周期服务台',
  doctor: '门诊医生工作站',
  triage_nurse: '预检分诊与医技台',
  receptionist: '门诊服务与排班台',
  clinical_lead: '临床治理与循证中心',
  ops_admin: '平台可观测与网关台'
}

export function WorkstationShell({
  user,
  nav,
  agentState = 'idle',
  agentLabel,
  banner,
  statusText,
  commands = [],
  theme,
  onToggleTheme,
  careToggle,
  onLogout,
  children
}: {
  user: User
  nav: NavItem[]
  agentState?: 'idle' | 'busy' | 'degraded'
  agentLabel?: string
  banner?: ReactNode
  statusText?: ReactNode
  commands?: CommandAction[]
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  careToggle?: { on: boolean; toggle: () => void }
  onLogout: () => void
  children: ReactNode
}) {
  const [cmdOpen, setCmdOpen] = useState(false)
  const [query, setQuery] = useState('')
  const now = useNow()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen(v => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const filteredCommands = commands.filter(c =>
    !query.trim() || c.label.toLowerCase().includes(query.trim().toLowerCase()) || c.group.includes(query.trim())
  )

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="no-print sticky top-0 z-30 flex h-12 items-center justify-between gap-3 border-b border-chrome-line bg-chrome px-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-signal text-on-signal font-bold text-xs">
              CN
            </div>
            <div className="hidden sm:block leading-tight">
              <div className="text-xs font-semibold text-ink">CareNexus · 仁和医院</div>
              <div className="text-[10px] text-ink-tertiary">{ROLE_WORKSTATION[user.role]}</div>
            </div>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="工作台导航">
            {nav.map(item => (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                  item.active
                    ? 'bg-surface text-signal border border-line-strong'
                    : 'text-ink-secondary hover:bg-hover hover:text-ink border border-transparent'
                )}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge !== 0 ? (
                  <span className="rounded bg-signal-wash px-1.5 py-0.2 text-[10px] font-semibold text-signal tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className={cn(
              'hidden md:inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]',
              agentState === 'busy'
                ? 'border-agent-line bg-agent-wash text-agent'
                : agentState === 'degraded'
                  ? 'border-caution-line bg-caution-wash text-caution'
                  : 'border-line bg-surface text-ink-secondary'
            )}
          >
            <Sparkles className={cn('h-3 w-3', agentState === 'busy' && 'animate-pulse')} />
            <span>{agentLabel ?? (agentState === 'busy' ? 'Agent 推理中' : agentState === 'degraded' ? '规则兜底模式' : 'Agent 就绪')}</span>
          </div>

          {commands.length > 0 ? (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-ink-tertiary hover:text-ink cursor-pointer"
              title="命令面板 (Ctrl+K)"
            >
              <CommandIcon className="h-3 w-3" />
              <span>Ctrl+K</span>
            </button>
          ) : null}

          {careToggle ? (
            <button
              type="button"
              onClick={careToggle.toggle}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] cursor-pointer',
                careToggle.on
                  ? 'border-signal-line bg-signal-wash text-signal font-medium'
                  : 'border-line bg-surface text-ink-secondary hover:text-ink'
              )}
              title="适老化大字模式"
            >
              <Type className="h-3 w-3" />
              <span className="hidden sm:inline">{careToggle.on ? '关怀大字' : '标准字号'}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <div className="flex items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1">
            <span className="text-xs font-medium text-ink">{user.name}</span>
            <button
              type="button"
              onClick={onLogout}
              aria-label="退出登录"
              title="安全退出登录"
              className="inline-flex items-center gap-1 text-[11px] text-ink-tertiary hover:text-critical cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {banner ? (
        <div className="border-b border-line bg-surface px-4 py-2">{banner}</div>
      ) : null}

      <main className="mx-auto w-full max-w-[1600px] flex-1 p-3 sm:p-4">
        {children}
      </main>

      <footer className="no-print flex h-7 items-center justify-between border-t border-line bg-chrome px-4 text-[11px] text-ink-tertiary">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 text-verified">
            <ShieldCheck className="h-3 w-3" />
            院内授权域 · 审计留痕已启用
          </span>
          {statusText ? <span className="hidden sm:inline text-ink-secondary">{statusText}</span> : null}
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Activity className="h-3 w-3 text-signal" />
            HIS / FHIR R4 Ready
          </span>
          <span>{new Date(now).toLocaleTimeString('zh-CN', { hour12: false })}</span>
        </div>
      </footer>

      <Dialog.Root open={cmdOpen} onOpenChange={setCmdOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
          <Dialog.Content className="fixed top-[18%] left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-line-strong bg-surface shadow-2xl focus:outline-none">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
              <Search className="h-4 w-4 text-ink-tertiary" />
              <input
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="输入工作台功能或快捷指令…"
                className="flex-1 bg-transparent text-xs text-ink placeholder:text-ink-faint focus:outline-none"
              />
              <Dialog.Close asChild>
                <button type="button" className="text-ink-tertiary hover:text-ink cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
            <div className="max-h-72 overflow-y-auto p-1.5">
              {filteredCommands.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-tertiary">未匹配到快捷命令</div>
              ) : (
                filteredCommands.map(cmd => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => {
                      cmd.onSelect()
                      setCmdOpen(false)
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-xs hover:bg-hover cursor-pointer"
                  >
                    <div>
                      <span className="text-ink">{cmd.label}</span>
                      <span className="ml-2 text-[10px] text-ink-faint">{cmd.group}</span>
                    </div>
                    {cmd.shortcut ? <Badge tone="neutral">{cmd.shortcut}</Badge> : null}
                  </button>
                ))
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
