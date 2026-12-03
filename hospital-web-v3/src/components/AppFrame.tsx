import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, ChevronDown, LogOut, Menu, Search, X } from 'lucide-react'
import { api } from '../lib/api'
import { workspaceFor } from '../app/workspaces'
import type { User } from '../lib/types'

export function AppFrame({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode }) {
  const workspace = workspaceFor(user.role)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [navOpen, setNavOpen] = useState(false)
  const [roleMenuOpen, setRoleMenuOpen] = useState(false)
  const current = useMemo(() => workspace.nav.find(item => location.pathname.startsWith(item.path)) || workspace.nav[0], [location.pathname, workspace.nav])

  useEffect(() => {
    function closeOverlays(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setNavOpen(false)
      setRoleMenuOpen(false)
    }
    window.addEventListener('keydown', closeOverlays)
    return () => window.removeEventListener('keydown', closeOverlays)
  }, [])

  async function logout() {
    try { await api.post('/auth/logout') } finally { queryClient.clear(); onLogout(); navigate('/login', { replace: true }) }
  }

  return <div className={`control-room control-room--${user.role}`}>
    <header className="topbar shell-topbar">
      <div className="topbar-left"><button type="button" className="mobile-menu-button" aria-label={navOpen ? '关闭导航' : '打开导航'} aria-expanded={navOpen} onClick={() => setNavOpen(value => !value)}><Menu size={20} /></button><Link className="brand" to={workspace.nav[0].path} onClick={() => setNavOpen(false)}><span className="brand-symbol" aria-hidden="true"><span /></span><span className="brand-lockup"><strong>CareNexus</strong><small>就医协同工作台</small></span></Link><div className="topbar-search"><Search size={16} /><input aria-label="搜索当前工作台" placeholder="搜索当前工作台" /></div></div>
      <div className="topbar-context"><span className="context-kicker">当前工作台</span><strong>{workspace.label}</strong><span className="context-separator" aria-hidden="true" /></div>
      <div className="topbar-actions"><button type="button" className="top-action" aria-label="通知"><Bell size={17} /><span className="notification-dot" /></button><span className="top-divider" /><div className="profile-menu"><button type="button" className="profile-trigger" aria-label="用户菜单" aria-expanded={roleMenuOpen} onClick={() => setRoleMenuOpen(value => !value)}><span className="avatar">{user.name.slice(0, 1)}</span><span><strong>{user.name}</strong><small>{workspace.label}</small></span><ChevronDown size={13} /></button>{roleMenuOpen && <div className="profile-popover"><strong>{user.name}</strong><span>{workspace.label}</span><button type="button" onClick={logout}><LogOut size={15} />退出登录</button></div>}</div></div>
    </header>
    <div className="room-body">
      <aside className={`nav-rail shell-rail ${navOpen ? 'is-open' : ''}`} aria-label={`${workspace.label}导航`}><div className="rail-head"><div className="rail-title"><span className="rail-index">01</span><div><strong>{workspace.label}</strong><small className="rail-description">{workspace.description}</small></div></div><button type="button" className="rail-close" onClick={() => setNavOpen(false)} aria-label="关闭导航"><X size={17} /></button></div><nav className="nav-list">{workspace.nav.map((item, index) => { const Icon = item.icon; const active = location.pathname.startsWith(item.path); return <Link key={item.path} to={item.path} className={`nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setNavOpen(false)}><span className="nav-number">{String(index + 1).padStart(2, '0')}</span><span className="nav-icon"><Icon size={17} strokeWidth={1.7} /></span><span className="nav-item-copy"><strong>{item.label}</strong><small>{item.detail}</small></span></Link> })}</nav><div className="rail-footer"><div className="boundary-note"><span>安全边界</span><strong>临床判断由医护完成</strong><small>系统整理证据，不替代诊断</small></div><button type="button" className="rail-logout" onClick={logout}><LogOut size={15} />退出登录</button></div></aside>
      <button className={`nav-scrim ${navOpen ? 'is-visible' : ''}`} aria-label="关闭导航" onClick={() => setNavOpen(false)} />
      <main className="content-area"><div className="content-toolbar"><div className="breadcrumb"><span>CareNexus</span><i>/</i><strong>{current.label}</strong></div><span className="toolbar-note">数据仅来自当前授权范围</span></div>{children}</main>
    </div>
  </div>
}
