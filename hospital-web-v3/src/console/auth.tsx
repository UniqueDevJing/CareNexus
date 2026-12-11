import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, ShieldAlert, Sparkles, Waypoints } from 'lucide-react'
import { api } from '../lib/api'
import type { User } from '../lib/types'
import { canonicalRole, workspaceFor } from '../app/workspaces'
import { Button, Field, Pill, Spinner, TextInput } from './primitives'
import { useTheme } from './theme'

/* ============================================================================
   登录 / 注册
   左侧是一个会出现在产品里的真实片段（Agent 结论 + 证据），不是装饰插画。
   ========================================================================== */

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

export function AuthScreen({ mode, onSignedIn }: { mode: 'login' | 'register'; onSignedIn: (user: User) => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { theme, toggle } = useTheme(undefined)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [login, setLogin] = useState({ username: '', password: '' })
  const [register, setRegister] = useState({ username: '', password: '', name: '', gender: '', age: '', phone: '', id_card: '' })

  const finish = (user: User) => {
    queryClient.clear()
    onSignedIn(user)
    navigate(workspaceFor(user.role).nav[0].path, { replace: true })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (mode === 'login') {
        finish(toUser(await api.post<AuthPayload>('/auth/login', { username: login.username.trim(), password: login.password })))
      } else {
        finish(
          toUser(
            await api.post<AuthPayload>('/auth/register', {
              username: register.username.trim(),
              password: register.password,
              name: register.name.trim(),
              gender: register.gender,
              age: register.age.trim() === '' ? null : Number(register.age),
              phone: register.phone.trim(),
              id_card: register.id_card.trim()
            })
          )
        )
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '请求失败，请稍后再试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="cx-auth">
      <aside className="cx-auth-aside">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s4)', marginBottom: 'var(--s10)' }}>
            <span
              style={{
                width: 26,
                height: 26,
                borderRadius: 'var(--r-sm)',
                background: 'var(--ink)',
                color: 'var(--canvas)',
                display: 'grid',
                placeItems: 'center',
                fontSize: 11,
                fontWeight: 700
              }}
              aria-hidden="true"
            >
              CN
            </span>
            <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, letterSpacing: '0.01em' }}>CareNexus</span>
          </div>

          <p className="cx-auth-quote">
            每一条 Agent 结论，
            <br />
            <span>都能点开看到它从哪里来。</span>
          </p>
        </div>

        <div style={{ maxWidth: 380 }}>
          <EvidencePreview />
        </div>

        <div style={{ display: 'flex', gap: 'var(--s5)', flexWrap: 'wrap' }}>
          <span className="cx-hint"><Check style={{ width: 12, height: 12, color: 'var(--verified)' }} aria-hidden="true" /> 红旗优先</span>
          <span className="cx-hint"><Check style={{ width: 12, height: 12, color: 'var(--verified)' }} aria-hidden="true" /> 来源可追溯</span>
          <span className="cx-hint"><Check style={{ width: 12, height: 12, color: 'var(--verified)' }} aria-hidden="true" /> 人工可推翻</span>
          <button type="button" className="cx-hint" style={{ marginLeft: 'auto' }} onClick={toggle}>
            {theme === 'dark' ? '切换到亮色' : '切换到暗色'}
          </button>
        </div>
      </aside>

      <main className="cx-auth-main">
        <div className="cx-auth-form">
          <h1 className="cx-auth-title">{mode === 'login' ? '登录工作台' : '注册患者账号'}</h1>
          <p className="cx-auth-desc">
            {mode === 'login'
              ? '按你的角色进入对应的工作区。医生、护士、服务台与运营共用同一套病案与证据。'
              : '注册后可以描述症状、查看分流建议，并回看每一步进展。'}
          </p>

          <form onSubmit={submit} className="cx-auth-fields">
            <Field label="账号" required>
              <TextInput
                value={mode === 'login' ? login.username : register.username}
                onChange={event =>
                  mode === 'login'
                    ? setLogin(prev => ({ ...prev, username: event.target.value }))
                    : setRegister(prev => ({ ...prev, username: event.target.value }))
                }
                autoComplete="username"
                placeholder="请输入账号"
                required
              />
            </Field>

            <Field label="密码" required>
              <TextInput
                type="password"
                value={mode === 'login' ? login.password : register.password}
                onChange={event =>
                  mode === 'login'
                    ? setLogin(prev => ({ ...prev, password: event.target.value }))
                    : setRegister(prev => ({ ...prev, password: event.target.value }))
                }
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="请输入密码"
                required
              />
            </Field>

            {mode === 'register' ? (
              <>
                <Field label="姓名" required>
                  <TextInput
                    value={register.name}
                    onChange={event => setRegister(prev => ({ ...prev, name: event.target.value }))}
                    placeholder="真实姓名"
                    required
                  />
                </Field>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s4)' }}>
                  <Field label="性别">
                    <select
                      className="cx-select"
                      value={register.gender}
                      onChange={event => setRegister(prev => ({ ...prev, gender: event.target.value }))}
                    >
                      <option value="">未选择</option>
                      <option value="男">男</option>
                      <option value="女">女</option>
                    </select>
                  </Field>
                  <Field label="年龄">
                    <TextInput
                      value={register.age}
                      onChange={event => setRegister(prev => ({ ...prev, age: event.target.value }))}
                      inputMode="numeric"
                      placeholder="岁"
                    />
                  </Field>
                </div>
                <Field label="手机号">
                  <TextInput
                    value={register.phone}
                    onChange={event => setRegister(prev => ({ ...prev, phone: event.target.value }))}
                    inputMode="tel"
                    placeholder="用于接收就诊提醒"
                  />
                </Field>
                <Field label="身份证号" hint="用于建档与实名核验">
                  <TextInput
                    value={register.id_card}
                    onChange={event => setRegister(prev => ({ ...prev, id_card: event.target.value }))}
                    placeholder="选填"
                  />
                </Field>
              </>
            ) : null}

            {error ? (
              <div className="cx-ribbon" data-kind="TIMEOUT" role="alert">
                <span className="cx-ribbon-icon" aria-hidden="true"><ShieldAlert /></span>
                <div>
                  <div className="cx-ribbon-title">没能完成</div>
                  <div>{error}</div>
                </div>
              </div>
            ) : null}

            <Button type="submit" variant="primary" block disabled={loading} icon={loading ? <Spinner /> : undefined}>
              {loading ? '正在处理…' : mode === 'login' ? '登录工作台' : '注册并进入'}
              {!loading ? <ArrowRight style={{ width: 14, height: 14 }} aria-hidden="true" /> : null}
            </Button>
          </form>

          <p className="cx-auth-foot">
            {mode === 'login' ? (
              <>
                还没有患者账号？<Link to="/register">注册患者账号</Link>
              </>
            ) : (
              <>
                已有账号？<Link to="/login">返回登录</Link>
              </>
            )}
          </p>

          {mode === 'login' ? (
            <div className="cx-auth-demo">
              演示账号（密码 123456）
              <br />
              patient · doctor · nurse · frontdesk · clinical · ops
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}

/** 产品内真实片段的静态复刻：一条会出现在病案里的 Agent 结论。 */
function EvidencePreview() {
  return (
    <div
      style={{
        border: '1px solid var(--signal-line)',
        borderRadius: 'var(--r-md)',
        background: 'var(--surface)',
        overflow: 'hidden'
      }}
    >
      <div style={{ padding: 'var(--s5)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s3)', marginBottom: 'var(--s3)' }}>
          <span
            style={{
              width: 18,
              height: 18,
              borderRadius: 'var(--r-xs)',
              background: 'var(--signal-wash)',
              color: 'var(--signal)',
              display: 'grid',
              placeItems: 'center',
              boxShadow: 'inset 0 0 0 1px var(--signal-line)'
            }}
            aria-hidden="true"
          >
            <Waypoints style={{ width: 10, height: 10 }} />
          </span>
          <strong style={{ fontSize: 'var(--fs-sm)' }}>建议就诊 心血管内科</strong>
          <span
            className="cx-pill"
            data-tone="signal"
            data-nodot="true"
            style={{ height: 17, padding: '0 6px', fontSize: 'var(--fs-micro)' }}
          >
            <Sparkles style={{ width: 9, height: 9 }} aria-hidden="true" />
            Agent
          </span>
        </div>
        <p style={{ fontSize: 'var(--fs-xs)', color: 'var(--ink-secondary)', lineHeight: 'var(--lh-body)' }}>
          胸骨后压榨性疼痛伴左肩放射，红旗核验命中「放射性疼痛」，建议按急诊优先处置。
        </p>
      </div>
      <div
        style={{
          padding: 'var(--s3) var(--s5)',
          borderTop: '1px dashed var(--line)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--s4)'
        }}
      >
        <span className="cx-conf" data-tier="high" aria-hidden="true">
          <span className="cx-conf-seg" />
          <span className="cx-conf-seg" />
          <span className="cx-conf-seg" />
        </span>
        <span style={{ fontSize: 'var(--fs-micro)', color: 'var(--ink-tertiary)' }}>证据齐备 · 4 维已核验</span>
        <Pill tone="info" variant="outline" noDot>院内知识库</Pill>
      </div>
    </div>
  )
}
