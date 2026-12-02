import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bell, ChevronDown, LogOut, Menu, Search, X } from 'lucide-react'
import { api } from '../lib/api'
import { workspaceFor } from '../app/workspaces'
import type { User } from '../lib/types'

export function AppFrame({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode }) {
  const workspace = workspaceFor(user.role)
  const location = useLocation()
  const navigate = useNavigate()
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
    try { await api.post('/auth/logout') } finally { onLogout(); navigate('/login', { replace: true }) }
  }

  return <div className={`control-room control-room--${user.role}`}>
    <header className="topbar">
      <div className="topbar-left"><button type="button" className="mobile-menu-button" aria-label={navOpen ? '关闭导航' : '打开导航'} aria-expanded={navOpen} onClick={() => setNavOpen(value => !value)}><Menu size={20} /></button><Link className="brand" to={workspace.nav[0].path} onClick={() => setNavOpen(false)}><span className="brand-symbol">C</span><span><strong>CareNexus</strong></span></Link><div className="topbar-search"><Search size={16} /><input aria-label="搜索" placeholder="搜索" /></div></div>
      <div className="topbar-actions"><button type="button" className="top-action" aria-label="通知"><Bell size={17} /><span className="notification-dot" /></button><span className="top-divider" /><div className="profile-menu"><button type="button" className="profile-trigger" aria-label="用户菜单" aria-expanded={roleMenuOpen} onClick={() => setRoleMenuOpen(value => !value)}><span className="avatar">{user.name.slice(0, 1)}</span><span><strong>{user.name}</strong><small>{workspace.label}</small></span><ChevronDown size={13} /></button>{roleMenuOpen && <div className="profile-popover"><strong>{user.name}</strong><span>{workspace.label}</span><button type="button" onClick={logout}><LogOut size={15} />退出登录</button></div>}</div></div>
    </header>
    <div className="room-body">
      <aside className={`nav-rail ${navOpen ? 'is-open' : ''}`} aria-label={`${workspace.label}导航`}><div className="rail-head"><div><strong>{workspace.label}</strong><small className="rail-description">{workspace.description}</small></div><button type="button" className="rail-close" onClick={() => setNavOpen(false)} aria-label="关闭导航"><X size={17} /></button></div><nav className="nav-list">{workspace.nav.map(item => { const Icon = item.icon; const active = location.pathname.startsWith(item.path); return <Link key={item.path} to={item.path} className={`nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setNavOpen(false)}><span className="nav-icon"><Icon size={18} strokeWidth={1.8} /></span><span className="nav-item-copy"><strong>{item.label}</strong><small>{item.detail}</small></span></Link> })}</nav><div className="rail-footer"><div className="boundary-note"><span>安全边界</span><strong>系统不做诊断</strong><small>判断由医护人员完成</small></div><button type="button" className="rail-logout" onClick={logout}><LogOut size={15} />退出登录</button></div></aside>
      <button className={`nav-scrim ${navOpen ? 'is-visible' : ''}`} aria-label="关闭导航" onClick={() => setNavOpen(false)} />
      <main className="content-area"><div className="content-toolbar"><div className="breadcrumb"><span>CareNexus</span><i>/</i><strong>{current.label}</strong></div></div>{children}</main>
    </div>
  </div>
}
