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
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 text-ink">
      <Panel className="w-full max-w-[440px] p-8 shadow-sm">
        <div className="mb-6 flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-signal text-on-signal text-sm font-bold">
              CN
            </div>
            <h1 className="text-base font-semibold tracking-tight text-ink">
              {mode === 'login' ? 'CareNexus' : '患者注册'}
            </h1>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="账号" required>
            <Input
              className="h-10 px-3 text-sm"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="请输入账号"
              required
            />
          </Field>
          <Field label="密码" required>
            <Input
              className="h-10 px-3 text-sm"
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
                <Input className="h-10 px-3 text-sm" value={realName} onChange={e => setRealName(e.target.value)} required />
              </Field>
              <Field label="手机号" required>
                <Input className="h-10 px-3 text-sm" value={phone} onChange={e => setPhone(e.target.value)} required />
              </Field>
              <Field label="身份证号" required>
                <Input className="h-10 px-3 text-sm" value={idCard} onChange={e => setIdCard(e.target.value)} required />
              </Field>
            </>
          ) : null}

          {error ? (
            <div className="rounded border border-critical-line bg-critical-wash px-3 py-2.5 text-xs text-critical">
              {error}
            </div>
          ) : null}

          <Button type="submit" variant="primary" loading={busy} className="mt-2 h-11 w-full text-sm font-semibold">
            {mode === 'login' ? '登录' : '注册'}
          </Button>
        </form>
      </Panel>
    </main>
  )
}
