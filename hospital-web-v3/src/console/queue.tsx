import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  ClipboardList,
  Flag,
  LogIn,
  Search,
  UserCheck,
  X
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { Row, User } from '../lib/types'
import { useAgentEvidence } from '../domain/evidence'
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Key,
  Loading,
  Pill,
  Select,
  Spinner,
  TextArea,
  TextInput
} from './primitives'
import { ConclusionClaim, FailureNotice, RunClaims } from './evidence'
import { Dock, Sheet, Workspace } from './shell'
import { calendarDate, clockTime, isOn, num, relTime, text, toDate } from './format'
import { useNow } from './theme'

/* ============================================================================
   门诊服务台 / 风险分流台 · 受理台
   这是一个「处理清单」的界面，不是「读一份病案」。所以用密集表格 + 抽屉，
   而不是医生端那种文档流。同一个设计系统，不同的信息形态。
   ========================================================================== */

export type QueueMode = 'frontdesk' | 'triage'

const CLOSED = ['DONE', 'CANCEL', 'CANCELLED', 'EXPIRED']

const periodOf = (v: unknown) => (text(v) === 'AM' ? '上午' : text(v) === 'PM' ? '下午' : text(v))

/**
 * 复核时限显示的是「还有多久」，不是「几点几分」——护士要判断的是先看哪一条。
 * 超过一小时的才退回绝对时间，免得一个三位数的分钟数把列挤爆。
 */
function dueLabel(due: Date, now: number): { text: string; tone?: 'critical' | 'caution' } {
  const minutes = Math.round((due.getTime() - now) / 60_000)
  if (minutes < 0) return { text: `超时 ${Math.abs(minutes)} 分`, tone: 'critical' }
  if (minutes > 60) return { text: `${calendarDate(due)?.slice(5) ?? ''} ${clockTime(due) ?? ''}`.trim() }
  // 3 分钟内到期用琥珀：还有时间，但已经是这一屏里最先该做的那一条
  return { text: `剩 ${minutes} 分`, tone: minutes <= 3 ? 'caution' : undefined }
}

