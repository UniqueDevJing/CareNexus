import { useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { canonicalRole } from '../app/workspaces'
import type { User } from '../lib/types'
import { Button, Field, Input, Panel, Select } from '../components/ui/primitives'

type AuthWire = {
  username: string
  name?: string
  real_name?: string
  role?: string
  workspaceRole?: string
  capabilities?: string[]
  mustChangePassword?: boolean
}

/**
 * 登录 / 注册共用一张卡。
 * 版面保持克制：品牌标识、一句话定位、账号密码、提交按钮、注册入口与底部合规免责小字。
 */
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
  const [gender, setGender] = useState('')
  const [age, setAge] = useState('')
  const [phone, setPhone] = useState('')
  const [idCard, setIdCard] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (mode === 'register' && !gender) {
      setError('请选择性别')
      return
    }
    setBusy(true)
    try {
      const payload =
        mode === 'login'
          ? await api.post<AuthWire>('/auth/login', { username: username.trim(), password })
          : await api.post<AuthWire>('/auth/register', {
              username: username.trim(),
              password,
              // 后端注册要的是 name / id_card，不是 realName / idCard
              name: realName.trim(),
              gender,
              age: age.trim() ? Number(age) : undefined,
              phone: phone.trim(),
              id_card: idCard.trim()
            })
      onSignedIn({
        username: payload.username,
        name: payload.name || payload.real_name || payload.username,
        role: canonicalRole(payload.workspaceRole || payload.role),
        capabilities: Array.isArray(payload.capabilities) ? payload.capabilities : [],
        isAdmin: String(payload.role || '').toLowerCase() === 'admin',
        mustChangePassword: payload.mustChangePassword === true
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : '账号或密码错误')
    } finally {
      setBusy(false)
    }
  }

  const switchMode = () => {
    setMode(m => (m === 'login' ? 'register' : 'login'))
    setError('')
  }

  return (
    <div className="cx-atmosphere relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4 py-12 text-ink">
      {/* 背景特效层：漂移光斑 + 暗角，均在内容之下，不参与信息层级 */}
      <div className="cx-aurora" aria-hidden="true" />
      <div className="cx-vignette" aria-hidden="true" />

      <div className="relative w-full max-w-[720px]">
        <div className="cx-auth-glow" aria-hidden="true" />
        <Panel className="cx-fade-up relative w-full rounded-3xl border-line-strong bg-surface/95 p-8 shadow-[var(--shadow-auth)] backdrop-blur-xl sm:p-14">
          {/* 卡头：品牌标识 + 注册入口，下方细线与表单区分隔 */}
          <div className="mb-9 flex items-center justify-between gap-4 border-b border-line pb-7">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-signal-line bg-signal text-on-signal text-xl font-bold shadow-lg">
                CN
              </div>
              <div className="min-w-0">
                <h1 className="text-[32px] font-bold leading-none tracking-tight text-ink">CareNexus</h1>
                <p className="mt-1.5 text-xs text-ink-tertiary">门诊智能分诊与临床协同工作台</p>
              </div>
            </div>
            <button
              type="button"
              onClick={switchMode}
              className="shrink-0 rounded-md px-2.5 py-1.5 text-[14px] font-medium text-signal transition-colors hover:bg-signal-wash hover:underline cursor-pointer"
            >
              {mode === 'login' ? '新患者注册' : '返回登录'}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <Field label="账号" required>
              <Input
                className="h-14 px-4 text-[15px]"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="请输入账号"
                autoComplete="username"
                required
              />
            </Field>
            <Field label="密码" required>
              <Input
                className="h-14 px-4 text-[15px]"
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="请输入密码"
                autoComplete="current-password"
                required
              />
            </Field>

            {mode === 'register' ? (
              <>
                <Field label="真实姓名" required>
                  <Input
                    className="h-14 px-4 text-[15px]"
                    value={realName}
                    onChange={e => setRealName(e.target.value)}
                    required
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="性别" required>
                    <Select
                      aria-label="性别"
                      className="h-14 px-4 text-[15px]"
                      value={gender}
                      onChange={e => setGender(e.target.value)}
                      required
                    >
                      <option value="">请选择</option>
                      <option value="男">男</option>
                      <option value="女">女</option>
                    </Select>
                  </Field>
                  <Field label="年龄">
                    <Input
                      className="h-14 px-4 text-[15px]"
                      type="number"
                      min={0}
                      max={130}
                      value={age}
                      onChange={e => setAge(e.target.value)}
                      placeholder="如 34"
                    />
                  </Field>
                </div>
                <Field label="手机号" required>
                  <Input
                    className="h-14 px-4 text-[15px]"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    required
                  />
                </Field>
                <Field label="身份证号" required>
                  <Input
                    className="h-14 px-4 text-[15px]"
                    value={idCard}
                    onChange={e => setIdCard(e.target.value)}
                    required
                  />
                </Field>
              </>
            ) : null}

            {error ? (
              <div className="rounded-md border border-critical-line bg-critical-wash px-4 py-3 text-sm text-critical" role="alert">
                {error}
              </div>
            ) : null}

            <Button type="submit" variant="primary" loading={busy} className="mt-2 h-14 w-full text-[15px] font-semibold">
              {mode === 'login' ? '登录' : '注册'}
            </Button>

            <p className="pt-2 text-center text-[11.5px] leading-relaxed text-ink-tertiary">
              演示环境 · 合成数据，请勿录入真实患者信息；结果仅供参考，不替代执业医生诊断。
            </p>
          </form>
        </Panel>
      </div>
    </div>
  )
}
