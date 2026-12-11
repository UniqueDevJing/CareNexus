import { lazy, Suspense, useEffect } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { api } from './lib/api'
import { canonicalRole, workspaceFor } from './app/workspaces'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LoadingState } from './components/ui/primitives'
import { AuthWorkstation } from './workstations/AuthWorkstation'
import { WorkstationShell } from './workstations/WorkstationShell'
import { useCareSize, useTheme } from './console/theme'
import type { Role, User } from './lib/types'

const DoctorWorkstation = lazy(() => import('./workstations/DoctorWorkstation').then(m => ({ default: m.DoctorWorkstation })))
const FrontdeskWorkstation = lazy(() => import('./workstations/FrontdeskWorkstation').then(m => ({ default: m.FrontdeskWorkstation })))
const NurseWorkstation = lazy(() => import('./workstations/NurseWorkstation').then(m => ({ default: m.NurseWorkstation })))
const PatientWorkstation = lazy(() => import('./workstations/PatientWorkstation').then(m => ({ default: m.PatientWorkstation })))
const OpsWorkstation = lazy(() => import('./workstations/OpsWorkstation').then(m => ({ default: m.OpsWorkstation })))
const GovernanceWorkstation = lazy(() => import('./workstations/GovernanceWorkstation').then(m => ({ default: m.GovernanceWorkstation })))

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
  const navigate = useNavigate()
  const setUser = useSession(s => s.setUser)

  const handleSignedIn = (user: User) => {
    setUser(user)
    navigate(workspaceFor(user.role).nav[0].path, { replace: true })
  }

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/login" element={<AuthWorkstation initialMode="login" onSignedIn={handleSignedIn} />} />
        <Route path="/register" element={<AuthWorkstation initialMode="register" onSignedIn={handleSignedIn} />} />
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
  if (me.isLoading && !me.data) return <LoadingState label="正在验证临床工作台授权…" />

  const handleLogout = async () => {
    await api.post('/auth/logout').catch(() => {})
    queryClient.clear()
    setUser(null)
    navigate('/login', { replace: true })
  }

  return <SignedIn user={user} onLogout={handleLogout} />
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
    icon: <item.icon className="h-3.5 w-3.5" aria-hidden="true" />,
    active: location.pathname === item.path || location.pathname.startsWith(`${item.path}/`),
    onClick: () => navigate(item.path)
  }))

  const commands = workspace.nav.map(item => ({
    id: item.path,
    label: item.label,
    group: '工作面切换',
    onSelect: () => navigate(item.path)
  }))

  return (
    <WorkstationShell
      user={user}
      nav={nav}
      commands={commands}
      theme={theme}
      onToggleTheme={toggle}
      onLogout={onLogout}
      careToggle={user.role === 'patient' ? care : undefined}
    >
      <ErrorBoundary>
        <Suspense fallback={<LoadingState />}>
          <Routes>
            <Route path="/doctor" element={<Gate user={user} role="doctor"><DoctorWorkstation /></Gate>} />
            <Route path="/frontdesk" element={<Gate user={user} role="receptionist"><FrontdeskWorkstation /></Gate>} />
            <Route path="/triage" element={<Gate user={user} role="triage_nurse"><NurseWorkstation /></Gate>} />
            <Route path="/care" element={<Gate user={user} role="patient"><PatientWorkstation /></Gate>} />
            <Route path="/ops" element={<Gate user={user} role="ops_admin"><OpsWorkstation /></Gate>} />
            <Route path="/clinical" element={<Navigate to="/clinical/rules" replace />} />
            <Route path="/clinical/rules" element={<Gate user={user} role="clinical_lead"><GovernanceWorkstation /></Gate>} />
            <Route path="/clinical/evidence" element={<Gate user={user} role="clinical_lead"><GovernanceWorkstation /></Gate>} />
            <Route path="/clinical/quality" element={<Gate user={user} role="clinical_lead"><GovernanceWorkstation /></Gate>} />

            <Route path="/doctor/queue" element={<Navigate to="/doctor" replace />} />
            <Route path="/frontdesk/requests" element={<Navigate to="/frontdesk" replace />} />
            <Route path="/triage/inbox" element={<Navigate to="/triage" replace />} />
            <Route path="/patient/*" element={<Navigate to="/care" replace />} />
            <Route path="/ops/*" element={<Navigate to="/ops" replace />} />

            <Route path="*" element={<Navigate to={workspace.nav[0].path} replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </WorkstationShell>
  )
}

function Gate({ user, role, children }: { user: User; role: Role; children: ReactNode }) {
  return user.role === role ? <>{children}</> : <Navigate to={workspaceFor(user.role).nav[0].path} replace />
}
