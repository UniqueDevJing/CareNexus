import { lazy, Suspense, useEffect } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './lib/api'
import { canonicalRole, workspaceFor } from './app/workspaces'
import { useFamilyStore } from './app/familyStore'
import { AppFrame } from './components/AppFrame'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LoginPage, RegisterPage } from './pages/AuthPages'
const GovernanceWorkspace = lazy(() => import('./pages/GovernanceWorkspace').then(module => ({ default: module.GovernanceWorkspace })))
const OperationsWorkspace = lazy(() => import('./pages/OperationsWorkspace').then(module => ({ default: module.OperationsWorkspace })))
const PatientCase = lazy(() => import('./pages/PatientCase').then(module => ({ default: module.PatientCase })))
const PatientProgress = lazy(() => import('./pages/PatientCase').then(module => ({ default: module.PatientProgress })))
const PatientProfilePage = lazy(() => import('./pages/PatientProfilePage').then(module => ({ default: module.PatientProfilePage })))
const DoctorConsultWorkbench = lazy(() => import('./pages/DoctorConsultWorkbench').then(module => ({ default: module.DoctorConsultWorkbench })))
const QueueWorkspace = lazy(() => import('./pages/QueueWorkspace').then(module => ({ default: module.QueueWorkspace })))
import type { Role, User } from './lib/types'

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
  } catch { return null }
}

type SessionState = { user: User | null; setUser: (user: User | null) => void }
const useSession = create<SessionState>(set => ({
  user: readUser(),
  setUser: user => {
    try {
      if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted contexts
    }
    set({ user })
  }
}))

export default function App() {
  return <ErrorBoundary><Routes><Route path="/login" element={<LoginPage onSignedIn={user => useSession.getState().setUser(user)} />} /><Route path="/register" element={<RegisterPage onSignedIn={user => useSession.getState().setUser(user)} />} /><Route path="*" element={<ProtectedRoutes />} /></Routes></ErrorBoundary>
}

function ProtectedRoutes() {
  const user = useSession(state => state.user)
  const setUser = useSession(state => state.setUser)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // 本地缓存的角色只用于首屏；真实角色必须由服务端会话复核，避免缓存被改写后越权渲染。
  const me = useQuery({ queryKey: ['auth-me'], enabled: Boolean(user), staleTime: 60_000, retry: false, queryFn: () => api.get<AuthPayload>('/auth/me') })

  useEffect(() => {
    if (!me.data || !user) return
    const server = toUser(me.data)
    const capsChanged = JSON.stringify(server.capabilities) !== JSON.stringify(user.capabilities)
    if (server.role !== user.role || server.name !== user.name || server.username !== user.username || server.isAdmin !== user.isAdmin || capsChanged) {
      setUser(server)
    }
  }, [me.data, setUser, user])

  useEffect(() => {
    const expire = () => {
      queryClient.clear()
      useFamilyStore.getState().setActivePatientId(null)
      setUser(null)
      navigate('/login', { replace: true })
    }
    window.addEventListener('carenexus:session-expired', expire)
    return () => window.removeEventListener('carenexus:session-expired', expire)
  }, [navigate, queryClient, setUser])

  if (!user) return <Navigate to="/login" replace />
  return <AppFrame user={user} onLogout={() => setUser(null)}><ErrorBoundary><Suspense fallback={<p role="status">正在加载工作台…</p>}><Routes>
    <Route path="/patient/case" element={<RoleRoute user={user} role="patient"><PatientCase /></RoleRoute>} />
    <Route path="/patient/progress" element={<RoleRoute user={user} role="patient"><PatientProgress /></RoleRoute>} />
    <Route path="/patient/profile" element={<RoleRoute user={user} role="patient"><PatientProfilePage /></RoleRoute>} />
    <Route path="/frontdesk/requests" element={<RoleRoute user={user} role="receptionist"><QueueWorkspace mode="frontdesk" /></RoleRoute>} />
    <Route path="/triage/inbox" element={<RoleRoute user={user} role="triage_nurse"><QueueWorkspace mode="triage" /></RoleRoute>} />
    <Route path="/doctor/queue" element={<RoleRoute user={user} role="doctor"><DoctorConsultWorkbench /></RoleRoute>} />
    <Route path="/clinical/rules" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="rules" /></RoleRoute>} />
    <Route path="/clinical/evidence" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="evidence" /></RoleRoute>} />
    <Route path="/clinical/quality" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="quality" /></RoleRoute>} />
    <Route path="/ops/overview" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="overview" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="/ops/runs" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="runs" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="/ops/audit" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="audit" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="/ops/access" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="access" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="*" element={<Navigate to={workspaceFor(user.role).nav[0].path} replace />} />
  </Routes></Suspense></ErrorBoundary></AppFrame>
}

function RoleRoute({ user, role, children }: { user: User; role: Role; children: ReactNode }) {
  return user.role === role ? <>{children}</> : <Navigate to={workspaceFor(user.role).nav[0].path} replace />
}
