import { lazy, Suspense, useEffect } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { api } from './lib/api'
import { canonicalRole, workspaceFor } from './app/workspaces'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AuthScreen } from './console/auth'
import { AppShell } from './console/shell'
import { useCareSize, useTheme } from './console/theme'
import type { Role, User } from './lib/types'

/* 五个工作面按需加载；每个面自身就是一份完整文档，不依赖共享的旧页面骨架。 */
const DoctorConsole = lazy(() => import('./console/doctor').then(m => ({ default: m.DoctorConsole })))
const QueueConsole = lazy(() => import('./console/queue').then(m => ({ default: m.QueueConsole })))
const PatientConsole = lazy(() => import('./console/patient').then(m => ({ default: m.PatientConsole })))
const OpsConsole = lazy(() => import('./console/ops').then(m => ({ default: m.OpsConsole })))
const GovernanceConsole = lazy(() => import('./console/governance').then(m => ({ default: m.GovernanceConsole })))

const STORAGE_KEY = 'carenexus_control_room_user'

type AuthPayload = {
  username: string
  name?: string
  real_name?: string
  role?: string
  workspaceRole?: string
  capabilities?: string[]
}

function toUser(data: AuthPayload): User {
  return {
    username: data.username,
    name: data.name || data.real_name || data.username,
    role: canonicalRole(data.workspaceRole || data.role),
    capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
    isAdmin: String(data.role || '').toLowerCase() === 'admin'
  }
}

function readUser(): User | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<User> & { workspaceRole?: string; real_name?: string }
    if (!parsed.username) return null
    return {
      username: parsed.username,
      name: parsed.name || parsed.real_name || parsed.username,
      role: canonicalRole(parsed.workspaceRole || parsed.role),
      capabilities: Array.isArray(parsed.capabilities) ? parsed.capabilities : [],
      isAdmin: parsed.isAdmin === true
    }
  } catch {
    return null
  }
}

type SessionState = { user: User | null; setUser: (user: User | null) => void }

const useSession = create<SessionState>(set => ({
  user: readUser(),
  setUser: user => {
    try {
      if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // 隐私模式写入失败不影响会话
    }
    set({ user })
  }
}))

export default function App() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/login" element={<AuthScreen mode="login" onSignedIn={user => useSession.getState().setUser(user)} />} />
        <Route path="/register" element={<AuthScreen mode="register" onSignedIn={user => useSession.getState().setUser(user)} />} />
        <Route path="*" element={<Protected />} />
      </Routes>
    </ErrorBoundary>
  )
}

function Protected() {
  const user = useSession(state => state.user)
  const setUser = useSession(state => state.setUser)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // 本地缓存只用于首屏；真实角色必须由服务端会话复核，避免缓存被改写后越权渲染。
  const me = useQuery({
    queryKey: ['auth-me'],
    enabled: Boolean(user),
    staleTime: 60_000,
    retry: false,
    queryFn: () => api.get<AuthPayload>('/auth/me')
  })

  useEffect(() => {
    if (!me.data || !user) return
    const server = toUser(me.data)
    const capsChanged = JSON.stringify(server.capabilities) !== JSON.stringify(user.capabilities)
    if (
      server.role !== user.role ||
      server.name !== user.name ||
      server.username !== user.username ||
      server.isAdmin !== user.isAdmin ||
      capsChanged
    ) {
      setUser(server)
    }
  }, [me.data, setUser, user])

  useEffect(() => {
    const expire = () => {
      queryClient.clear()
      setUser(null)
      navigate('/login', { replace: true })
    }
    window.addEventListener('carenexus:session-expired', expire)
    return () => window.removeEventListener('carenexus:session-expired', expire)
  }, [navigate, queryClient, setUser])

  if (!user) return <Navigate to="/login" replace />
  // 未完成 /auth/me 校验前不挂载特权路由，避免篡改 localStorage 造成短暂越权渲染。
  if (me.isLoading && !me.data) return <BootSkeleton />

  return <SignedIn user={user} onLogout={() => setUser(null)} />
}

function SignedIn({ user, onLogout }: { user: User; onLogout: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { theme, toggle } = useTheme(user.role)
  const care = useCareSize(user.role === 'patient')
  const workspace = workspaceFor(user.role)

  const nav = workspace.nav.map(item => ({
    key: item.path,
    label: item.label,
    icon: <item.icon aria-hidden="true" />,
    active: location.pathname === item.path || location.pathname.startsWith(`${item.path}/`),
    onClick: () => navigate(item.path)
  }))

  return (
    <AppShell
      user={user}
      nav={nav}
      theme={theme}
      onToggleTheme={toggle}
      onLogout={onLogout}
      careToggle={user.role === 'patient' ? care : undefined}
    >
      <ErrorBoundary>
        <Suspense fallback={<BootSkeleton inline />}>
          <Routes>
            <Route path="/doctor" element={<Gate user={user} role="doctor"><DoctorConsole user={user} /></Gate>} />
            <Route path="/frontdesk" element={<Gate user={user} role="receptionist"><QueueConsole user={user} mode="frontdesk" /></Gate>} />
            <Route path="/triage" element={<Gate user={user} role="triage_nurse"><QueueConsole user={user} mode="triage" /></Gate>} />
            <Route path="/care" element={<Gate user={user} role="patient"><PatientConsole user={user} /></Gate>} />
            <Route path="/ops" element={<Gate user={user} role="ops_admin"><OpsConsole user={user} /></Gate>} />
            <Route path="/clinical" element={<Navigate to="/clinical/rules" replace />} />
            <Route path="/clinical/rules" element={<Gate user={user} role="clinical_lead"><GovernanceConsole user={user} mode="rules" /></Gate>} />
            <Route path="/clinical/evidence" element={<Gate user={user} role="clinical_lead"><GovernanceConsole user={user} mode="evidence" /></Gate>} />
            <Route path="/clinical/quality" element={<Gate user={user} role="clinical_lead"><GovernanceConsole user={user} mode="quality" /></Gate>} />

            {/* 旧路径一律重定向到新工作面，不做双份页面并存 */}
            <Route path="/doctor/queue" element={<Navigate to="/doctor" replace />} />
            <Route path="/frontdesk/requests" element={<Navigate to="/frontdesk" replace />} />
            <Route path="/triage/inbox" element={<Navigate to="/triage" replace />} />
            <Route path="/patient/*" element={<Navigate to="/care" replace />} />
            <Route path="/ops/*" element={<Navigate to="/ops" replace />} />

            <Route path="*" element={<Navigate to={workspace.nav[0].path} replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  )
}

function Gate({ user, role, children }: { user: User; role: Role; children: ReactNode }) {
  return user.role === role ? <>{children}</> : <Navigate to={workspaceFor(user.role).nav[0].path} replace />
}

function BootSkeleton({ inline }: { inline?: boolean }) {
  return (
    <div
      role="status"
      aria-label="正在加载工作台"
      style={{
        padding: inline ? 'var(--s9)' : 0,
        minHeight: inline ? '60vh' : '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: inline ? 'transparent' : 'var(--canvas)'
      }}
    >
      <div style={{ width: 'min(520px, 82vw)' }}>
        <div className="cx-skel" style={{ height: 10, width: '38%', marginBottom: 14 }} />
        <div className="cx-skel" style={{ height: 26, width: '72%', marginBottom: 26 }} />
        <div className="cx-skel" style={{ height: 96, width: '100%', marginBottom: 12 }} />
        <div className="cx-skel" style={{ height: 12, width: '88%', marginBottom: 8 }} />
        <div className="cx-skel" style={{ height: 12, width: '64%' }} />
      </div>
    </div>
  )
}
