import { useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { canonicalRole } from '../app/workspaces'
import type { User } from '../lib/types'
import { Button, Field, Input, Panel } from '../components/ui/primitives'

type AuthWire = {
  username: string
  name?: string
  real_name?: string
  role?: string
  workspaceRole?: string
  capabilities?: string[]
}

const DEMO_ROLES = [
  { label: '患者', username: 'patient' },
  { label: '医生', username: 'doctor' },
  { label: '护士', username: 'nurse' },
  { label: '服务台', username: 'frontdesk' },
  { label: '临床', username: 'clinical' },
  { label: '运维', username: 'ops' }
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
      setError(err instanceof Error ? err.message : '账号或密码错误')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-8 text-ink">
      <Panel className="w-full max-w-sm p-6">
        <div className="mb-5 flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-signal text-on-signal text-xs font-bold">
              CN
            </div>
            <div>
              <h1 className="text-sm font-semibold text-ink">
                {mode === 'login' ? 'CareNexus · 仁和医院' : '患者建档注册'}
              </h1>
            </div>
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
              placeholder="请输入账号"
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
            {mode === 'login' ? '登录进入工作台' : '注册并登录'}
          </Button>
        </form>

        {mode === 'login' ? (
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-2 text-[11px] text-ink-tertiary">演示角色一键填入（密码 123456）</div>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_ROLES.map(r => (
                <button
                  key={r.username}
                  type="button"
                  onClick={() => {
                    setUsername(r.username)
                    setPassword('123456')
                    setError('')
                  }}
                  className="rounded border border-line bg-raised px-2 py-1 text-[11px] text-ink-secondary hover:border-signal hover:text-signal cursor-pointer"
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </Panel>
    </main>
  )
}
