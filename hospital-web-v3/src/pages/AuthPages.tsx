import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, Sparkles, Stethoscope, UserRound } from 'lucide-react'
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

const viteEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean; VITE_ENABLE_DEMO_LOGIN?: string } }).env
const showDemoAccounts = Boolean(viteEnv?.DEV || viteEnv?.VITE_ENABLE_DEMO_LOGIN === 'true')
const demoAccounts = [
  { label: '患者端', username: 'patient' },
  { label: '门诊服务台', username: 'frontdesk' },
  { label: '分流护士', username: 'nurse' },
  { label: '接诊医生', username: 'doctor' },
  { label: '临床负责人', username: 'clinical' },
  { label: '平台运营', username: 'ops' }
]

function toUser(data: AuthPayload): User {
  return {
    username: data.username,
    name: data.name || data.real_name || data.username,
    role: canonicalRole(data.workspaceRole || data.role),
    capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
    isAdmin: String(data.role || '').toLowerCase() === 'admin'
  }
}

function AuthShell({ mode, children }: { mode: 'login' | 'register'; children: ReactNode }) {
  return (
    <main className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--bg)]">
      <section
        className="hidden lg:flex lg:col-span-6 flex-col justify-between p-10 xl:p-14 text-[var(--surface-sunk)] relative overflow-hidden auth-brand-panel"
        aria-label="CareNexus 产品说明"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 grid place-items-center font-bold text-white shadow-sm">C</span>
            <div>
              <strong className="text-lg tracking-tight block text-white">CareNexus</strong>
              <span className="text-xs text-[var(--brand-on-dark-2)]">智能导诊与全周期就医协同平台</span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] text-[var(--brand-on-dark-2)]">
            六端临床协同
          </span>
        </div>

        <div className="my-auto py-8 max-w-xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs text-[var(--brand-on-dark-2)] mb-5">
            <Sparkles size={13} />
            临床安全护栏 · 全周期就医证据链
          </span>
          <h1 className="text-4xl xl:text-[42px] font-semibold tracking-tight leading-[1.18] text-white">
            让每一次就医，
            <br />
            都有清晰的下一步。
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[var(--brand-on-dark-2)]">
            患者口语描述、阴阳症状事实账本、红旗急诊拦截、精准分诊挂号与医生三栏协同接诊，沿着同一条可追溯的就医事件闭环推进。
          </p>

          <div className="mt-6 flex flex-wrap gap-2 text-[11px] text-[var(--brand-on-dark-2)]">
            <span className="px-2.5 py-1 rounded-lg bg-white/8 border border-white/12">RBAC 六角色隔离</span>
            <span className="px-2.5 py-1 rounded-lg bg-white/8 border border-white/12">循证医学 RAG 检索</span>
            <span className="px-2.5 py-1 rounded-lg bg-white/8 border border-white/12">7 日分时段智能排班</span>
          </div>

          {/* 悬浮玻璃态能力预览卡 */}
          <div className="mt-7 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between text-xs text-[var(--brand-on-dark-2)] pb-2.5 border-b border-white/10">
              <span className="font-medium text-white">就医智能体协同视图</span>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--success-soft)]/20 text-[var(--success-soft)]">安全边界受控</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 text-xs">
              <div className="flex items-center gap-2.5 bg-white/5 rounded-xl p-2.5 border border-white/5">
                <CheckCircle2 size={15} className="text-emerald-300 shrink-0" />
                <span><strong className="text-white">预问诊与事实账本：</strong>口语自动归一化，阳性/阴性症状患者核对</span>
              </div>
              <div className="flex items-center gap-2.5 bg-white/5 rounded-xl p-2.5 border border-white/5">
                <ShieldCheck size={15} className="text-amber-300 shrink-0" />
                <span><strong className="text-white">确定性医疗护栏：</strong>孕产/儿童年龄越界拦截，确定性红旗规则优先拦截急症并保留人工复核</span>
              </div>
              <div className="flex items-center gap-2.5 bg-white/5 rounded-xl p-2.5 border border-white/5">
                <Stethoscope size={15} className="text-cyan-300 shrink-0" />
                <span><strong className="text-white">医生三栏接诊台：</strong>一键生成现病史草稿、药品目录检索与过敏阻断</span>
              </div>
            </div>
          </div>
        </div>

        <div className="text-xs text-[var(--brand-on-dark-3)] flex items-center justify-between border-t border-white/10 pt-5">
          <span>不同角色进入各自独立授权的工作空间</span>
          <span>数据加密存储 · 辅助导诊不替代诊断</span>
        </div>
      </section>

      <section className="lg:col-span-6 flex items-center justify-center p-5 sm:p-8 lg:p-10">
        <div className="w-full max-w-[440px] bg-white rounded-2xl border border-[var(--line)] p-6 sm:p-8 shadow-[var(--shadow-lg)]">
          <Brand />
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--line)] mb-6" role="tablist" aria-label="认证方式切换">
            <Link
              to="/login"
              role="tab"
              aria-selected={mode === 'login'}
              className={`text-center py-2 rounded-lg text-xs font-medium transition-all ${
                mode === 'login'
                  ? 'bg-white text-[var(--text)] shadow-xs'
                  : 'text-[var(--subtle)] hover:text-[var(--text)]'
              }`}
            >
              工作台登录
            </Link>
            <Link
              to="/register"
              role="tab"
              aria-selected={mode === 'register'}
              className={`text-center py-2 rounded-lg text-xs font-medium transition-all ${
                mode === 'register'
                  ? 'bg-white text-[var(--text)] shadow-xs'
                  : 'text-[var(--subtle)] hover:text-[var(--text)]'
              }`}
            >
              注册患者账号
            </Link>
          </div>
          {children}
        </div>
      </section>
    </main>
  )
}