const STATUS: Record<string, { label: string; tone: 'neutral' | 'caution' | 'verified' | 'critical' | 'info' }> = {
  // 挂号状态说「已挂号 / 待缴费」，别说「已支付」——缴费状态另有 payment_status 一列，
  // 两列都写「已支付」等于同一句话说两遍。
  AWAITING_PAYMENT: { label: '待缴费', tone: 'caution' },
  UNPAID: { label: '待缴费', tone: 'caution' },
  PAID: { label: '已挂号', tone: 'verified' },
  CHECKED_IN: { label: '到院已签到', tone: 'verified' },
  DONE: { label: '已完成', tone: 'neutral' },
  CANCEL: { label: '已取消', tone: 'neutral' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
  EXPIRED: { label: '已过期', tone: 'neutral' },
  PENDING: { label: '待复核', tone: 'caution' },
  NEED_MORE_INFO: { label: '等待补充', tone: 'info' },
  CONFIRMED: { label: '已确认', tone: 'verified' },
  REGISTERED: { label: '已预约', tone: 'verified' },
  REJECTED: { label: '已转人工', tone: 'critical' },
  SUPERSEDED: { label: '已作废', tone: 'neutral' }
}

export function QueueConsole({ user, mode }: { user: User; mode: QueueMode }) {
  const queryClient = useQueryClient()
  const now = useNow()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const queue = useQuery({
    queryKey: [mode, 'queue', 'console'],
    queryFn: () => (mode === 'frontdesk' ? api.get<Row[]>('/frontdesk/requests') : api.get<Row[]>('/triage/inbox')),
    refetchInterval: 20_000
  })

  const rows = queue.data ?? []
  const keyOf = (row: Row) =>
    text(row.suggestion_id) ?? text(row.registration_id) ?? `${text(row.patient_id)}-${text(row.create_time)}`

  const selected = useMemo(() => rows.find(row => keyOf(row) === selectedKey) ?? null, [rows, selectedKey])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(row => {
      const hay = [
        row.patient_name,
        row.department_name,
        row.department,
        row.doctor_name,
        row.queue_code,
        row.chief_complaint,
        row.last_user_message,
        row.reason
      ]
        .map(value => text(value) ?? '')
        .join(' ')
        .toLowerCase()
      const statusOk = statusFilter === 'ALL' || text(row.status) === statusFilter
      return statusOk && (!q || hay.includes(q))
    })
  }, [rows, search, statusFilter])

  const riskFirst = mode === 'triage'
  const sorted = useMemo(() => {
    if (!riskFirst) return filtered
    // 红旗判定必须走 isOn：text(0) 得到字符串 "0"，在 JS 里是真值
    const weight = (row: Row) => (isOn(row.red_flag) ? 0 : text(row.status) === 'PENDING' ? 1 : 2)
    return [...filtered].sort((a, b) => weight(a) - weight(b))
  }, [filtered, riskFirst])

  const statuses = useMemo(() => {
    const set = new Set<string>()
    rows.forEach(row => {
      const s = text(row.status)
      if (s) set.add(s)
    })
    return ['ALL', ...Array.from(set)]
  }, [rows])

  const highRisk = rows.filter(row => isOn(row.red_flag)).length

  return (
    <Workspace
      spineHidden
      main={
        <div className="cx-main-inner" style={{ maxWidth: 1440, paddingTop: 'var(--s5)' }}>
          {/* 工作清单的常规结构：一行标题 + 一行工具条 + 表格。不写导语，导语占的是表格的行。 */}
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--s5)',
              marginBottom: 'var(--s4)',
              flexWrap: 'wrap'
            }}
          >
            <h1 className="t-title">
              {mode === 'frontdesk' ? '预约与号源受理' : '风险复核队列'}
            </h1>
            <span className="t-meta">
              共 {rows.length} 条 · 显示 {sorted.length}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--s4)', alignItems: 'center' }}>
              {riskFirst && highRisk > 0 ? (
                <Pill tone="critical">
                  <Flag style={{ width: 9, height: 9 }} aria-hidden="true" />
                  红旗 {highRisk}
                </Pill>
              ) : null}
            </div>
          </header>

          <div className="cx-toolbar">
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <Search
                style={{ width: 13, height: 13, position: 'absolute', left: 8, color: 'var(--ink-tertiary)' }}
                aria-hidden="true"
              />
              <TextInput
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="搜索患者、科室、主诉…"
                aria-label="搜索队列"
                style={{ width: 240, paddingLeft: 26, height: 'var(--h-ctl-sm)', fontSize: 'var(--fs-xs)' }}
              />
            </span>
            <div style={{ display: 'flex', gap: 2 }}>
              {statuses.map(status => (
                <button
                  key={status}
                  type="button"
                  className="cx-btn"
                  data-size="sm"
                  data-variant={statusFilter === status ? undefined : 'ghost'}
                  onClick={() => setStatusFilter(status)}
                >
                  {status === 'ALL' ? '全部' : STATUS[status]?.label ?? status}
                </button>
              ))}
            </div>
            <span className="cx-toolbar-note">
              {mode === 'frontdesk'
                ? '服务台不代临床做判断，只推进到院与改约状态'
                : '确认后患者端才会看到可用号源'}
            </span>
          </div>

          <div className="cx-panel" style={{ overflow: 'hidden' }}>
            {queue.isLoading ? (
              <Loading label="正在加载队列" rows={6} />
            ) : queue.isError ? (
              <ErrorState message={(queue.error as Error)?.message ?? '未知错误'} onRetry={() => void queue.refetch()} />
            ) : sorted.length === 0 ? (
              <Empty
                icon={<ClipboardList />}
                title={rows.length === 0 ? '队列是空的' : '没有符合条件的记录'}
                desc={rows.length === 0 ? '新申请提交后会自动出现在这里。' : '换个关键词或状态筛选再试。'}
                action={rows.length > 0 ? <Button size="sm" onClick={() => { setSearch(''); setStatusFilter('ALL') }}>清除筛选</Button> : undefined}
              />
            ) : (
              <>
                <div
                  className="cx-row-head"
                  style={{ gridTemplateColumns: COLUMNS[mode] }}
                >
                  {HEADERS[mode].map(header => (
                    <span key={header}>{header}</span>
                  ))}
                </div>
                {sorted.map(row => (
                  <QueueRow
                    key={keyOf(row)}
                    row={row}
                    mode={mode}
                    now={now}
                    onOpen={() => setSelectedKey(keyOf(row))}
                  />
                ))}
              </>
            )}
          </div>
        </div>
      }
      dock={
        <Dock hints={[
          { key: '/', label: '搜索' },
          { key: 'esc', label: '关闭详情' }
        ]} />
      }
    >
      {selected ? (
        <Sheet
          open
          onOpenChange={open => { if (!open) setSelectedKey(null) }}
          title={mode === 'frontdesk' ? '预约详情' : '复核详情'}
          footer={
            <span className="cx-help" style={{ marginRight: 'auto' }}>
              所有状态以服务端返回为准
            </span>
          }
        >
          <QueueDetail
            row={selected}
            mode={mode}
            now={now}
            onDone={() => {
              setSelectedKey(null)
              void queryClient.invalidateQueries({ queryKey: [mode, 'queue', 'console'] })
            }}
          />
        </Sheet>
      ) : null}
    </Workspace>
  )
}

