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
import { useV3Mode } from './domain/evidence'
const DoctorWorkbenchV3 = lazy(() => import('./features/doctor/page').then(module => ({ default: module.DoctorWorkbenchV3 })))
const OperationsV3 = lazy(() => import('./features/ops/page').then(module => ({ default: module.OperationsV3 })))
const PatientV3 = lazy(() => import('./features/patient/page').then(module => ({ default: module.PatientV3 })))
const QueueV3 = lazy(() => import('./features/queue/page').then(module => ({ default: module.QueueV3 })))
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
  // Bootstrap Gate：本地缓存仅作会话提示，未完成服务端 /auth/me 校验前不挂载特权路由，避免篡改 localStorage 出现短暂越权渲染窗口
  if (me.isLoading && !me.data) {
    return <WorkspaceSkeleton />
  }
  return <AppFrame user={user} onLogout={() => setUser(null)}><ErrorBoundary><Suspense fallback={<WorkspaceSkeleton />}><Routes>
    <Route path="/patient/case" element={<RoleRoute user={user} role="patient"><V3Switch name="patient" legacy={<PatientCase />} next={<PatientV3 />} /></RoleRoute>} />
    <Route path="/patient/progress" element={<RoleRoute user={user} role="patient"><PatientProgress /></RoleRoute>} />
    <Route path="/patient/profile" element={<RoleRoute user={user} role="patient"><PatientProfilePage /></RoleRoute>} />
    <Route path="/frontdesk/requests" element={<RoleRoute user={user} role="receptionist"><V3Switch name="queue" legacy={<QueueWorkspace mode="frontdesk" />} next={<QueueV3 mode="frontdesk" />} /></RoleRoute>} />
    <Route path="/triage/inbox" element={<RoleRoute user={user} role="triage_nurse"><V3Switch name="queue" legacy={<QueueWorkspace mode="triage" />} next={<QueueV3 mode="triage" />} /></RoleRoute>} />
    <Route path="/doctor/queue" element={<RoleRoute user={user} role="doctor"><V3Switch name="doctor" legacy={<DoctorConsultWorkbench />} next={<DoctorWorkbenchV3 />} /></RoleRoute>} />
    <Route path="/clinical/rules" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="rules" /></RoleRoute>} />
    <Route path="/clinical/evidence" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="evidence" /></RoleRoute>} />
    <Route path="/clinical/quality" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="quality" /></RoleRoute>} />
    <Route path="/ops/overview" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="overview" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="/ops/runs" element={<RoleRoute user={user} role="ops_admin"><V3Switch name="ops" legacy={<OperationsWorkspace mode="runs" isAdmin={user.isAdmin} />} next={<OperationsV3 />} /></RoleRoute>} />
    <Route path="/ops/audit" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="audit" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="/ops/access" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="access" isAdmin={user.isAdmin} /></RoleRoute>} />
    <Route path="*" element={<Navigate to={workspaceFor(user.role).nav[0].path} replace />} />
  </Routes></Suspense></ErrorBoundary></AppFrame>
}

function RoleRoute({ user, role, children }: { user: User; role: Role; children: ReactNode }) {
  return user.role === role ? <>{children}</> : <Navigate to={workspaceFor(user.role).nav[0].path} replace />
}

/** 灰度开关：useV3Mode 返回 'all' 或对应路由名时启用 v3 页面。 */
function V3Switch({ name, legacy, next }: { name: string; legacy: ReactNode; next: ReactNode }) {
  const mode = useV3Mode()
  return <>{mode === 'all' || mode === name ? next : legacy}</>
}

function WorkspaceSkeleton() {
  return (
    <div className="min-h-screen bg-surface-sunk p-6" role="status" aria-label="正在加载工作台">
      <div className="max-w-[1440px] mx-auto bg-white border border-line rounded-xl overflow-hidden animate-pulse">
        <div className="h-14 border-b border-line px-5 flex items-center justify-between">
          <div className="h-4 w-40 bg-line rounded" />
          <div className="h-7 w-28 bg-line rounded" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_0.85fr] divide-y lg:divide-y-0 lg:divide-x divide-line min-h-[520px]">
          <div className="p-6 space-y-4">
            <div className="h-24 bg-surface-muted rounded-lg" />
            <div className="h-14 w-3/4 bg-surface-muted rounded-lg" />
            <div className="h-14 w-1/2 bg-surface-muted rounded-lg ml-auto" />
          </div>
          <div className="p-6 space-y-4 bg-surface-sunk">
            <div className="h-5 w-24 bg-line rounded" />
            <div className="h-20 bg-surface-muted rounded-lg" />
            <div className="h-10 bg-line rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  )
}
