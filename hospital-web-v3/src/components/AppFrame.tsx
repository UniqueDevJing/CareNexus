import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LogOut, Menu, Moon, Sun, UserRound, X } from 'lucide-react'
import { api } from '../lib/api'
import { workspaceFor } from '../app/workspaces'
import { useFamilyStore } from '../app/familyStore'
import { asNumber, asRows, asText, type Row, type User } from '../lib/types'

export function AppFrame({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode }) {
  const workspace = workspaceFor(user.role)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [navOpen, setNavOpen] = useState(false)
  const [roleMenuOpen, setRoleMenuOpen] = useState(false)
  const [familyOpen, setFamilyOpen] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('carenexus_theme') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('carenexus_theme', theme)
    } catch {
      // Ignore storage errors
    }
  }, [theme])

  const toggleTheme = () => setTheme(t => (t === 'dark' ? 'light' : 'dark'))
  const { activePatientId, setActivePatientId } = useFamilyStore()
  const isPatient = user.role === 'patient'

  const profilesQuery = useQuery({
    queryKey: ['patient-profiles'],
    enabled: isPatient,
    staleTime: 60_000,
    queryFn: () => api.get<Row[]>('/patient/profiles')
  })
  const profiles = asRows(profilesQuery.data)
  const activeProfile = useMemo(() => {
    if (!profiles.length) return null
    return profiles.find(p => asNumber(p.id) === activePatientId) || profiles[0]
  }, [profiles, activePatientId])

  useEffect(() => {
    if (isPatient && activeProfile && activePatientId !== asNumber(activeProfile.id)) {
      setActivePatientId(asNumber(activeProfile.id))
    }
  }, [isPatient, activeProfile, activePatientId, setActivePatientId])

  const current = useMemo(
    () => workspace.nav.find(item => location.pathname.startsWith(item.path)) || workspace.nav[0],
    [location.pathname, workspace.nav]
  )

  useEffect(() => {
    function closeOverlays(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setNavOpen(false)
      setRoleMenuOpen(false)
      setFamilyOpen(false)
    }
    window.addEventListener('keydown', closeOverlays)
    return () => window.removeEventListener('keydown', closeOverlays)
  }, [])

  async function logout() {
    try {
      await api.post('/auth/logout')
    } finally {
      setActivePatientId(null)
      queryClient.clear()
      onLogout()
      navigate('/login', { replace: true })
    }
  }

  if (isPatient) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[var(--line)]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-6 min-w-0">
              <Link className="brand shrink-0" to="/patient/case">
                <span className="brand-symbol" aria-hidden="true"><span /></span>
                <span className="brand-lockup">
                  <strong>CareNexus</strong>
                  <small>智能导诊就医助手</small>
                </span>
              </Link>
              <nav className="hidden md:flex items-center gap-1.5" aria-label="患者服务导航">
                {workspace.nav.map(item => {
                  const Icon = item.icon
                  const active = location.pathname.startsWith(item.path)
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-medium transition-all ${
                        active
                          ? 'bg-[#0B5D66] text-white shadow-xs'
                          : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                      }`}
                    >
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </Link>
                  )
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2.5">
              {profiles.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setFamilyOpen(v => !v)}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F0FDFA] text-[#0B5D66] text-xs sm:text-sm font-medium border border-[#99F6E4] hover:bg-[#CCFBF1] transition-colors"
                    aria-label="切换就诊人"
                  >
                    <UserRound size={14} />
                    <span>就诊人：{asText(activeProfile?.name, user.name)}</span>
                    <ChevronDown size={13} />
                  </button>
                  {familyOpen && (
                    <div className="absolute right-0 mt-2 w-60 rounded-xl bg-white border border-[#E2E8F0] shadow-lg p-2 z-50">
                      <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#64748B]">切换当前就诊人</div>
                      {profiles.map(member => {
                        const id = asNumber(member.id)
                        const selected = id === asNumber(activeProfile?.id)
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              setActivePatientId(id)
                              setFamilyOpen(false)
                              queryClient.invalidateQueries({ queryKey: ['patient-session'] })
                              queryClient.invalidateQueries({ queryKey: ['patient-episode'] })
                              queryClient.invalidateQueries({ queryKey: ['patient-history'] })
                              queryClient.invalidateQueries({ queryKey: ['patient-facts'] })
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-sm transition-colors ${
                              selected ? 'bg-[#F0FDFA] text-[#0B5D66] font-semibold' : 'hover:bg-[#F8FAFC] text-[#0F172A]'
                            }`}
                          >
                            <span>{asText(member.name)}</span>
                            <span className="text-xs text-[#64748B]">{member.age ? `${member.age}岁` : ''}</span>
                          </button>
                        )
                      })}
                      <Link
                        to="/patient/profile"
                        onClick={() => setFamilyOpen(false)}
                        className="block mt-1 pt-1.5 border-t border-[#E2E8F0] px-2.5 py-1.5 text-xs text-[#0B5D66] font-medium hover:underline"
                      >
                        + 管理家庭就诊人与过敏史
                      </Link>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? '切换日间模式' : '切换夜间模式'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-[var(--line)] bg-white text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                <span className="hidden sm:inline">{theme === 'dark' ? '日间' : '夜间'}</span>
              </button>
              <div className="profile-menu">
                <button
                  type="button"
                  className="profile-trigger"
                  aria-label="用户菜单"
                  aria-expanded={roleMenuOpen}
                  onClick={() => setRoleMenuOpen(value => !value)}
                >
                  <span className="avatar">{user.name.slice(0, 1)}</span>
                  <span className="hidden sm:grid">
                    <strong>{user.name}</strong>
                    <small>患者账号</small>
                  </span>
                  <ChevronDown size={13} />
                </button>
                {roleMenuOpen && (
                  <div className="profile-popover">
                    <strong>{user.name}</strong>
                    <span>{user.username} · 就医账号</span>
                    <button type="button" onClick={logout}><LogOut size={15} />退出登录</button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <nav className="flex md:hidden border-t border-[#E2E8F0] px-3 py-1.5 gap-1 overflow-x-auto" aria-label="移动端患者导航">
            {workspace.nav.map(item => {
              const Icon = item.icon
              const active = location.pathname.startsWith(item.path)
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
                    active ? 'bg-[#0B5D66] text-white' : 'text-[#475569]'
                  }`}
                >
                  <Icon size={14} />
                  <span>{item.label}</span>
                </Link>
              )
            })}
          </nav>
        </header>
        <main className="flex-1 w-full">{children}</main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex">
      {/* Desktop & Mobile Modern Clinical Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[var(--surface)] border-r border-[var(--line)] flex flex-col justify-between transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 shrink-0 ${
          navOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
        aria-label={`${workspace.label}导航`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div className="h-14 px-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
            <Link className="flex items-center gap-2.5" to={workspace.nav[0].path} onClick={() => setNavOpen(false)}>
              <span className="w-8 h-8 rounded-lg bg-[#0B5D66] text-white font-bold text-sm grid place-items-center shadow-xs">
                C
              </span>
              <span className="leading-tight">
                <strong className="block text-sm font-semibold text-[#0F172A]">CareNexus</strong>
                <small className="block text-[11px] text-[#64748B]">临床协同平台</small>
              </span>
            </Link>
            <button
              type="button"
              className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]"
              onClick={() => setNavOpen(false)}
              aria-label="关闭导航"
            >
              <X size={16} />
            </button>
          </div>

          <div className="px-4 pt-4 pb-2">
            <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2.5">
              <span className="text-[11px] font-medium text-[#64748B] block">当前授权工作台</span>
              <strong className="text-xs font-semibold text-[#0B5D66] mt-0.5 block">{workspace.label}</strong>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
            {workspace.nav.map(item => {
              const Icon = item.icon
              const active = location.pathname.startsWith(item.path)
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setNavOpen(false)}
                  className={`flex items-start gap-3 px-3 py-2.5 rounded-xl transition-all ${
                    active
                      ? 'bg-[#F0FDFA] text-[#0B5D66] border border-[#99F6E4]/80 shadow-2xs'
                      : 'text-[#475569] border border-transparent hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon size={17} strokeWidth={1.8} className="shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <strong className="block text-sm font-medium leading-snug">{item.label}</strong>
                    <small className="block text-[11px] text-[#64748B] leading-snug mt-0.5">{item.detail}</small>
                  </span>
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-[#E2E8F0] bg-[#FAFBFC]">
          <div className="rounded-xl bg-[#F0FDFA]/70 border border-[#99F6E4]/60 px-3 py-2 text-[11px]">
            <span className="text-[#0B5D66] font-semibold block">安全边界受控</span>
            <span className="text-[#475569] block mt-0.5">临床判断由医护完成，系统不替代诊断</span>
          </div>
        </div>
      </aside>

      {navOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-[#0F172A]/40 backdrop-blur-[1px] lg:hidden"
          aria-label="关闭导航"
          onClick={() => setNavOpen(false)}
        />
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]"
              aria-label={navOpen ? '关闭导航' : '打开导航'}
              aria-expanded={navOpen}
              onClick={() => setNavOpen(value => !value)}
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#64748B] truncate">
              <span className="hidden sm:inline">CareNexus</span>
              <span className="hidden sm:inline text-[#CBD5E1]">/</span>
              <strong className="text-sm font-semibold text-[#0F172A] truncate">{current.label}</strong>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切换日间模式' : '切换夜间模式'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-[#E2E8F0] bg-white text-xs text-[#475569] hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              <span className="hidden sm:inline">{theme === 'dark' ? '日间' : '夜间'}</span>
            </button>
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] text-[#64748B]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#059669]" />
              数据仅来自当前授权范围
            </span>
            <div className="relative">
              <button
                type="button"
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                aria-label="用户菜单"
                aria-expanded={roleMenuOpen}
                onClick={() => setRoleMenuOpen(value => !value)}
              >
                <span className="w-7 h-7 rounded-full bg-[#0B5D66] text-white text-xs font-semibold grid place-items-center">
                  {user.name.slice(0, 1)}
                </span>
                <span className="hidden sm:block text-left leading-tight">
                  <strong className="block text-xs font-semibold text-[#0F172A]">{user.name}</strong>
                  <small className="block text-[11px] text-[#64748B]">{workspace.label}</small>
                </span>
                <ChevronDown size={13} className="text-[#64748B]" />
              </button>
              {roleMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl bg-white border border-[#E2E8F0] shadow-lg p-2 z-50">
                  <div className="px-2.5 py-2 border-b border-[#E2E8F0]">
                    <strong className="block text-sm font-semibold text-[#0F172A]">{user.name}</strong>
                    <span className="block text-xs text-[#64748B]">{user.username} · {workspace.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full mt-1 flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                  >
                    <LogOut size={14} />退出登录
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
