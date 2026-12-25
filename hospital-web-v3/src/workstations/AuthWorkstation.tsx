import { Eye, EyeOff, Lock, User as UserIcon } from 'lucide-react'
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { api } from '../lib/api'
import { canonicalRole } from '../app/workspaces'
import type { Role, User } from '../lib/types'
import { cn } from '../lib/cn'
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

type LastSignedIn = {
  username: string
  roleLabel: string
}

const LAST_USER_KEY = 'carenexus.lastSignedIn'
const LOGIN_THEME_KEY = 'carenexus.loginTheme'

type LoginThemeKey = 'obsidian' | 'amber' | 'cyan' | 'indigo'

const LOGIN_THEMES: Array<{
  key: LoginThemeKey
  label: string
  className: string
  swatchClass: string
  wallpaper: string
}> = [
  { key: 'obsidian', label: '曜黑琥珀绯红', className: 'cx-auth-obsidian', swatchClass: 'cx-auth-swatch-d', wallpaper: 'wallpapers/login-obsidian-amber.jpg' },
  { key: 'amber', label: '奶油云白暮橘', className: 'cx-auth-amber', swatchClass: 'cx-auth-swatch-a', wallpaper: 'wallpapers/login-amber-cream.jpg' },
  { key: 'cyan', label: '雾雪冰川蓝紫', className: 'cx-auth-cyan', swatchClass: 'cx-auth-swatch-b', wallpaper: 'wallpapers/login-cyan-iris.jpg' },
  { key: 'indigo', label: '午夜靛紫冰青', className: 'cx-auth-indigo', swatchClass: 'cx-auth-swatch-c', wallpaper: 'wallpapers/login-midnight-indigo.jpg' }
]

function readLoginTheme(): LoginThemeKey {
  try {
    const saved = window.localStorage.getItem(LOGIN_THEME_KEY)
    if (LOGIN_THEMES.some(t => t.key === saved)) return saved as LoginThemeKey
  } catch {
    // 忽略隐私模式等存储异常
  }
  return 'obsidian'
}

const ROLE_LABEL: Record<Role, string> = {
  patient: '患者服务台',
  doctor: '医生工作站',
  triage_nurse: '分诊护士台',
  receptionist: '门诊服务台',
  clinical_lead: '临床治理中心',
  ops_admin: '平台运维台',
  unknown: '工作台'
}

