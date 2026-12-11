import { useState, type FormEvent } from 'react'
import { Moon, Sun } from 'lucide-react'
import { api } from '../lib/api'
import { canonicalRole } from '../app/workspaces'
import { useTheme } from '../console/theme'
import type { User } from '../lib/types'
import { Button, Field, Input, Panel, Select } from '../components/ui/primitives'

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
  const { theme, toggle } = useTheme('patient')
  const [mode, setMode] = useState<'login' | 'register'>(initialMode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [realName, setRealName] = useState('')
  const [gender, setGender] = useState('男')
  const [age, setAge] = useState('')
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
        isAdmin: String(payload.role || '').toLowerCase() === 'admin'
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : '账号或密码错误')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="relative flex min-h-screen flex-col bg-canvas text-ink"
      style={{
        backgroundImage: 'radial-gradient(var(--line) 1px, transparent 1px)',
        backgroundSize: '24px 24px'
      }}
    >
      <div className="flex h-14 items-center justify-end px-6">
        <button
          type="button"
          onClick={toggle}
          aria-label={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line-strong bg-surface text-ink-secondary hover:text-ink cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <main className="flex flex-1 items-center justify-center px-4 pb-14">
        <Panel className="w-full max-w-[520px] rounded-xl border-line-strong p-10 shadow-lg sm:p-12">
          <div className="mb-8 flex items-center justify-between border-b border-line pb-5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-signal text-on-signal text-base font-bold">
                CN
              </div>
              <h1 className="text-xl font-bold tracking-tight text-ink">
                {mode === 'login' ? 'CareNexus' : '患者注册'}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => {
                setMode(m => (m === 'login' ? 'register' : 'login'))
                setError('')
              }}
              className="text-sm font-medium text-signal hover:underline cursor-pointer"
            >
              {mode === 'login' ? '新患者注册' : '返回登录'}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <Field label="账号" required>
              <Input
                className="h-12 px-3.5 text-sm"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="请输入账号"
                required
              />
            </Field>
            <Field label="密码" required>
              <Input
                className="h-12 px-3.5 text-sm"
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
                  <Input className="h-12 px-3.5 text-sm" value={realName} onChange={e => setRealName(e.target.value)} required />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="性别">
                    <Select aria-label="性别" className="h-12 px-3.5 text-sm" value={gender} onChange={e => setGender(e.target.value)}>
                      <option value="男">男</option>
                      <option value="女">女</option>
                    </Select>
                  </Field>
                  <Field label="年龄">
                    <Input className="h-12 px-3.5 text-sm" type="number" min={0} max={130} value={age} onChange={e => setAge(e.target.value)} placeholder="如 34" />
                  </Field>
                </div>
                <Field label="手机号" required>
                  <Input className="h-12 px-3.5 text-sm" value={phone} onChange={e => setPhone(e.target.value)} required />
                </Field>
                <Field label="身份证号" required>
                  <Input className="h-12 px-3.5 text-sm" value={idCard} onChange={e => setIdCard(e.target.value)} required />
                </Field>
              </>
            ) : null}

            {error ? (
              <div className="rounded-md border border-critical-line bg-critical-wash px-3.5 py-2.5 text-sm text-critical">
                {error}
              </div>
            ) : null}

            <Button type="submit" variant="primary" loading={busy} className="mt-2 h-12 w-full text-sm font-semibold">
              {mode === 'login' ? '登录' : '注册'}
            </Button>
          </form>
        </Panel>
      </main>
    </div>
  )
}
