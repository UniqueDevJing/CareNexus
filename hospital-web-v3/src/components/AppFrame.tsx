import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LogOut, Menu, UserRound, X } from 'lucide-react'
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
      <div className="min-h-screen bg-[#f3f1ec] text-[#19201f] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#fffdfa]/95 backdrop-blur border-b border-[#dbd8cf]">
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
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#1c5f66] text-white shadow-xs'
                          : 'text-[#4f5957] hover:bg-[#ebe8e1] hover:text-[#19201f]'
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
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#dfeef0] text-[#154c52] text-xs sm:text-sm font-medium border border-[#1c5f66]/20 hover:bg-[#d2e7ea] transition-colors"
                    aria-label="切换就诊人"
                  >
                    <UserRound size={14} />
                    <span>就诊人：{asText(activeProfile?.name, user.name)}</span>
                    <ChevronDown size={13} />
                  </button>
                  {familyOpen && (
                    <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[#fffdfa] border border-[#dbd8cf] shadow-lg p-2 z-50">
                      <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#5f6a68]">切换当前就诊人</div>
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
                              selected ? 'bg-[#dfeef0] text-[#154c52] font-semibold' : 'hover:bg-[#f3f1ec] text-[#19201f]'
                            }`}
                          >
                            <span>{asText(member.name)}</span>
                            <span className="text-xs text-[#5f6a68]">{member.age ? `${member.age}岁` : ''}</span>
                          </button>
                        )
                      })}
                      <Link
                        to="/patient/profile"
                        onClick={() => setFamilyOpen(false)}
                        className="block mt-1 pt-1.5 border-t border-[#dbd8cf] px-2.5 py-1.5 text-xs text-[#1c5f66] font-medium hover:underline"
                      >
                        + 管理家庭就诊人与过敏史
                      </Link>
                    </div>
                  )}
                </div>
              )}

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

          <nav className="flex md:hidden border-t border-[#dbd8cf] px-3 py-1.5 gap-1 overflow-x-auto" aria-label="移动端患者导航">
            {workspace.nav.map(item => {
              const Icon = item.icon
              const active = location.pathname.startsWith(item.path)
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
                    active ? 'bg-[#1c5f66] text-white' : 'text-[#4f5957]'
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
    <div className={`control-room control-room--${user.role}`}>
      <header className="topbar shell-topbar">
        <div className="topbar-left">
          <button type="button" className="mobile-menu-button" aria-label={navOpen ? '关闭导航' : '打开导航'} aria-expanded={navOpen} onClick={() => setNavOpen(value => !value)}><Menu size={20} /></button>
          <Link className="brand" to={workspace.nav[0].path} onClick={() => setNavOpen(false)}><span className="brand-symbol" aria-hidden="true"><span /></span><span className="brand-lockup"><strong>CareNexus</strong><small>就医协同工作台</small></span></Link>
        </div>
        <div className="topbar-context"><span className="context-kicker">当前工作台</span><strong>{workspace.label}</strong><span className="context-separator" aria-hidden="true" /></div>
        <div className="topbar-actions">
          <div className="profile-menu">
            <button type="button" className="profile-trigger" aria-label="用户菜单" aria-expanded={roleMenuOpen} onClick={() => setRoleMenuOpen(value => !value)}><span className="avatar">{user.name.slice(0, 1)}</span><span><strong>{user.name}</strong><small>{workspace.label}</small></span><ChevronDown size={13} /></button>
            {roleMenuOpen && <div className="profile-popover"><strong>{user.name}</strong><span>{user.username} · {workspace.label}</span><button type="button" onClick={logout}><LogOut size={15} />退出登录</button></div>}
          </div>
        </div>
      </header>
      <div className="room-body">
        <aside className={`nav-rail shell-rail ${navOpen ? 'is-open' : ''}`} aria-label={`${workspace.label}导航`}>
          <div className="rail-head"><div className="rail-title"><span className="rail-index">01</span><div><strong>{workspace.label}</strong><small className="rail-description">{workspace.description}</small></div></div><button type="button" className="rail-close" onClick={() => setNavOpen(false)} aria-label="关闭导航"><X size={17} /></button></div>
          <nav className="nav-list">{workspace.nav.map((item, index) => { const Icon = item.icon; const active = location.pathname.startsWith(item.path); return <Link key={item.path} to={item.path} className={`nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setNavOpen(false)}><span className="nav-number">{String(index + 1).padStart(2, '0')}</span><span className="nav-icon"><Icon size={17} strokeWidth={1.7} /></span><span className="nav-item-copy"><strong>{item.label}</strong><small>{item.detail}</small></span></Link> })}</nav>
          <div className="rail-footer"><div className="boundary-note"><span>安全边界</span><strong>临床判断由医护完成</strong><small>系统整理证据，不替代诊断</small></div><button type="button" className="rail-logout" onClick={logout}><LogOut size={15} />退出登录</button></div>
        </aside>
        <button className={`nav-scrim ${navOpen ? 'is-visible' : ''}`} aria-label="关闭导航" onClick={() => setNavOpen(false)} />
        <main className="content-area"><div className="content-toolbar"><div className="breadcrumb"><span>CareNexus</span><i>/</i><strong>{current.label}</strong></div><span className="toolbar-note">数据仅来自当前授权范围</span></div>{children}</main>
      </div>
    </div>
  )
}