function readLastSignedIn(): LastSignedIn | null {
  try {
    const raw = window.localStorage.getItem(LAST_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LastSignedIn>
    if (typeof parsed.username === 'string' && parsed.username.trim()) {
      return {
        username: parsed.username.trim(),
        roleLabel: typeof parsed.roleLabel === 'string' && parsed.roleLabel ? parsed.roleLabel : '工作台'
      }
    }
    return null
  } catch {
    return null
  }
}

function saveLastSignedIn(username: string, role: Role) {
  try {
    window.localStorage.setItem(LAST_USER_KEY, JSON.stringify({ username, roleLabel: ROLE_LABEL[role] ?? '工作台' }))
  } catch {
    // 忽略隐私模式等存储异常
  }
}

/**
 * 登录 / 注册共用单卡（云朵白 × 橙色/橘色）。
 * 保持单卡聚焦，附带智能微交互：密码显隐、Caps Lock 提醒、上次登录账号记忆（绝不存密码）、注册双栏瘦身。
 */
export function AuthWorkstation({ initialMode = 'login', onSignedIn }: { initialMode?: 'login' | 'register'; onSignedIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [capsLockOn, setCapsLockOn] = useState(false)
  const [lastUser, setLastUser] = useState<LastSignedIn | null>(() => readLastSignedIn())
  const [realName, setRealName] = useState('')
  const [gender, setGender] = useState('')
  const [age, setAge] = useState('')
  const [phone, setPhone] = useState('')
  const [idCard, setIdCard] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [themeKey, setThemeKey] = useState<LoginThemeKey>(() => readLoginTheme())
  const activeTheme = LOGIN_THEMES.find(t => t.key === themeKey) ?? LOGIN_THEMES[0]

  const selectTheme = (key: LoginThemeKey) => {
    setThemeKey(key)
    try {
      window.localStorage.setItem(LOGIN_THEME_KEY, key)
    } catch {
      // 忽略隐私模式等存储异常
    }
  }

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
      const role = canonicalRole(payload.workspaceRole || payload.role)
      saveLastSignedIn(payload.username, role)
      setLastUser({ username: payload.username, roleLabel: ROLE_LABEL[role] ?? '工作台' })
      onSignedIn({
        username: payload.username,
        name: payload.name || payload.real_name || payload.username,
        role,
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

  const handlePasswordKey = (e: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState('CapsLock'))
  }

  const switchMode = () => {
    setMode(m => (m === 'login' ? 'register' : 'login'))
    setError('')
    setCapsLockOn(false)
  }

  return (
    <div
      className={cn(
        'cx-atmosphere cx-auth-base relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4 py-8 text-ink bg-cover bg-center bg-no-repeat transition-[background-image,color] duration-500',
        activeTheme.className
      )}
      style={{ backgroundImage: `url(${import.meta.env.BASE_URL}${activeTheme.wallpaper})` }}
    >
      {/* 柔和暗角层，突出中央毛玻璃登录框 */}
      <div className="cx-vignette" aria-hidden="true" />

      {/* 右上角极简 4 套壁纸主题切换器 */}
      <fieldset
        aria-label="登录页壁纸主题"
        className="cx-auth-switcher fixed top-5 right-5 z-20 flex items-center gap-2 rounded-full px-2.5 py-2 backdrop-blur-xl"
      >
        {LOGIN_THEMES.map(t => {
          const active = t.key === activeTheme.key
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => selectTheme(t.key)}
              aria-label={`切换主题：${t.label}`}
              aria-pressed={active}
              title={t.label}
              className={cn(
                'h-5 w-5 rounded-full transition-transform cursor-pointer',
                t.swatchClass,
                active ? 'scale-110 ring-2 ring-ink ring-offset-2 ring-offset-canvas' : 'opacity-75 hover:opacity-100 hover:scale-105'
              )}
            />
          )
        })}
      </fieldset>

      <div className={cn('relative w-full transition-all duration-200', mode === 'register' ? 'max-w-[620px]' : 'max-w-[540px]')}>
        <div className="cx-auth-glow" aria-hidden="true" />
        <div className="cx-auth-bezel cx-fade-up relative w-full rounded-[26px] p-[1px]">
          <Panel className="cx-auth-card relative w-full rounded-[25px] border-0 p-8 backdrop-blur-2xl sm:p-11">
            {/* 卡头：品牌标识 + 注册/登录切换 */}
            <div className="mb-7 flex items-center justify-between gap-4 border-b border-line pb-6">
              <div className="flex items-center gap-4">
                <div className="cx-brand-badge flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-signal text-xl font-bold text-on-signal shadow-[var(--shadow-pop)]">
                  CN
                </div>
                <div className="min-w-0">
                  <h1 className="text-[28px] font-bold leading-none tracking-tight text-ink">CareNexus</h1>
                  <p className="mt-2 text-[13px] text-ink-tertiary">门诊智能分诊与临床协同工作台</p>
                </div>
              </div>
              <button
                type="button"
                onClick={switchMode}
                className="shrink-0 rounded-lg border border-signal-line bg-signal-wash px-3 py-1.5 text-xs font-semibold text-signal transition-colors hover:bg-hover cursor-pointer"
              >
                {mode === 'login' ? '新患者注册' : '返回登录'}
              </button>
            </div>

            {mode === 'login' && lastUser && username !== lastUser.username ? (
              <button
                type="button"
                onClick={() => setUsername(lastUser.username)}
                className="mb-4 flex w-full items-center justify-between rounded-xl border border-dashed border-line-strong bg-raised/80 px-3.5 py-2 text-left text-xs text-ink-secondary transition-colors hover:border-signal-line hover:bg-signal-wash cursor-pointer"
              >
                <span className="truncate">
                  上次登录：<strong className="font-semibold text-ink">{lastUser.username}</strong>（{lastUser.roleLabel}）
                </span>
                <span className="ml-2 shrink-0 font-medium text-signal">填入</span>
              </button>
            ) : null}

            <form onSubmit={handleSubmit} className={mode === 'register' ? 'space-y-4' : 'space-y-5'}>
              <Field label="账号" required>
                <div className="relative flex items-center">
                  <UserIcon className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-tertiary" aria-hidden="true" />
                  <Input
                    className={cn('pl-10 pr-3 text-[15px]', mode === 'register' ? 'h-12' : 'h-[52px]')}
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="请输入账号"
                    autoComplete="username"
                    required
                  />
                </div>
              </Field>

              <Field label="密码" required>
                <div className="relative flex items-center">
                  <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-tertiary" aria-hidden="true" />
                  <Input
                    className={cn('pl-10 pr-10 text-[15px]', mode === 'register' ? 'h-12' : 'h-[52px]')}
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    onKeyUp={handlePasswordKey}
                    onKeyDown={handlePasswordKey}
                    placeholder="请输入密码"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd(v => !v)}
                    aria-label={showPwd ? '隐藏明文' : '明文显示'}
                    title={showPwd ? '隐藏明文' : '明文显示'}
                    className="absolute right-2.5 flex h-8 w-8 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:bg-hover hover:text-ink cursor-pointer"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {capsLockOn ? (
                  <p className="mt-1.5 text-[11px] font-medium text-caution" role="status">
                    提示：已开启大写锁定（Caps Lock）
                  </p>
                ) : null}
              </Field>

              {mode === 'register' ? (
                <>
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <Field label="真实姓名" required>
                      <Input className="h-11 px-3.5 text-sm" value={realName} onChange={e => setRealName(e.target.value)} required />
                    </Field>
                    <Field label="手机号" required>
                      <Input className="h-11 px-3.5 text-sm" value={phone} onChange={e => setPhone(e.target.value)} required />
                    </Field>
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <Field label="性别" required>
                      <Select aria-label="性别" className="h-11 px-3 text-sm" value={gender} onChange={e => setGender(e.target.value)} required>
                        <option value="">请选择</option>
                        <option value="男">男</option>
                        <option value="女">女</option>
                      </Select>
                    </Field>
                    <Field label="年龄">
                      <Input
                        className="h-11 px-3.5 text-sm"
                        type="number"
                        min={0}
                        max={130}
                        value={age}
                        onChange={e => setAge(e.target.value)}
                        placeholder="如 34"
                      />
                    </Field>
                  </div>
                  <Field label="身份证号" required>
                    <Input className="h-11 px-3.5 text-sm" value={idCard} onChange={e => setIdCard(e.target.value)} required />
                  </Field>
                </>
              ) : null}

              {error ? (
                <div className="rounded-lg border border-critical-line bg-critical-wash px-3.5 py-2.5 text-xs font-medium text-critical" role="alert">
                  {error}
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                loading={busy}
                className="cx-auth-btn mt-3 h-[52px] w-full rounded-xl text-[15.5px] font-semibold shadow-[var(--shadow-pop)]"
              >
                {mode === 'login' ? '登录' : '注册'}
              </Button>
            </form>
          </Panel>
        </div>
      </div>
    </div>
  )
}
