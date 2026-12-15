import { lazy, Suspense, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { api } from './lib/api'
import { canonicalRole, workspaceFor } from './app/workspaces'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Button, ErrorState, Field, Input, LoadingState, Panel } from './components/ui/primitives'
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
  mustChangePassword?: boolean
}

function toUser(data: AuthPayload): User {
  return {
    username: data.username,
    name: data.name || data.real_name || data.username,
    role: canonicalRole(data.workspaceRole || data.role),
    capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
    isAdmin: String(data.role || '').toLowerCase() === 'admin',
    mustChangePassword: data.mustChangePassword === true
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
      isAdmin: parsed.isAdmin === true,
      mustChangePassword: parsed.mustChangePassword === true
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
  // 全站单轨暗色：useTheme 负责把 data-theme 写到 <html> 上，登录页同样生效
  useTheme()

  const handleSignedIn = (user: User) => {
    setUser(user)
    navigate(user.role === 'unknown' ? '/' : workspaceFor(user.role).nav[0].path, { replace: true })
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

  const handleLogout = async () => {
    await api.post('/auth/logout').catch(() => {})
    queryClient.clear()
    setUser(null)
    navigate('/login', { replace: true })
  }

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
      server.mustChangePassword !== user.mustChangePassword ||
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
  // 会话校验失败（网络/服务异常）不得用 localStorage 旧资料进工作台：
  // 角色与权限可能已变更，停在错误态重试或退出重登。
  if (me.isError && !me.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <Panel className="w-full max-w-md space-y-4 p-8">
          <h1 className="text-lg font-semibold">会话校验失败</h1>
          <ErrorState
            title="无法确认当前登录状态"
            description="为避免使用过期角色进入工作台，已暂停加载。请重试，或退出后重新登录。"
            onRetry={() => void me.refetch()}
          />
          <Button onClick={() => void handleLogout()}>退出登录</Button>
        </Panel>
      </div>
    )
  }
  if (user.role === 'unknown') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <Panel className="w-full max-w-md space-y-4 p-8">
          <h1 className="text-lg font-semibold">账号角色未授权</h1>
          <p className="text-sm text-muted">当前账号角色不在系统授权范围内，无法进入任何工作台。请联系管理员核对角色配置。</p>
          <Button variant="primary" onClick={() => void handleLogout()}>
            退出登录
          </Button>
        </Panel>
      </div>
    )
  }
  if (user.mustChangePassword) {
    return <ChangePasswordGate user={user} onDone={setUser} onLogout={() => void handleLogout()} />
  }

  return <SignedIn user={user} onLogout={handleLogout} />
}

function SignedIn({ user, onLogout }: { user: User; onLogout: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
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
    <WorkstationShell user={user} nav={nav} commands={commands} onLogout={onLogout} careToggle={user.role === 'patient' ? care : undefined}>
      <ErrorBoundary>
        <Suspense fallback={<LoadingState />}>
          <Routes>
            <Route path="/doctor" element={<Navigate to="/doctor/emr" replace />} />
            <Route
              path="/doctor/:tab"
              element={
                <Gate user={user} role="doctor">
                  <DoctorWorkstation />
                </Gate>
              }
            />
            <Route path="/frontdesk" element={<Navigate to="/frontdesk/requests" replace />} />
            <Route
              path="/frontdesk/:tab"
              element={
                <Gate user={user} role="receptionist">
                  <FrontdeskWorkstation />
                </Gate>
              }
            />
            <Route path="/triage" element={<Navigate to="/triage/inbox" replace />} />
            <Route
              path="/triage/:tab"
              element={
                <Gate user={user} role="triage_nurse">
                  <NurseWorkstation />
                </Gate>
              }
            />
            <Route path="/care" element={<Navigate to="/care/triage" replace />} />
            <Route
              path="/care/:tab"
              element={
                <Gate user={user} role="patient">
                  <PatientWorkstation />
                </Gate>
              }
            />
            <Route path="/ops" element={<Navigate to="/ops/traces" replace />} />
            <Route
              path="/ops/:tab"
              element={
                <Gate user={user} role="ops_admin">
                  <OpsWorkstation user={user} />
                </Gate>
              }
            />
            <Route path="/clinical" element={<Navigate to="/clinical/evidence" replace />} />
            <Route
              path="/clinical/:tab"
              element={
                <Gate user={user} role="clinical_lead">
                  <GovernanceWorkstation />
                </Gate>
              }
            />

            {/* 旧深链继续可用，避免历史书签落到 404 */}
            <Route path="/doctor/queue" element={<Navigate to="/doctor/emr" replace />} />
            <Route path="/patient/*" element={<Navigate to="/care/triage" replace />} />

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

/** 临时密码首次登录强制改密：改密完成前不进入工作台。 */
function ChangePasswordGate({ user, onDone, onLogout }: { user: User; onDone: (u: User) => void; onLogout: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api.post<AuthPayload>('/auth/change-password', { currentPassword: current, newPassword: next })
      onDone({ ...toUser(data), username: user.username })
    } catch (err) {
      setError(err instanceof Error ? err.message : '改密失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
      <Panel className="w-full max-w-md space-y-4 p-8">
        <h1 className="text-lg font-semibold">首次登录请修改临时密码</h1>
        <Field label="当前临时密码" required>
          <Input type="password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="新密码（8-72 位）" required>
          <Input type="password" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" />
        </Field>
        {error ? (
          <p className="text-sm text-critical" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button variant="primary" loading={busy} disabled={!current || next.length < 8} onClick={() => void submit()}>
            修改密码
          </Button>
          <Button onClick={onLogout}>退出登录</Button>
        </div>
      </Panel>
    </div>
  )
}
