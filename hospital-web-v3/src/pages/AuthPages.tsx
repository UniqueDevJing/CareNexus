import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, LockKeyhole, UserRound } from 'lucide-react'
import { api } from '../lib/api'
import { canonicalRole, workspaceFor } from '../app/workspaces'
import type { User } from '../lib/types'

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

function AuthShell({ children }: { children: ReactNode }) {
  return <main className="login-page">
    <section className="login-brand-panel" aria-label="CareNexus 产品说明">
      <div className="login-brand-mark"><span className="brand-symbol">C</span><strong>CareNexus</strong></div>
      <div className="login-brand-copy"><span className="eyebrow">CARE OPERATIONS</span><h1>让每一次就医，<br />都有清晰的下一步。</h1><p>患者描述、事实确认、人工复核与临床接诊，沿着同一条可回看的就医事件协同。</p></div>
      <div className="login-role-note"><span>安全边界</span><strong>不同角色只看到被授权的工作台</strong><small>登录后将自动进入对应的患者、服务台或临床工作区。</small></div>
    </section>
    <section className="login-form-panel"><div className="login-form-wrap">{children}</div></section>
  </main>
}

function Brand() {
  return <div className="login-brand"><span className="brand-symbol">C</span><strong>CareNexus</strong></div>
}

export function LoginPage({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(''); setLoading(true)
    try {
      const user = toUser(await api.post<AuthPayload>('/auth/login', { username, password }))
      queryClient.clear()
      onSignedIn(user)
      navigate(workspaceFor(user.role).nav[0].path, { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '登录失败，请检查账号和密码')
    } finally { setLoading(false) }
  }

  return <AuthShell>
    <Brand />
    <div className="login-heading"><span className="eyebrow">WORKSPACE ACCESS</span><h2>进入你的工作台</h2><p>请使用医院发放的账号登录，系统会按角色加载可用功能。</p></div>
    <form onSubmit={submit}>
      <label className="input-field"><span>账号</span><div className="input-with-icon"><KeyRound size={16} /><input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required placeholder="请输入账号" /></div></label>
      <label className="input-field"><span>密码</span><div className="input-with-icon"><LockKeyhole size={16} /><input value={password} onChange={event => setPassword(event.target.value)} type="password" autoComplete="current-password" required placeholder="请输入密码" /></div></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="button button--primary button--login" disabled={loading}>{loading ? '正在验证账号' : '登录工作台'}</button>
    </form>
    <p className="login-footnote">还没有患者账号？<Link className="login-switch" to="/register">注册患者账号</Link>。遇到角色或档案绑定问题，请联系医院管理员处理。</p>
  </AuthShell>
}

export function RegisterPage({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ username: '', password: '', name: '', gender: '', age: '', phone: '', id_card: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const update = (key: keyof typeof form) => (value: string) => setForm(previous => ({ ...previous, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(''); setLoading(true)
    try {
      const payload = {
        username: form.username.trim(),
        password: form.password,
        name: form.name.trim(),
        gender: form.gender,
        age: form.age.trim() === '' ? null : Number(form.age),
        phone: form.phone.trim(),
        id_card: form.id_card.trim()
      }
      const user = toUser(await api.post<AuthPayload>('/auth/register', payload))
      queryClient.clear()
      onSignedIn(user)
      navigate(workspaceFor(user.role).nav[0].path, { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '注册未完成，请检查填写内容后重试')
    } finally { setLoading(false) }
  }

  return <AuthShell>
    <Brand />
    <div className="login-heading"><span className="eyebrow">PATIENT SIGN UP</span><h2>注册患者账号</h2><p>注册后直接进入个人就医工作台；档案信息可在就诊前补充。</p></div>
    <form onSubmit={submit}>
      <label className="input-field"><span>账号</span><div className="input-with-icon"><KeyRound size={16} /><input value={form.username} onChange={event => update('username')(event.target.value)} autoComplete="username" required placeholder="4-32 位字母、数字或下划线" /></div></label>
      <label className="input-field"><span>密码</span><div className="input-with-icon"><LockKeyhole size={16} /><input value={form.password} onChange={event => update('password')(event.target.value)} type="password" autoComplete="new-password" required placeholder="8-72 个字符" /></div></label>
      <label className="input-field"><span>姓名</span><div className="input-with-icon"><UserRound size={16} /><input value={form.name} onChange={event => update('name')(event.target.value)} autoComplete="name" required placeholder="用于挂号与病历" /></div></label>
      <div className="register-grid">
        <label className="input-field"><span>性别</span><select value={form.gender} onChange={event => update('gender')(event.target.value)}><option value="">未填写</option><option value="男">男</option><option value="女">女</option></select></label>
        <label className="input-field"><span>年龄</span><input value={form.age} onChange={event => update('age')(event.target.value)} inputMode="numeric" placeholder="0-130" /></label>
      </div>
      <div className="register-grid">
        <label className="input-field"><span>手机号</span><input value={form.phone} onChange={event => update('phone')(event.target.value)} autoComplete="tel" placeholder="选填" /></label>
        <label className="input-field"><span>身份证号</span><input value={form.id_card} onChange={event => update('id_card')(event.target.value)} placeholder="选填，加密保存" /></label>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="button button--primary button--login" disabled={loading}>{loading ? '正在创建账号' : '注册并进入工作台'}</button>
    </form>
    <p className="login-footnote">已有账号？<Link className="login-switch" to="/login">返回登录</Link>。</p>
  </AuthShell>
}
