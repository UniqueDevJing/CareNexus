import { useState, type FormEvent } from 'react'
import { ShieldCheck, Sparkles, Stethoscope } from 'lucide-react'
import { api } from '../lib/api'
import { canonicalRole } from '../app/workspaces'
import type { User } from '../lib/types'
import { Badge, Button, Field, Input, Panel } from '../components/ui/primitives'

type AuthWire = {
  username: string
  name?: string
  real_name?: string
  role?: string
  workspaceRole?: string
  capabilities?: string[]
}

const DEMO_ACCOUNTS = [
  { role: '患者演示', username: 'patient', desc: 'AI 预问诊、分流选号、缴费与健康档案' },
  { role: '门诊医生', username: 'doctor', desc: '三栏接诊台、AI 病历摘要采纳、检查处方' },
  { role: '分诊护士', username: 'nurse', desc: '红旗复核升级、药房发药、检验结果回传' },
  { role: '门诊服务台', username: 'frontdesk', desc: '排班日历、弹性加号、改期与到院签到' },
  { role: '临床负责人', username: 'clinical', desc: '红旗规则、知识库上传审核、RRF 检索测试' },
  { role: '平台运维', username: 'ops', desc: 'Agent 瀑布流 Trace、Golden Eval、FHIR 网关' }
]

export function AuthWorkstation({
  initialMode = 'login',
  onSignedIn
}: {
  initialMode?: 'login' | 'register'
  onSignedIn: (user: User) => void
}) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [realName, setRealName] = useState('')
  const [phone, setPhone] = useState('')
  const [idCard, setIdCard] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const payload =
        mode === 'login'
          ? await api.post<AuthWire>('/auth/login', { username: username.trim(), password })
          : await api.post<AuthWire>('/auth/register', {
              username: username.trim(),
              password,
              realName: realName.trim(),
              phone: phone.trim(),
              idCard: idCard.trim()
            })
      onSignedIn({
        username: payload.username,
        name: payload.name || payload.real_name || payload.username,
        role: canonicalRole(payload.workspaceRole || payload.role),
        capabilities: Array.isArray(payload.capabilities) ? payload.capabilities : [],
        isAdmin: String(payload.role || '').toLowerCase() === 'admin'
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : '认证失败，请检查账号或密码')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="flex h-12 items-center justify-between border-b border-chrome-line bg-chrome px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-signal text-on-signal text-xs font-bold">
            CN
          </div>
          <span className="text-xs font-semibold text-ink">CareNexus · 仁和医院智慧临床协同平台</span>
        </div>
        <Badge tone="verified">
          <ShieldCheck className="h-3 w-3" />
          HttpOnly 鉴权 · 审计留痕
        </Badge>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-6 px-4 py-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-agent-line bg-agent-wash px-2.5 py-1 text-[11px] font-medium text-agent">
            <Sparkles className="h-3.5 w-3.5" />
            Clinical Precision + Ambient AI Workstation
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            真实三甲医院多角色临床智能协同系统
          </h1>
          <p className="text-xs leading-relaxed text-ink-secondary sm:text-sm">
            融合 ReAct 受控工具推理、RRF 循证指南检索、危急红旗硬拦截与全流程 HIS 闭环。所有 AI 结论均附带四维置信核验与可追溯出处，临床决策始终由执业医护最终签署。
          </p>

          <Panel className="overflow-hidden">
            <div className="border-b border-line bg-head/50 px-4 py-2 text-xs font-semibold text-ink">
              快速切换院内角色演示账号（默认密码 123456）
            </div>
            <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {DEMO_ACCOUNTS.map(acc => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setMode('login')
                    setUsername(acc.username)
                    setPassword('123456')
                    setError('')
                  }}
                  className="flex flex-col items-start gap-0.5 border-b border-line px-4 py-2.5 text-left transition-colors hover:bg-hover cursor-pointer"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-semibold text-signal">{acc.role}</span>
                    <Badge tone="neutral">{acc.username}</Badge>
                  </div>
                  <span className="text-[11px] text-ink-tertiary">{acc.desc}</span>
                </button>
              ))}
            </div>
          </Panel>
        </div>

        <div className="lg:col-span-5">
          <Panel className="p-6">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Stethoscope className="h-4 w-4 text-signal" />
                <h2 className="text-sm font-semibold text-ink">
                  {mode === 'login' ? '统一工作台登录' : '患者自助建档注册'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMode(m => (m === 'login' ? 'register' : 'login'))
                  setError('')
                }}
                className="text-xs font-medium text-signal hover:underline cursor-pointer"
              >
                {mode === 'login' ? '新患者注册' : '返回登录'}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <Field label="账号" required>
                <Input
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="请输入用户名（如 patient / doctor）"
                  required
                />
              </Field>
              <Field label="密码" required>
                <Input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  required
                />
              </Field>

              {mode === 'register' ? (
                <>
                  <Field label="真实姓名" required>
                    <Input value={realName} onChange={e => setRealName(e.target.value)} required />
                  </Field>
                  <Field label="手机号" required>
                    <Input value={phone} onChange={e => setPhone(e.target.value)} required />
                  </Field>
                  <Field label="身份证号" required>
                    <Input value={idCard} onChange={e => setIdCard(e.target.value)} required />
                  </Field>
                </>
              ) : null}

              {error ? (
                <div className="rounded border border-critical-line bg-critical-wash px-3 py-2 text-xs text-critical">
                  {error}
                </div>
              ) : null}

              <Button type="submit" variant="primary" size="md" loading={busy} className="w-full">
                {mode === 'login' ? '登录进入工作台' : '完成注册并登录'}
              </Button>
            </form>
          </Panel>
        </div>
      </main>
    </div>
  )
}