function Brand() {
  return (
    <div className="flex items-center justify-between gap-2.5 mb-5 pb-4 border-b border-[var(--line)] lg:hidden">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[var(--action-soft)] text-[var(--action)] border border-[var(--line)] font-bold grid place-items-center">C</span>
        <div>
          <strong className="text-sm text-[var(--text)] block leading-tight">CareNexus</strong>
          <span className="text-[11px] text-[var(--subtle)]">智能导诊与全周期就医平台</span>
        </div>
      </div>
    </div>
  )
}

export function LoginPage({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = toUser(await api.post<AuthPayload>('/auth/login', { username, password }))
      queryClient.clear()
      onSignedIn(user)
      navigate(workspaceFor(user.role).nav[0].path, { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '登录失败，请检查账号和密码')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell mode="login">
      <div className="mb-5">
        <h2 className="text-xl font-semibold text-[var(--text)]">进入你的工作台</h2>
        <p className="text-xs text-[var(--subtle)] mt-1 leading-relaxed">
          请使用账号登录，系统会按角色自动加载对应的患者、医护或治理工作区。
        </p>
      </div>

      {/* 演示环境快捷填入标签（折叠收起，仅开发或显式启用演示标志时展示） */}
      {showDemoAccounts && (
        <details className="mb-5 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] px-3.5 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-[var(--muted)] select-none">
            演示环境 6 角色快捷入口（点击展开填入体验凭据）
          </summary>
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {demoAccounts.map(acc => (
              <button
                key={acc.username}
                type="button"
                onClick={() => { setUsername(acc.username); setPassword('123456') }}
                className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                  username === acc.username
                    ? 'bg-[var(--action)] text-white border-[var(--action)]'
                    : 'bg-white text-[var(--muted)] border-black/10 hover:border-[var(--action)] hover:text-[var(--action)]'
                }`}
              >
                {acc.label} ({acc.username})
              </button>
            ))}
          </div>
        </details>
      )}

      <form onSubmit={submit}>
        <label className="input-field">
          <span>账号</span>
          <div className="input-with-icon">
            <KeyRound size={16} />
            <input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required placeholder="请输入账号" />
          </div>
        </label>
        <div className="input-field">
          <label htmlFor="login-password">密码</label>
          <div className="input-with-icon relative">
            <LockKeyhole size={16} />
            <input id="login-password" value={password} onChange={event => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'} autoComplete="current-password" required placeholder="请输入密码" className="pr-9" />
            <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? '切换为掩码' : '切换为明文'} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--subtle)] hover:text-[var(--text)] p-1">
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>
        {error && <div className="form-error mb-3" role="alert">{error}</div>}
        <button className="button button--primary button--login" disabled={loading}>
          {loading ? '正在验证账号…' : '登录工作台'}
        </button>
      </form>
      <p className="text-xs text-[var(--subtle)] mt-5 text-center">
        还没有患者账号？<Link className="text-[var(--action)] font-medium hover:underline" to="/register">注册患者账号</Link>
      </p>
    </AuthShell>
  )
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
    setError('')
    setLoading(true)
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
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell mode="register">
      <div className="mb-5">
        <h2 className="text-xl font-semibold text-[var(--text)]">注册患者账号</h2>
        <p className="text-xs text-[var(--subtle)] mt-1">注册后直接进入个人导诊与健康档案工作台。</p>
      </div>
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
        {error && <div className="form-error mb-3" role="alert">{error}</div>}
        <button className="button button--primary button--login" disabled={loading}>{loading ? '正在创建账号…' : '注册并进入工作台'}</button>
      </form>
      <p className="text-xs text-[var(--subtle)] mt-4 text-center">
        已有账号？<Link className="text-[var(--action)] font-medium hover:underline" to="/login">返回登录</Link>
      </p>
    </AuthShell>
  )
}
