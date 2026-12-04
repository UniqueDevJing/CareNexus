import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, LockKeyhole } from 'lucide-react'
import { api } from './lib/api'
import { canonicalRole, workspaceFor } from './app/workspaces'
import { AppFrame } from './components/AppFrame'
import { GovernanceWorkspace } from './pages/GovernanceWorkspace'
import { OperationsWorkspace } from './pages/OperationsWorkspace'
import { PatientCase, PatientProgress } from './pages/PatientCase'
import { QueueWorkspace } from './pages/QueueWorkspace'
import type { Role, User } from './lib/types'

function readUser(): User | null {
  try {
    const raw = localStorage.getItem('carenexus_control_room_user')
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<User> & { workspaceRole?: string; real_name?: string }
    if (!parsed.username) return null
    return { username: parsed.username, name: parsed.name || parsed.real_name || parsed.username, role: canonicalRole(parsed.workspaceRole || parsed.role), capabilities: Array.isArray(parsed.capabilities) ? parsed.capabilities : [], isAdmin: parsed.isAdmin === true }
  } catch { return null }
}

type SessionState = { user: User | null; setUser: (user: User | null) => void }
const useSession = create<SessionState>(set => ({ user: readUser(), setUser: user => { if (user) localStorage.setItem('carenexus_control_room_user', JSON.stringify(user)); else localStorage.removeItem('carenexus_control_room_user'); set({ user }) } }))

export default function App() {
  return <Routes><Route path="/login" element={<LoginPage />} /><Route path="*" element={<ProtectedRoutes />} /></Routes>
}

function LoginPage() {
  const navigate = useNavigate(); const setUser = useSession(state => state.setUser); const queryClient = useQueryClient()
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setLoading(true)
    try {
      const data = await api.post<{ username: string; name?: string; real_name?: string; role?: string; workspaceRole?: string; capabilities?: string[]; isAdmin?: boolean }>('/auth/login', { username, password })
      const user: User = { username: data.username, name: data.name || data.real_name || data.username, role: canonicalRole(data.workspaceRole || data.role), capabilities: data.capabilities || [], isAdmin: String(data.role || '').toLowerCase() === 'admin' }
      queryClient.clear()
      setUser(user); navigate(workspaceFor(user.role).nav[0].path, { replace: true })
    } catch (cause) { setError(cause instanceof Error ? cause.message : '登录失败，请检查账号和密码') } finally { setLoading(false) }
  }
  return <main className="login-page">
    <section className="login-brand-panel" aria-label="CareNexus 产品说明">
      <div className="login-brand-mark"><span className="brand-symbol">C</span><strong>CareNexus</strong></div>
      <div className="login-brand-copy"><span className="eyebrow">CARE OPERATIONS</span><h1>让每一次就医，<br />都有清晰的下一步。</h1><p>患者描述、事实确认、人工复核与临床接诊，沿着同一条可回看的就医事件协同。</p></div>
      <div className="login-role-note"><span>安全边界</span><strong>不同角色只看到被授权的工作台</strong><small>登录后将自动进入对应的患者、服务台或临床工作区。</small></div>
    </section>
    <section className="login-form-panel"><div className="login-form-wrap"><div className="login-brand"><span className="brand-symbol">C</span><strong>CareNexus</strong></div><div className="login-heading"><span className="eyebrow">WORKSPACE ACCESS</span><h2>进入你的工作台</h2><p>请使用医院发放的账号登录，系统会按角色加载可用功能。</p></div><form onSubmit={submit}><label className="input-field"><span>账号</span><div className="input-with-icon"><KeyRound size={16} /><input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required placeholder="请输入账号" /></div></label><label className="input-field"><span>密码</span><div className="input-with-icon"><LockKeyhole size={16} /><input value={password} onChange={event => setPassword(event.target.value)} type="password" autoComplete="current-password" required placeholder="请输入密码" /></div></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="button button--primary button--login" disabled={loading}>{loading ? '正在验证账号' : '登录工作台'}</button></form><p className="login-footnote">遇到角色或档案绑定问题，请联系医院管理员处理。</p></div></section>
  </main>
}

function ProtectedRoutes() {
  const user = useSession(state => state.user); const setUser = useSession(state => state.setUser); const navigate = useNavigate(); const queryClient = useQueryClient()
  useEffect(() => {
    const expire = () => { queryClient.clear(); setUser(null); navigate('/login', { replace: true }) }
    window.addEventListener('carenexus:session-expired', expire)
    return () => window.removeEventListener('carenexus:session-expired', expire)
  }, [navigate, queryClient, setUser])
  if (!user) return <Navigate to="/login" replace />
  return <AppFrame user={user} onLogout={() => setUser(null)}><Routes><Route path="/patient/case" element={<RoleRoute user={user} role="patient"><PatientCase /></RoleRoute>} /><Route path="/patient/progress" element={<RoleRoute user={user} role="patient"><PatientProgress /></RoleRoute>} /><Route path="/frontdesk/requests" element={<RoleRoute user={user} role="receptionist"><QueueWorkspace mode="frontdesk" /></RoleRoute>} /><Route path="/frontdesk/schedule" element={<RoleRoute user={user} role="receptionist"><QueueWorkspace mode="frontdesk" /></RoleRoute>} /><Route path="/triage/inbox" element={<RoleRoute user={user} role="triage_nurse"><QueueWorkspace mode="triage" /></RoleRoute>} /><Route path="/doctor/queue" element={<RoleRoute user={user} role="doctor"><QueueWorkspace mode="doctor" /></RoleRoute>} /><Route path="/clinical/rules" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="rules" /></RoleRoute>} /><Route path="/clinical/evidence" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="evidence" /></RoleRoute>} /><Route path="/clinical/quality" element={<RoleRoute user={user} role="clinical_lead"><GovernanceWorkspace mode="quality" /></RoleRoute>} /><Route path="/ops/overview" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="overview" isAdmin={user.isAdmin} /></RoleRoute>} /><Route path="/ops/runs" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="runs" isAdmin={user.isAdmin} /></RoleRoute>} /><Route path="/ops/audit" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="audit" isAdmin={user.isAdmin} /></RoleRoute>} /><Route path="/ops/access" element={<RoleRoute user={user} role="ops_admin"><OperationsWorkspace mode="access" isAdmin={user.isAdmin} /></RoleRoute>} /><Route path="*" element={<Navigate to={workspaceFor(user.role).nav[0].path} replace />} /></Routes></AppFrame>
}

function RoleRoute({ user, role, children }: { user: User; role: Role; children: ReactNode }) {
  return user.role === role ? <>{children}</> : <Navigate to={workspaceFor(user.role).nav[0].path} replace />
}