const COLUMNS: Record<QueueMode, string> = {
  frontdesk: 'minmax(132px, 1.4fr) minmax(112px, 1.1fr) minmax(96px, .9fr) minmax(84px, .7fr) minmax(88px, .7fr) 64px',
  triage: 'minmax(120px, 1fr) minmax(200px, 2.2fr) 68px minmax(76px, .6fr) minmax(88px, .7fr) 64px'
}

// 分流复核队列的接口里没有 urgency_level，但有 due_time（复核时限）。
// 曾用「紧迫度」占一列，那一列永远显示 —，是拿用户的注意力换一个空位，已换成真实存在的字段。
const HEADERS: Record<QueueMode, string[]> = {
  // 「号源」列的 queue_code 接口不返回（/frontdesk/requests 实测字段表里没有），
  // 整列永远是「—」。换成真实存在的 payment_status：服务台本来就要处理缴费。
  frontdesk: ['患者', '科室 · 医生', '就诊时间', '状态', '缴费', ''],
  triage: ['患者', '主诉 / 最近发言', '红旗', '复核时限', '状态', '']
}

function QueueRow({ row, mode, now, onOpen }: { row: Row; mode: QueueMode; now: number; onOpen: () => void }) {
  const status = text(row.status) ?? ''
  const meta = STATUS[status]
  const redFlag = isOn(row.red_flag)
  const closed = CLOSED.includes(status)
  const due = toDate(row.due_time)
  const dueInfo = due ? dueLabel(due, now) : { text: '—' as string, tone: undefined }
  const dueTone = dueInfo.tone

  return (
    <button
      type="button"
      className="cx-row"
      style={{ gridTemplateColumns: COLUMNS[mode], opacity: closed ? 0.55 : 1 }}
      onClick={onOpen}
    >
      <span className="cx-row-primary t-truncate">
        {text(row.patient_name) ?? '未命名患者'}
        <span className="t-meta ghost" style={{ marginLeft: 6 }}>
          {text(row.gender) ?? ''} {num(row.age) !== undefined ? `${num(row.age)}岁` : ''}
        </span>
      </span>

      {mode === 'frontdesk' ? (
        <>
          <span className="cx-row-meta t-truncate">
            {text(row.department_name) ?? text(row.department) ?? '未指定'}
            {text(row.doctor_name) ? <span className="ghost"> · {text(row.doctor_name)}</span> : null}
          </span>
          <span className="cx-row-meta t-num t-truncate">
            {[calendarDate(row.work_date), periodOf(row.period)].filter(Boolean).join(' ') || '未排期'}
          </span>
          <span>
            <Pill tone={meta?.tone ?? 'neutral'} noDot>{meta?.label ?? status ?? '未知'}</Pill>
          </span>
          <span>
            {text(row.payment_status) === 'PAID'
              ? <span className="cx-cell-flag" data-tone="verified">已缴费</span>
              : text(row.payment_status) === 'REFUNDED'
                ? <span className="cx-cell-flag">已退费</span>
                : <span className="cx-cell-flag" data-tone="caution">未缴费</span>}
          </span>
        </>
      ) : (
        <>
          <span className="cx-row-meta t-truncate" style={{ color: 'var(--ink-secondary)' }}>
            {text(row.chief_complaint) ?? text(row.last_user_message) ?? text(row.reason) ?? '未记录主诉'}
          </span>
          <span>
            {redFlag ? (
              <Pill tone="critical" noDot>
                <Flag style={{ width: 8, height: 8 }} aria-hidden="true" />
                命中
              </Pill>
            ) : (
              <span className="ghost t-meta">—</span>
            )}
          </span>
          <span
            className="cx-row-meta t-num t-truncate"
            style={{ color: dueTone === 'critical' ? 'var(--critical)' : dueTone === 'caution' ? 'var(--caution)' : undefined }}
          >
            {due ? dueInfo.text : '—'}
          </span>
          <span>
            <Pill tone={meta?.tone ?? 'neutral'} noDot>{meta?.label ?? status ?? '未知'}</Pill>
          </span>
        </>
      )}

      <span className="cx-row-meta t-truncate" style={{ textAlign: 'right', fontSize: 'var(--fs-micro)' }}>
        {relTime(row.create_time ?? row.update_time, now) ?? ''}
      </span>
    </button>
  )
}

/* --------------------------------------------------------------- 详情 */

function QueueDetail({
  row,
  mode,
  now,
  onDone
}: {
  row: Row
  mode: QueueMode
  now: number
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const runId = mode === 'triage' ? text(row.agent_run_id) : undefined
  // 服务台没有临床证据权限：不请求、不渲染证据区，避免用 403 当"没有证据"。
  const evidence = useAgentEvidence(runId, 'triage_nurse')

  const [note, setNote] = useState('')
  const [question, setQuestion] = useState('')

  const departments = useQuery({
    queryKey: ['triage', 'departments'],
    enabled: mode === 'triage',
    queryFn: () => api.get<Row[]>('/triage/departments')
  })
  const [deptId, setDeptId] = useState('')

  const refresh = () => void queryClient.invalidateQueries({ queryKey: [mode, 'queue', 'console'] })

  const checkIn = useMutation({
    mutationFn: () => api.post('/frontdesk/registration/check-in', undefined, { registrationId: num(row.registration_id) }),
    onSuccess: () => { toast.success('已为患者办理到院签到'); onDone() },
    onError: error => toast.error((error as Error)?.message || '签到失败')
  })

  const cancel = useMutation({
    mutationFn: () => api.post('/frontdesk/registration/cancel', undefined, { registrationId: num(row.registration_id) }),
    onSuccess: () => { toast.success('已取消预约并释放号源'); onDone() },
    onError: error => toast.error((error as Error)?.message || '取消失败')
  })

  const resolve = useMutation({
    mutationFn: (action: 'CONFIRM' | 'REJECT' | 'REQUEST_INFO') => {
      const payload: Record<string, unknown> = {
        suggestionId: num(row.suggestion_id),
        action,
        note: action === 'REQUEST_INFO' ? question.trim() : note.trim()
      }
      if (action === 'CONFIRM' && deptId) payload.departmentId = Number(deptId)
      return api.post<Row>('/triage/resolve', payload)
    },
    onSuccess: result => {
      const status = text(result.status)
      toast.success(
        status === 'NEED_MORE_INFO'
          ? '已向患者发送补充问题'
          : status === 'CONFIRMED'
            ? '已确认分流，患者端可见号源'
            : '已转人工医生处理'
      )
      refresh()
      onDone()
    },
    onError: error => toast.error((error as Error)?.message || '提交失败')
  })

  const registrationStatus = text(row.status) ?? ''
  const alreadyCheckedIn = ['CHECKED_IN', 'WAITING_DOCTOR'].includes(text(row.episode_status) ?? '')
  const busy = checkIn.isPending || cancel.isPending || resolve.isPending
  const redFlagged = isOn(row.red_flag)

  const due = toDate(row.due_time)
  const dueInfo = due ? dueLabel(due, now) : { text: '—' as string, tone: undefined }
  const dueTone = dueInfo.tone

  /**
   * 只列接口真的给了值的字段。
   * 以前这里对两种模式共用一套行，结果分流台看到「就诊时段 未排期」「到院 未签到」——
   * 那条记录根本还没走到挂号，把它说成「未排期 / 未签到」等于凭空造出两个流程状态。
   */
  const detailRows: Array<{ label: string; value: string }> =
    mode === 'frontdesk'
      ? [
          { label: '主诉', value: text(row.chief_complaint) ?? text(row.last_user_message) ?? '' },
          { label: '就诊时段', value: [calendarDate(row.work_date), periodOf(row.period)].filter(Boolean).join(' · ') },
          { label: '号源', value: text(row.queue_code) ?? '' },
          { label: '到院', value: text(row.episode_status) ? (alreadyCheckedIn ? '已签到' : '未签到') : '' }
        ]
      : [
          { label: '主诉', value: text(row.chief_complaint) ?? text(row.last_user_message) ?? '' },
          { label: '分诊理由', value: text(row.reason) ?? '' },
          { label: '红旗建议', value: text(row.red_flag_advice) ?? '' },
          {
            label: '复核时限',
            value: due ? `${calendarDate(row.due_time) ?? ''} ${clockTime(row.due_time) ?? ''} · ${dueInfo.text}`.trim() : ''
          },
          { label: '既往史', value: text(row.past_history) ?? '' },
          { label: '过敏史', value: text(row.allergic_history) ?? '' }
        ]
  const visibleRows = detailRows.filter(item => item.value !== '')

  return (
    <div>
      <div style={{ marginBottom: 'var(--s6)' }}>
        <div className="t-display" style={{ fontSize: 'var(--fs-xl)', marginBottom: 'var(--s3)' }}>
          {text(row.patient_name) ?? '未命名患者'}
        </div>
        <div style={{ display: 'flex', gap: 'var(--s3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <Pill tone={STATUS[registrationStatus]?.tone ?? 'neutral'} noDot>
            {STATUS[registrationStatus]?.label ?? registrationStatus ?? '状态未知'}
          </Pill>
          {text(row.department_name) ?? text(row.department) ? (
            <Pill variant="outline" noDot>{text(row.department_name) ?? text(row.department)}</Pill>
          ) : null}
          {redFlagged ? <Pill tone="critical" noDot>红旗命中</Pill> : null}
          <span className="t-meta">提交于 {relTime(row.create_time, now) ?? '时间未知'}</span>
        </div>
      </div>

      <dl style={{ display: 'grid', gridTemplateColumns: '88px 1fr', gap: 'var(--s3) var(--s5)', fontSize: 'var(--fs-sm)', marginBottom: 'var(--s7)' }}>
        {visibleRows.map(item => (
          <Row key={item.label} label={item.label} value={item.value} />
        ))}
      </dl>

      {mode === 'triage' ? (
        <>
          <div className="cx-section-head" style={{ marginBottom: 'var(--s4)' }}>
            <h3 className="cx-section-title">Agent 核验</h3>
            <span className="cx-section-line" aria-hidden="true" />
          </div>

          {!runId ? (
            <div className="cx-ribbon" data-kind="NO_EVIDENCE">
              <span className="cx-ribbon-icon" aria-hidden="true"><AlertTriangle /></span>
              <div>
                <div className="cx-ribbon-title">这条记录没有关联的 Agent 运行</div>
                <div>没有机器核验可供参考，请按院内流程人工判断。</div>
              </div>
            </div>
          ) : evidence.isLoading ? (
            <Loading label="正在取证据" rows={2} />
          ) : evidence.data ? (
            <>
              <FailureNotice view={evidence.data} />
              <div style={{ marginTop: evidence.data.failure.kind === 'OK' ? 0 : 'var(--s4)' }}>
                <ConclusionClaim view={evidence.data} />
              </div>
              <div style={{ marginTop: 'var(--s4)' }}>
                <RunClaims view={evidence.data} scope="CLINICAL" />
              </div>
            </>
          ) : evidence.isError ? (
            <Empty icon={<AlertTriangle />} title="证据不可用" desc={(evidence.error as Error)?.message ?? '接口没有返回本次运行的证据。'} />
          ) : null}
        </>
      ) : null}

      {mode === 'triage' ? (
        <div style={{ marginTop: 'var(--s7)', display: 'flex', flexDirection: 'column', gap: 'var(--s5)' }}>
          <Field label="改派科室" hint="留空则按 Agent 建议执行">
            <Select value={deptId} onChange={event => setDeptId(event.target.value)}>
              <option value="">按建议执行</option>
              {(departments.data ?? []).map(dept => (
                <option key={String(dept.id)} value={String(dept.id)}>
                  {text(dept.name) ?? `科室 ${text(dept.id)}`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="请求补充" hint="至少 6 个字，患者会看到这句话">
            <TextArea rows={2} value={question} onChange={event => setQuestion(event.target.value)} placeholder="例如：是否伴有出汗或恶心？" />
          </Field>
          <Field label="复核备注" hint="转人工时至少 2 个字，写入审计">
            <TextInput value={note} onChange={event => setNote(event.target.value)} placeholder="记录判断依据" />
          </Field>
        </div>
      ) : null}

      <div style={{ marginTop: 'var(--s7)', display: 'flex', gap: 'var(--s3)', flexWrap: 'wrap' }}>
        {mode === 'frontdesk' ? (
          <>
            {registrationStatus === 'PAID' && !alreadyCheckedIn ? (
              <Button variant="primary" icon={checkIn.isPending ? <Spinner /> : <LogIn />} disabled={busy} onClick={() => checkIn.mutate()}>
                到院签到
              </Button>
            ) : (
              <Button variant="ghost" disabled icon={<UserCheck />}>
                {alreadyCheckedIn ? '已签到' : '当前状态不可签到'}
              </Button>
            )}
            <Button
              variant="critical"
              icon={<X />}
              disabled={busy || CLOSED.includes(registrationStatus)}
              onClick={() => cancel.mutate()}
            >
              取消预约
            </Button>
          </>
        ) : (
          <>
            <Button
              icon={<ArrowRightLeft />}
              disabled={busy || question.trim().length < 6}
              onClick={() => resolve.mutate('REQUEST_INFO')}
            >
              请求补充
            </Button>
            <Button
              variant="primary"
              icon={resolve.isPending ? <Spinner /> : <Check />}
              disabled={busy}
              onClick={() => resolve.mutate('CONFIRM')}
            >
              {redFlagged ? '确认急诊分流' : '确认分流'}
            </Button>
            <Button
              variant="critical"
              disabled={busy || note.trim().length < 2}
              onClick={() => resolve.mutate('REJECT')}
            >
              转人工医生
            </Button>
          </>
        )}
      </div>

      <p className="cx-help" style={{ marginTop: 'var(--s5)' }}>
        <Key>esc</Key> 关闭详情 · 所有动作都会写入操作审计
      </p>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="t-micro" style={{ paddingTop: 2 }}>{label}</dt>
      <dd style={{ margin: 0, color: 'var(--ink-secondary)' }}>{value}</dd>
    </>
  )
}
