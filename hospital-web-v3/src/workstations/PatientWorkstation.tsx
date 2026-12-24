import { useCallback, useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  ArrowDown,
  CalendarCheck,
  Check,
  CreditCard,
  FileText,
  Pill,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { isBalance, isBill, isMedicalRecord, isPatientProfile, isRegistration, isSlot, parseList, parseOne, parsePage } from '../lib/dto'
import { asArray, asNumber, asObject, asRawText, asText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import { relationLabel } from '../console/labels'
import { clockTime, text } from '../console/format'
import { useAgentEvidence } from '../domain/evidence/useAgentEvidence'
import {
  AiBadge,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Panel,
  PanelHeader,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '../components/ui/primitives'
import { EvidencePanel, LiveTracePill } from './EvidencePanel'
import { VirtualList } from '../components/ui/VirtualList'
import { cn } from '../lib/cn'

const SYMPTOM_PRESETS = [
  { label: '咳嗽 / 喘息', text: '咳嗽伴轻微喘息三天，夜间加重。' },
  { label: '胸闷 / 心悸', text: '活动后胸闷心悸两天，偶有头晕，休息后稍缓解。' },
  { label: '腹痛 / 反酸', text: '上腹隐痛伴反酸两天，进食后加重。' },
  { label: '儿童发热', text: '孩子6岁，发热38.8℃一天伴咽痛咳嗽。' }
]

const PHASES = [
  { key: 'INTAKE', label: '1. 症状采集' },
  { key: 'TRIAGED', label: '2. 风险分流' },
  { key: 'BOOKED', label: '3. 选号预约' },
  { key: 'CHECKED_IN', label: '4. 到院就诊' },
  { key: 'COMPLETED', label: '5. 结诊随访' }
]

/**
 * 结构化事实的键是英文（primary_symptom / duration …），
 * 直接甩给患者看等于把内部字段名暴露出去，这里翻成中文。
 */
const FACT_LABELS: Record<string, string> = {
  primary_symptom: '主要症状',
  duration: '持续时间',
  severity: '严重程度',
  aggravating_factor: '加重因素',
  relieving_factor: '缓解因素',
  negative_symptom: '已否认的症状',
  red_flag_context: '危急征象',
  associated_symptom: '伴随症状',
  location: '部位',
  onset: '起病方式',
  onset_time: '起病时间',
  medication_history: '用药史',
  allergy_history: '过敏史'
}

function phaseIndex(status: string): number {
  const s = status.toUpperCase()
  if (s === 'COMPLETED' || s === 'FOLLOW_UP') return 4
  if (s === 'CHECKED_IN' || s === 'WAITING_DOCTOR' || s === 'IN_CONSULTATION' || s === 'ORDERS_PENDING' || s === 'WAITING_RESULTS') return 3
  if (s === 'BOOKED') return 2
  if (s === 'TRIAGED' || s === 'SLOT_PROPOSED' || s === 'WAITING_CONFIRMATION' || s === 'EMERGENCY_GUIDANCE') return 1
  return 0
}

export function PatientWorkstation() {
  const qc = useQueryClient()
  const { tab, setTab } = useRouteTab('/care', 'triage')
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null)
  const [chatInput, setChatInput] = useState('')
  const [streamingText, setStreamingText] = useState('')
  const [streaming, setStreaming] = useState(false)
  const streamAbortRef = useRef<AbortController | null>(null)
  const chatScrollRef = useRef<HTMLDivElement | null>(null)
  const isNearBottomRef = useRef(true)
  const [showJumpBottom, setShowJumpBottom] = useState(false)
  const [liveSteps, setLiveSteps] = useState<Array<{ phase: string; label: string }>>([])
  const [newProfileOpen, setNewProfileOpen] = useState(false)
  // 高风险动作二次确认：退号目标与模拟充值，确认后才 mutate
  const [pendingCancel, setPendingCancel] = useState<Row | null>(null)
  const [rechargeOpen, setRechargeOpen] = useState(false)
  const [profileForm, setProfileForm] = useState({ name: '', gender: '男', age: '30', relation: 'FAMILY', phone: '', allergicHistory: '' })

  const profiles = useQuery({
    queryKey: ['patient-profiles'],
    queryFn: async () => parseList(await api.get<unknown>('/patient/profiles'), isPatientProfile, '就诊人档案')
  })

  useEffect(() => {
    const rows = asArray(profiles.data)
    if (rows.length && selectedProfileId === null) {
      const def = rows.find(r => r.is_default === 1 || r.isDefault === true) ?? rows[0]
      setSelectedProfileId(asNumber(def.id))
    }
  }, [profiles.data, selectedProfileId])

  const session = useQuery({
    queryKey: ['patient-session', selectedProfileId],
    queryFn: () => api.get<Row>('/patient/session/current', selectedProfileId ? { patientId: selectedProfileId } : undefined)
  })

  // 后端 resumableSession / latestSession 返回的字段名是 session_id
  const sessionId = asNumber(session.data?.session_id ?? session.data?.sessionId ?? session.data?.id)

  const history = useQuery({
    queryKey: ['patient-history', sessionId],
    enabled: sessionId > 0,
    queryFn: () => api.get<Row>('/patient/session/history', { sessionId })
  })

  const episode = useQuery({
    queryKey: ['patient-episode', selectedProfileId],
    queryFn: () => api.get<Row>('/patient/episode/current', selectedProfileId ? { patientId: selectedProfileId } : undefined)
  })

  const episodeId = asNumber(episode.data?.id ?? episode.data?.episodeId ?? history.data?.episodeId)

  const facts = useQuery({
    queryKey: ['patient-facts', selectedProfileId, episodeId],
    enabled: episodeId > 0,
    queryFn: () =>
      api.get<Row[]>('/patient/episode/facts', {
        episodeId,
        ...(selectedProfileId ? { patientId: selectedProfileId } : {})
      })
  })

  const registrations = useInfiniteQuery({
    queryKey: ['patient-registrations', selectedProfileId],
    enabled: tab === 'visits',
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      parsePage(
        await api.get<unknown>('/patient/registrations', {
          page: pageParam,
          size: 50,
          ...(selectedProfileId ? { patientId: selectedProfileId } : {})
        }),
        isRegistration,
        '挂号单'
      ),
    getNextPageParam: last => (last.page * last.size < last.total ? last.page + 1 : undefined)
  })

  const bills = useInfiniteQuery({
    queryKey: ['patient-bills'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => parsePage(await api.get<unknown>('/patient/payment/bills', { page: pageParam, size: 50 }), isBill, '账单'),
    getNextPageParam: last => (last.page * last.size < last.total ? last.page + 1 : undefined)
  })

  const balance = useQuery({
    queryKey: ['patient-balance'],
    enabled: tab === 'visits',
    queryFn: async () => parseOne(await api.get<unknown>('/patient/payment/balance'), isBalance, '账户余额')
  })

  const records = useInfiniteQuery({
    queryKey: ['patient-records', selectedProfileId],
    enabled: tab === 'records',
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      parsePage(
        await api.get<unknown>('/patient/records', {
          page: pageParam,
          size: 50,
          ...(selectedProfileId ? { patientId: selectedProfileId } : {})
        }),
        isMedicalRecord,
        '病历'
      ),
    getNextPageParam: last => (last.page * last.size < last.total ? last.page + 1 : undefined)
  })

  const exams = useQuery({
    queryKey: ['patient-exams', selectedProfileId],
    enabled: tab === 'records',
    queryFn: async () =>
      parsePage<Row>(
        await api.get<unknown>('/patient/exam-orders', { page: 1, size: 50, ...(selectedProfileId ? { patientId: selectedProfileId } : {}) }),
        (v): v is Row => typeof v === 'object' && v !== null,
        '检查单'
      ).rows
  })

  const prescriptions = useQuery({
    queryKey: ['patient-rx', selectedProfileId],
    enabled: tab === 'records',
    queryFn: async () =>
      parsePage<Row>(
        await api.get<unknown>('/patient/prescriptions', { page: 1, size: 50, ...(selectedProfileId ? { patientId: selectedProfileId } : {}) }),
        (v): v is Row => typeof v === 'object' && v !== null,
        '处方'
      ).rows
  })

  const suggestion = asObject(history.data?.suggestion)
  // 后端把分诊建议主键命名为 suggestion_id
  const suggestionId = asNumber(suggestion?.suggestion_id ?? suggestion?.id)
  const deptId = asNumber(suggestion?.department_id ?? suggestion?.departmentId)
  const doctorId = asNumber(suggestion?.doctor_id ?? suggestion?.doctorId)
  const runId = asNumber(suggestion?.run_id ?? suggestion?.runId)
  // 后端只在建议状态为 CONFIRMED 时受理号源与挂号查询；
  // 已挂号（REGISTERED）或待人工复核（PENDING）时再发请求只会拿到 400。
  const suggestionStatus = asText(suggestion?.status).toUpperCase()
  const slotsQueryable = suggestionId > 0 && suggestionStatus === 'CONFIRMED'

  const slots = useQuery({
    queryKey: ['patient-slots', suggestionId],
    enabled: slotsQueryable,
    // 后端按分诊建议检索号源（内部再按科室兜底），只传 departmentId 会 400
    queryFn: async () => parseList(await api.get<unknown>('/patient/available-slots', { suggestionId }), isSlot, '可预约号源')
  })

  const evidence = useAgentEvidence(runId > 0 ? String(runId) : null, 'patient')

  const startNewSession = useMutation({
    mutationFn: () =>
      api.post<Row>('/patient/session', undefined, {
        ...(selectedProfileId ? { patientId: selectedProfileId } : {}),
        forceNew: true
      }),
    onSuccess: () => {
      setStreamingText('')
      setLiveSteps([])
      qc.invalidateQueries({ queryKey: ['patient-session'] })
      qc.invalidateQueries({ queryKey: ['patient-history'] })
      qc.invalidateQueries({ queryKey: ['patient-episode'] })
      qc.invalidateQueries({ queryKey: ['patient-facts'] })
      toast.success('已开启新的预问诊会话')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '开启失败')
  })

  const ensureSessionId = async (): Promise<number> => {
    if (sessionId > 0) return sessionId
    const created = await api.post<Row>('/patient/session', undefined, selectedProfileId ? { patientId: selectedProfileId } : undefined)
    qc.invalidateQueries({ queryKey: ['patient-session'] })
    return asNumber(created.id ?? created.sessionId)
  }

  const sendMessage = async (msgText: string) => {
    const trimmed = msgText.trim()
    if (!trimmed || streaming) return
    setChatInput('')
    setStreaming(true)
    setStreamingText('')
    setLiveSteps([{ phase: 'init', label: '正在连接导诊智能体…' }])
    const controller = new AbortController()
    streamAbortRef.current = controller
    try {
      const sid = await ensureSessionId()
      await api.stream(
        '/patient/chat',
        { sessionId: sid, msg: trimmed },
        token => setStreamingText(prev => prev + token),
        controller.signal,
        false,
        (event, data) => {
          if (event === 'step') {
            try {
              const parsed = JSON.parse(data) as { phase: string; label: string; factSync?: boolean }
              setLiveSteps(prev => [...prev, { phase: parsed.phase, label: parsed.label }])
              if (parsed.factSync) qc.invalidateQueries({ queryKey: ['patient-facts'] })
            } catch {
              // ignore non-json step
            }
          }
        }
      )
      await qc.invalidateQueries({ queryKey: ['patient-history', sid] })
      await qc.invalidateQueries({ queryKey: ['patient-facts'] })
      await qc.invalidateQueries({ queryKey: ['patient-episode'] })
    } catch (err) {
      // 用户点「停止生成」主动中断：已生成的部分保留在对话区，不按失败提示
      if (controller.signal.aborted) {
        toast.info('已停止生成，可修改描述后重新发送')
      } else {
        toast.error(err instanceof Error ? err.message : '对话发送失败')
      }
    } finally {
      streamAbortRef.current = null
      setStreaming(false)
      // 主动停止时保留部分文本；正常完成则由 history 刷新接管，清掉流式草稿
      if (!controller.signal.aborted) setStreamingText('')
    }
  }

  const stopStreaming = () => streamAbortRef.current?.abort()

  const runTriage = useMutation({
    mutationFn: async () => {
      const sid = await ensureSessionId()
      const msgs = asArray(history.data?.messages)
      const complaint =
        msgs
          .filter(m => m.role === 'user')
          .map(m => asText(m.content))
          .filter(Boolean)
          .join('；') || '请结合本次预问诊记忆完成分诊'
      return api.post<Row>('/patient/triage', {
        sessionId: sid,
        complaint,
        patientId: selectedProfileId
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-history'] })
      qc.invalidateQueries({ queryKey: ['patient-episode'] })
      toast.success('已完成智能风险分流')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '分流失败')
  })

  const bookSlot = useMutation({
    mutationFn: (scheduleId: number) =>
      api.post('/patient/register', undefined, {
        suggestionId,
        scheduleId,
        ...(selectedProfileId ? { patientId: selectedProfileId } : {})
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-registrations'] })
      qc.invalidateQueries({ queryKey: ['patient-bills'] })
      qc.invalidateQueries({ queryKey: ['patient-history'] })
      qc.invalidateQueries({ queryKey: ['patient-episode'] })
      toast.success('预约挂号成功，请前往收费处或线上完成缴费')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '挂号失败')
  })

  const joinWaitlist = useMutation({
    // 后端收的是 BODY，且要分诊建议 + 医生 + 科室 + 时段，不是 scheduleId
    mutationFn: (slot: Row) =>
      api.post('/patient/waitlist/join', {
        suggestionId,
        doctorId: asNumber(slot.doctor_id) || doctorId,
        departmentId: deptId,
        workDate: asText(slot.work_date),
        period: asText(slot.period),
        patientId: selectedProfileId,
        priority: 'NORMAL'
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-registrations'] })
      toast.success('已加入候补队列，有余号释放将自动通知')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '候补失败')
  })

  const confirmFact = useMutation({
    mutationFn: ({ factId, action }: { factId: number; action: 'CONFIRM' | 'REJECT' }) =>
      api.post('/patient/episode/facts/confirm', {
        episodeId,
        factId,
        accepted: action === 'CONFIRM',
        ...(selectedProfileId ? { patientId: selectedProfileId } : {})
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-facts'] })
      toast.success('症状记忆已更新')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '症状确认失败')
  })

  const payBill = useMutation({
    // 后端读的是 channel，不是 payChannel
    mutationFn: (billId: number) => api.post('/patient/payment/pay', { billId, channel: 'BALANCE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-bills'] })
      qc.invalidateQueries({ queryKey: ['patient-balance'] })
      qc.invalidateQueries({ queryKey: ['patient-registrations'] })
      toast.success('缴费成功')
    },
    onError: err => {
      const msg = err instanceof Error ? err.message : '缴费失败'
      // 余额不足是最常见的失败原因，直接指路，别让患者在页面里找充值入口
      toast.error(msg.includes('余额不足') ? `${msg}（演示环境可在账单区右上角模拟充值）` : msg)
    }
  })

  const recharge = useMutation({
    mutationFn: () => api.post('/patient/payment/recharge', { amount: 200 }),
    onSuccess: () => {
      setRechargeOpen(false)
      qc.invalidateQueries({ queryKey: ['patient-balance'] })
      toast.success('已模拟充值 ¥200.00（演示资金，不产生真实资金）')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '模拟充值失败')
  })

  const checkInReg = useMutation({
    mutationFn: (registrationId: number) => api.post('/patient/registration/check-in', undefined, { registrationId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patient-registrations'] })
      qc.invalidateQueries({ queryKey: ['patient-episode'] })
      toast.success('自助到院签到成功，已进入候诊队列')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '签到失败')
  })

  const cancelReg = useMutation({
    mutationFn: (registrationId: number) => api.post('/patient/registration/cancel', undefined, { registrationId }),
    onSuccess: () => {
      setPendingCancel(null)
      qc.invalidateQueries({ queryKey: ['patient-registrations'] })
      toast.success('已退号')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '退号失败')
  })

  const createProfile = useMutation({
    // 后端收 snake_case：allergic_history / past_history
    mutationFn: () =>
      api.post('/patient/profiles', {
        name: profileForm.name.trim(),
        gender: profileForm.gender,
        age: Number(profileForm.age || 30),
        relation: profileForm.relation,
        phone: profileForm.phone.trim(),
        allergic_history: profileForm.allergicHistory.trim()
      }),
    onSuccess: () => {
      setNewProfileOpen(false)
      qc.invalidateQueries({ queryKey: ['patient-profiles'] })
      toast.success('已新增就诊人档案')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '创建失败')
  })

  const messages = asArray(history.data?.messages)
  const factRows = asArray(facts.data)
  const regRows = registrations.data?.pages.flatMap(p => p.rows) ?? []
  const billRows = bills.data?.pages.flatMap(p => p.rows) ?? []
  const recordRows = records.data?.pages.flatMap(p => p.rows) ?? []
  const pendingBills = billRows.filter(b => asText(b.status) === 'UNPAID')
  const epStatus = asText(episode.data?.status, 'INTAKE')
  const curPhase = phaseIndex(epStatus)
  const slotRows = asArray(slots.data)
  const isLocked = Boolean(history.data?.locked)
  // 危机态：episode 已转急诊指引，或对话里已有危机提示（120/12356）——提示条不得弱化。
  const inCrisis = epStatus === 'EMERGENCY_GUIDANCE' || messages.some(m => asRawText(m.content).includes('12356'))

  const scrollToLatest = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = chatScrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    isNearBottomRef.current = true
    setShowJumpBottom(false)
  }, [])

  const handleChatScroll = () => {
    const el = chatScrollRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    const near = dist < 120
    isNearBottomRef.current = near
    setShowJumpBottom(!near)
  }

  useEffect(() => {
    if (isNearBottomRef.current) {
      scrollToLatest(streaming ? 'auto' : 'smooth')
    } else if (messages.length > 0 || streamingText) {
      setShowJumpBottom(true)
    }
  }, [messages.length, streamingText, streaming, scrollToLatest])

  return (
    <div className="space-y-4">
      {/* 顶部就医进展条 & 就诊人切换（滚动时吸附在顶栏下方） */}
      <Panel className="px-4 py-3 lg:sticky lg:top-12 lg:z-20 lg:bg-surface/95 lg:backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink">当前就诊人：</span>
            <Select aria-label="当前就诊人" value={selectedProfileId ?? ''} onChange={e => setSelectedProfileId(Number(e.target.value))} className="w-44">
              {asArray(profiles.data).map(p => (
                <option key={asNumber(p.id)} value={asNumber(p.id)}>
                  {asText(p.name)}（{relationLabel(asText(p.relation))} · {asText(p.age)}岁）
                </option>
              ))}
            </Select>
            <Button size="xs" onClick={() => setNewProfileOpen(v => !v)}>
              <UserPlus className="h-3.5 w-3.5" />
              新增就诊人
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="signal">{episode.isError ? '就诊状态获取失败' : episode.isLoading ? '就诊状态加载中…' : `就诊状态：${humanStatus(epStatus)}`}</Badge>
            <Button size="xs" variant="primary" onClick={() => startNewSession.mutate()} loading={startNewSession.isPending}>
              <Plus className="h-3.5 w-3.5" />
              开始新咨询
            </Button>
          </div>
        </div>

        {profiles.isError ? (
          <div className="mt-3">
            <ErrorState title="就诊人档案加载失败" onRetry={() => void profiles.refetch()} />
          </div>
        ) : null}

        {episode.isError ? (
          <div className="mt-3">
            <ErrorState title="就医进展加载失败" onRetry={() => void episode.refetch()} />
          </div>
        ) : (
          <div
            className="mt-4 flex items-center justify-between gap-2 overflow-x-auto pb-1"
            role="progressbar"
            tabIndex={0}
            aria-label={`就医进展：第 ${curPhase + 1} 阶段，共 ${PHASES.length} 阶段（${PHASES[curPhase].label}）`}
            aria-valuemin={1}
            aria-valuemax={PHASES.length}
            aria-valuenow={curPhase + 1}
          >
            {PHASES.map((p, idx) => {
              const done = idx < curPhase
              const current = idx === curPhase
              return (
                <div key={p.key} className="flex flex-1 items-center gap-2 min-w-fit">
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums transition-all',
                        done ? 'bg-verified-wash text-verified' : current ? 'bg-signal text-on-signal ring-4 ring-signal-wash' : 'bg-raised text-ink-faint'
                      )}
                    >
                      {done ? <Check className="h-3 w-3" /> : idx + 1}
                    </div>
                    <span
                      className={cn(
                        'whitespace-nowrap text-xs transition-colors',
                        current ? 'font-semibold text-ink' : done ? 'font-medium text-verified' : 'text-ink-faint'
                      )}
                    >
                      {p.label.replace(/^\d+\.\s*/, '')}
                    </span>
                  </div>
                  {idx < PHASES.length - 1 ? (
                    <span className={cn('h-[1.5px] flex-1 min-w-[16px] rounded-full', done ? 'bg-verified/60' : 'bg-line')} aria-hidden="true" />
                  ) : null}
                </div>
              )
            })}
          </div>
        )}

        {newProfileOpen ? (
          <div className="mt-3 grid gap-2 rounded border border-line bg-raised p-3 sm:grid-cols-6">
            <Input aria-label="就诊人姓名" placeholder="姓名" value={profileForm.name} onChange={e => setProfileForm(f => ({ ...f, name: e.target.value }))} />
            <Select aria-label="就诊人性别" value={profileForm.gender} onChange={e => setProfileForm(f => ({ ...f, gender: e.target.value }))}>
              <option value="男">男</option>
              <option value="女">女</option>
            </Select>
            <Input aria-label="就诊人年龄" placeholder="年龄" value={profileForm.age} onChange={e => setProfileForm(f => ({ ...f, age: e.target.value }))} />
            <Input
              aria-label="就诊人手机号"
              placeholder="手机号"
              value={profileForm.phone}
              onChange={e => setProfileForm(f => ({ ...f, phone: e.target.value }))}
            />
            <Input
              aria-label="就诊人过敏史"
              placeholder="过敏史（无则留空）"
              value={profileForm.allergicHistory}
              onChange={e => setProfileForm(f => ({ ...f, allergicHistory: e.target.value }))}
            />
            <Button variant="primary" disabled={!profileForm.name.trim()} onClick={() => createProfile.mutate()} loading={createProfile.isPending}>
              保存建档
            </Button>
          </div>
        ) : null}
      </Panel>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="triage">
            <Sparkles className="h-3.5 w-3.5" />
            AI 智能导诊与选号
          </TabsTrigger>
          <TabsTrigger value="visits">
            <CalendarCheck className="h-3.5 w-3.5" />
            挂号单与账单缴费
            {pendingBills.length > 0 ? <Badge tone="critical">{pendingBills.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="records">
            <FileText className="h-3.5 w-3.5" />
            病历、检查与处方
          </TabsTrigger>
          <TabsTrigger value="profiles">
            <Users className="h-3.5 w-3.5" />
            家庭成员档案
          </TabsTrigger>
        </TabsList>

        <TabsContent value="triage" className="mt-4">
          <div className="grid gap-5 lg:grid-cols-12">
            {/* 主画布：无框化居中专注对话流（Claude / Linear 风格） */}
            <div className="space-y-4 lg:col-span-8">
              <div className="cx-chat-backdrop relative flex h-[calc(100dvh-236px)] min-h-[480px] max-h-[760px] flex-col overflow-hidden rounded-2xl border border-line/60 bg-surface/85 p-5 shadow-[var(--shadow-card)] sm:p-6">
                {/* 顶部轻量化标题栏：固定不随消息滚动 */}
                <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line/50 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={`${import.meta.env.BASE_URL}avatars/ai-assistant.png`}
                      alt="CareNexus AI 导诊助手"
                      className="h-8 w-8 shrink-0 rounded-full object-cover ring-2 ring-agent-line"
                    />
                    <span className="text-sm font-semibold text-ink">智能预问诊对话</span>
                    <AiBadge label="ReAct + RAG" />
                  </div>
                  <Button
                    size="xs"
                    variant="ai"
                    className="rounded-full px-3"
                    disabled={isLocked || messages.length === 0}
                    loading={runTriage.isPending}
                    title={isLocked ? '本次预问诊已生成分诊建议，如需重新评估请点击右上角「开始新咨询」' : '需先与导诊助手描述症状'}
                    onClick={() => runTriage.mutate()}
                  >
                    <Activity className="h-3.5 w-3.5" />
                    生成分诊与号源建议
                  </Button>
                </div>

                {/* 对话主体区：仅消息列表内部滚动，顶部标题与底部输入框保持固定 */}
                <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden py-3">
                  {inCrisis ? (
                    <div className="flex items-start gap-2.5 rounded-xl bg-critical-wash p-4 text-xs font-medium leading-relaxed text-critical" role="alert">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        你的情况需要立刻由专业人员接手，本次预问诊已锁定并转临床人工接管。 请立即拨打 120
                        急救电话或前往就近急诊；如需心理援助，可拨打全国统一心理援助热线 12356。 如果身边有人，请让对方陪着你，不要独自承受。
                      </span>
                    </div>
                  ) : null}
                  {session.isError ? <ErrorState title="预问诊会话加载失败" onRetry={() => void session.refetch()} /> : null}
                  {history.isError ? <ErrorState title="预问诊记录加载失败" onRetry={() => void history.refetch()} /> : null}

                  {messages.length === 0 && !streaming && !session.isError && !history.isError ? (
                    <div className="mx-auto my-auto w-full max-w-2xl overflow-y-auto py-4 text-center">
                      <div className="relative mx-auto mb-4 h-16 w-16">
                        <img
                          src={`${import.meta.env.BASE_URL}avatars/ai-assistant.png`}
                          alt="CareNexus AI 导诊助手"
                          className="h-16 w-16 rounded-full object-cover ring-2 ring-signal shadow-[var(--shadow-pop)]"
                        />
                        <span
                          className="cx-pulse-dot absolute right-0 bottom-0 h-3.5 w-3.5 rounded-full bg-verified text-verified ring-2 ring-surface"
                          aria-hidden="true"
                        />
                      </div>
                      <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">今天哪里不舒服？</h2>
                      <p className="mx-auto mt-2 max-w-lg text-[13px] leading-relaxed text-ink-secondary">
                        用日常语言描述症状、持续时间与伴随表现，AI 将为您整理关键事实并匹配推荐科室
                      </p>
                      <div className="mt-7 grid gap-3 text-left sm:grid-cols-2">
                        {SYMPTOM_PRESETS.map(p => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => sendMessage(p.text)}
                            className="cx-fade-up group rounded-xl border border-line/70 bg-raised/90 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-signal-line hover:bg-hover active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-[13px] font-semibold text-ink group-hover:text-signal">
                              <span>{p.label}</span>
                              <span className="text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-signal" aria-hidden="true">
                                →
                              </span>
                            </div>
                            <div className="mt-1 text-xs leading-relaxed text-ink-tertiary">{p.text}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <section
                      ref={chatScrollRef}
                      onScroll={handleChatScroll}
                      tabIndex={0}
                      aria-label="预问诊对话记录"
                      className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pr-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                    >
                      {messages.map((m, idx) =>
                        m.role === 'user' ? (
                          <div key={idx} className="cx-fade-up flex items-start justify-end gap-3">
                            <div className="max-w-[78%] space-y-1 text-right">
                              <div className="text-[11px] font-medium text-signal">我（就诊人）</div>
                              <div className="rounded-2xl rounded-tr-sm border border-signal-line/70 bg-signal-wash px-4 py-2.5 text-left text-[13.5px] leading-relaxed text-ink shadow-[var(--shadow-card)] whitespace-pre-wrap">
                                {asText(m.content)}
                              </div>
                            </div>
                            <img
                              src={`${import.meta.env.BASE_URL}avatars/patient-user.png`}
                              alt="就诊人头像"
                              className="mt-4 h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-signal-line"
                            />
                          </div>
                        ) : (
                          <div key={idx} className="cx-fade-up flex items-start gap-3">
                            <img
                              src={`${import.meta.env.BASE_URL}avatars/ai-assistant.png`}
                              alt="AI 导诊助手头像"
                              className="mt-4 h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-agent-line"
                            />
                            <div className="max-w-[78%] space-y-1">
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="font-medium text-agent">CareNexus 导诊助手</span>
                                <AiBadge label="AI 预问诊" />
                              </div>
                              <div className="rounded-2xl rounded-tl-sm border border-agent-line/70 bg-agent-wash/85 px-4 py-2.5 text-[13.5px] leading-relaxed text-ink shadow-[var(--shadow-card)] whitespace-pre-wrap">
                                {asText(m.content)}
                              </div>
                            </div>
                          </div>
                        )
                      )}
                      {streaming || streamingText ? (
                        <div className="cx-fade-up flex items-start gap-3">
                          <img
                            src={`${import.meta.env.BASE_URL}avatars/ai-assistant.png`}
                            alt="AI 导诊助手头像"
                            className="mt-4 h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-agent"
                          />
                          <div className="max-w-[78%] space-y-1">
                            <div className="flex items-center gap-2 text-[11px] text-agent">
                              <span className="font-medium">CareNexus 导诊助手</span>
                              <span>正在思考回复</span>
                              <span className="cx-typing-dots" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                              </span>
                            </div>
                            {streamingText ? (
                              <div className="rounded-2xl rounded-tl-sm border border-agent-line/70 bg-agent-wash/85 px-4 py-2.5 text-[13.5px] leading-relaxed text-ink shadow-[var(--shadow-card)] whitespace-pre-wrap">
                                {streamingText}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </section>
                  )}

                  <LiveTracePill steps={liveSteps} active={streaming} />
                  {showJumpBottom && messages.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => scrollToLatest('smooth')}
                      className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full border border-signal-line bg-surface/95 px-3 py-1.5 text-[11px] font-medium text-signal shadow-[var(--shadow-pop)] backdrop-blur-sm transition-colors hover:bg-signal-wash cursor-pointer"
                    >
                      <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      回到最新
                    </button>
                  ) : null}
                </div>

                {/* 悬浮胶囊输入框：固定在对话卡片底部 */}
                <form
                  onSubmit={e => {
                    e.preventDefault()
                    void sendMessage(chatInput)
                  }}
                  className="relative z-10 mt-2 flex shrink-0 items-center gap-2 rounded-2xl border border-line-strong bg-raised/95 p-2 pl-4 shadow-[var(--shadow-pop)] transition-colors focus-within:border-signal"
                >
                  <Input
                    aria-label="症状描述"
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    disabled={isLocked || streaming}
                    className="border-0 bg-transparent px-0 text-[13.5px] shadow-none focus-visible:outline-none focus-visible:ring-0"
                    placeholder={isLocked ? '本次预问诊已生成分诊建议，请点击上方“开始新咨询”' : '描述哪里不舒服、持续多久、有无发热或药物过敏…'}
                  />
                  {streaming ? (
                    <Button type="button" variant="critical" className="h-9 shrink-0 rounded-xl px-4" onClick={stopStreaming}>
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      停止生成
                    </Button>
                  ) : (
                    <Button type="submit" variant="primary" className="h-9 shrink-0 rounded-xl px-4" disabled={isLocked || !chatInput.trim()}>
                      <Send className="h-3.5 w-3.5" />
                      发送
                    </Button>
                  )}
                </form>
                <p className="mt-2.5 text-center text-[11px] text-ink-tertiary">演示环境 · 合成数据，仅供参考，不替代执业医生临床诊断。</p>
              </div>

              {/* GenUI 卡片：分流结果与可约号源 */}
              {suggestion &&
              (asNumber(suggestion.id) > 0 ||
                asRawText(suggestion.department_name ?? suggestion.departmentName) ||
                asRawText(suggestion.reason) ||
                asRawText(suggestion.status)) ? (
                <div className="cx-fade-up rounded-2xl border border-signal-line bg-gradient-to-br from-surface to-signal-wash p-5 shadow-[var(--shadow-card)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <span className="flex flex-wrap items-center gap-2.5">
                      <span className="text-base font-semibold text-ink">
                        推荐科室：{asText(suggestion.department_name ?? suggestion.departmentName, '推荐科室')}
                      </span>
                      {asNumber(suggestion.red_flag) === 1 ? (
                        <Badge tone="critical">
                          <ShieldAlert className="h-3 w-3" />
                          急诊红旗拦截
                        </Badge>
                      ) : (
                        <Badge tone="verified">{humanStatus(asText(suggestion.status))}</Badge>
                      )}
                    </span>
                  </div>
                  <div className="space-y-3">
                    <p className="text-[13px] leading-relaxed text-ink-secondary">{asText(suggestion.reason)}</p>
                    {suggestionStatus === 'NEED_MORE_INFO' && asRawText(suggestion.manual_question) ? (
                      <div role="alert" className="rounded border border-caution-line bg-caution-wash p-3 text-xs font-medium text-caution">
                        临床团队需要您补充：{asText(suggestion.manual_question)}
                        <div className="mt-1 font-normal">请在上方预问诊对话中回复补充信息，回复后将重新进入人工复核。</div>
                      </div>
                    ) : null}
                    {asNumber(suggestion.red_flag) === 1 && asRawText(suggestion.red_flag_advice) ? (
                      <div className="rounded border border-critical-line bg-critical-wash p-3 text-xs font-medium text-critical">
                        危急处置指引：{asText(suggestion.red_flag_advice)}
                      </div>
                    ) : null}

                    {deptId > 0 ? (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-ink">可预约医师号源（实时院内排班）：</div>
                        {!slotsQueryable ? (
                          <EmptyState
                            title={
                              suggestionStatus === 'REGISTERED'
                                ? '该分诊建议已完成挂号'
                                : suggestionStatus === 'PENDING' || suggestionStatus === 'NEED_MORE_INFO'
                                  ? '分诊建议待人工复核'
                                  : '当前建议暂不可预约'
                            }
                            description={
                              suggestionStatus === 'REGISTERED' ? '可在「就诊记录」中查看挂号单与缴费状态' : '复核完成后即可预约，或联系门诊服务台协助办理'
                            }
                          />
                        ) : slots.isLoading ? (
                          <LoadingState label="正在检索实时号源…" />
                        ) : slots.isError ? (
                          <ErrorState
                            title="号源加载失败"
                            description={slots.error instanceof Error ? slots.error.message : undefined}
                            onRetry={() => void slots.refetch()}
                          />
                        ) : slotRows.length === 0 ? (
                          <EmptyState title="当前暂无可预约号源" description="可联系门诊服务台弹性加号或切换时段" />
                        ) : (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {slotRows.map(s => {
                              const rem = asNumber(s.remain_num)
                              const sid = asNumber(s.id)
                              return (
                                <div
                                  key={sid}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-raised/85 px-3.5 py-2.5 transition-colors hover:bg-hover"
                                >
                                  <div>
                                    <div className="text-xs font-semibold text-ink">
                                      {asText(s.doctor_name)} · {asText(s.doctor_title, '主治医师')}
                                    </div>
                                    <div className="text-[11px] text-ink-tertiary tabular-nums">
                                      {asText(s.work_date)} {asText(s.period)} · 余号 {rem}
                                    </div>
                                  </div>
                                  {rem > 0 ? (
                                    <Button size="xs" variant="primary" onClick={() => bookSlot.mutate(sid)} loading={bookSlot.isPending}>
                                      挂号
                                    </Button>
                                  ) : (
                                    <Button size="xs" variant="caution" onClick={() => joinWaitlist.mutate(s)} loading={joinWaitlist.isPending}>
                                      候补
                                    </Button>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {/* 右侧：精致上下文侧栏（症状确认单 + 核验摘要） */}
            <div className="space-y-4 lg:col-span-4 lg:sticky lg:top-[168px] lg:self-start">
              <div className="rounded-2xl bg-surface/80 p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-start justify-between gap-2 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">症状确认单</h3>
                    <p className="mt-0.5 text-[11px] text-ink-tertiary">AI 提取的阳性症状与阴性排除项</p>
                  </div>
                  <Badge tone="neutral" className="tabular-nums">
                    {facts.isError ? '加载失败' : `${factRows.length} 项`}
                  </Badge>
                </div>
                <div className="space-y-2">
                  {facts.isError ? (
                    <ErrorState title="症状确认单加载失败" onRetry={() => void facts.refetch()} />
                  ) : factRows.length === 0 ? (
                    <EmptyState title="暂无提取事实" description="发送症状描述后，系统会自动汇总起始时间、部位与伴随症状" />
                  ) : (
                    factRows.map(f => {
                      const fid = asNumber(f.id)
                      const st = asText(f.status, 'PENDING')
                      return (
                        <div key={fid} className="flex items-center justify-between gap-2 rounded-xl bg-raised/85 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-ink">
                              {asText(FACT_LABELS[asText(f.fact_key)], asText(f.fact_key))}：{asText(f.fact_value)}
                            </div>
                            <div className="text-[10px] text-ink-tertiary">来源：{asText(f.source_type, '预问诊对话')}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {st === 'CONFIRMED' ? (
                              <Badge tone="verified">已确认</Badge>
                            ) : st === 'REJECTED' ? (
                              <Badge tone="critical">已否定</Badge>
                            ) : (
                              <>
                                <Button
                                  size="xs"
                                  variant="verified"
                                  aria-label="确认症状"
                                  loading={confirmFact.isPending}
                                  onClick={() => confirmFact.mutate({ factId: fid, action: 'CONFIRM' })}
                                >
                                  <Check className="h-3 w-3" />
                                </Button>
                                <Button
                                  size="xs"
                                  variant="critical"
                                  aria-label="否定症状"
                                  loading={confirmFact.isPending}
                                  onClick={() => confirmFact.mutate({ factId: fid, action: 'REJECT' })}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              {evidence.isError ? (
                <ErrorState title="分诊核验摘要加载失败" onRetry={() => void evidence.refetch()} />
              ) : (
                <EvidencePanel view={evidence.data} scope="PATIENT" title="分诊核验摘要" />
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="visits" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel>
              <PanelHeader title="我的预约挂号单" />
              <div className="space-y-2 p-4">
                {registrations.isError ? (
                  <ErrorState title="挂号单加载失败" onRetry={() => void registrations.refetch()} />
                ) : regRows.length === 0 ? (
                  <EmptyState title="暂无挂号记录" />
                ) : (
                  <VirtualList
                    items={regRows}
                    estimateSize={72}
                    ariaLabel="我的预约挂号单列表"
                    getKey={r => asNumber(r.id)}
                    renderItem={r => {
                      const rid = asNumber(r.id)
                      const st = asText(r.status)
                      // 挂号单关联的挂号费账单：bill_type=REGISTRATION 且 source_id=挂号单号
                      const unpaidBill = billRows.find(
                        b => asText(b.bill_type) === 'REGISTRATION' && asNumber(b.source_id) === rid && asText(b.status) === 'UNPAID'
                      )
                      const awaitingPay = st === 'AWAITING_PAYMENT' || asText(r.payment_status) === 'UNPAID'
                      return (
                        <div key={rid} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised p-3">
                          <div>
                            <div className="text-xs font-semibold text-ink">
                              {asText(r.department_name)} · {asText(r.doctor_name)}
                            </div>
                            <div className="text-[11px] text-ink-tertiary tabular-nums">
                              {asText(r.work_date)} {asText(r.period)} · 单号 #{asText(r.id)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge tone={st === 'CHECKED_IN' || st === 'DONE' ? 'verified' : 'signal'}>{humanStatus(st)}</Badge>
                            {awaitingPay ? (
                              <Button
                                size="xs"
                                variant="primary"
                                loading={payBill.isPending}
                                onClick={() => {
                                  if (!unpaidBill) {
                                    toast.error('挂号费账单尚未生成，请稍后刷新重试')
                                    return
                                  }
                                  payBill.mutate(asNumber(unpaidBill.id))
                                }}
                              >
                                去缴费
                              </Button>
                            ) : null}
                            {st === 'PAID' || st === 'BOOKED' ? (
                              <Button size="xs" variant="primary" loading={checkInReg.isPending} onClick={() => checkInReg.mutate(rid)}>
                                到院签到
                              </Button>
                            ) : null}
                            {st === 'PAID' || st === 'BOOKED' || st === 'AWAITING_PAYMENT' ? (
                              <Button size="xs" loading={cancelReg.isPending} onClick={() => setPendingCancel(r)}>
                                退号
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      )
                    }}
                  />
                )}
                {registrations.hasNextPage && (
                  <Button variant="ghost" disabled={registrations.isFetchingNextPage} onClick={() => void registrations.fetchNextPage()}>
                    {registrations.isFetchingNextPage ? '加载中…' : '加载更多挂号单'}
                  </Button>
                )}
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                title="院内账单与账户余额"
                action={
                  <div className="flex items-center gap-2">
                    <Badge tone="signal">
                      {balance.isError ? '余额获取失败' : balance.isLoading ? '余额加载中…' : `余额 ¥${text(balance.data?.balance ?? '0.00')}`}
                    </Badge>
                    {balance.isLoading ? (
                      <span className="text-[11px] text-ink-tertiary">正在确认演示环境状态…</span>
                    ) : balance.isError ? (
                      <span className="text-[11px] text-caution">演示环境状态获取失败，模拟充值暂不可用</span>
                    ) : balance.data?.demoMode === true ? (
                      <Button size="xs" onClick={() => setRechargeOpen(true)} loading={recharge.isPending}>
                        <CreditCard className="h-3.5 w-3.5" />
                        模拟充值 ¥200（演示）
                      </Button>
                    ) : (
                      <span className="text-[11px] text-ink-tertiary">模拟充值已关闭（非演示环境）</span>
                    )}
                  </div>
                }
              />
              <div className="space-y-2 p-4">
                {balance.isError ? <ErrorState title="账户余额加载失败" onRetry={() => void balance.refetch()} /> : null}
                {balance.data?.demoMode === true ? (
                  <div className="text-[11px] text-caution">模拟（演示环境，不产生真实资金）：模拟充值与模拟支付仅用于演示流程。</div>
                ) : null}
                {bills.isError ? (
                  <ErrorState title="账单加载失败" onRetry={() => void bills.refetch()} />
                ) : billRows.length === 0 ? (
                  <EmptyState title="暂无待缴或已缴账单" />
                ) : (
                  <VirtualList
                    items={billRows}
                    estimateSize={72}
                    ariaLabel="院内账单列表"
                    getKey={b => asNumber(b.id)}
                    renderItem={b => {
                      const bid = asNumber(b.id)
                      const st = asText(b.status)
                      return (
                        <div key={bid} className="flex items-center justify-between rounded border border-line bg-raised p-3">
                          <div>
                            <div className="text-xs font-semibold text-ink">{asText(b.title ?? b.bill_type, '门诊费用')}</div>
                            <div className="text-[11px] text-ink-tertiary tabular-nums">
                              金额 ¥{asText(b.amount)} · {clockTime(asText(b.create_time))}
                            </div>
                            {st === 'UNPAID' && asNumber(b.payment_window_minutes) > 0 ? (
                              <div className="text-[10px] text-caution">请在 {asText(b.payment_window_minutes)} 分钟内完成缴费</div>
                            ) : null}
                            {b.refund_simulated === true ? <div className="text-[10px] text-caution">模拟退款（演示环境，不产生真实资金）</div> : null}
                            {b.refund_pending_external === true ? (
                              <div className="text-[10px] text-caution">外部渠道退款待处理，尚未到账，请勿视为已退款</div>
                            ) : null}
                          </div>
                          {st === 'UNPAID' ? (
                            <Button size="xs" variant="primary" onClick={() => payBill.mutate(bid)} loading={payBill.isPending}>
                              立即缴费
                            </Button>
                          ) : (
                            <Badge tone="verified">{humanStatus(st)}</Badge>
                          )}
                        </div>
                      )
                    }}
                  />
                )}
                {bills.hasNextPage && (
                  <Button variant="ghost" disabled={bills.isFetchingNextPage} onClick={() => void bills.fetchNextPage()}>
                    {bills.isFetchingNextPage ? '加载中…' : '加载更多账单'}
                  </Button>
                )}
              </div>
            </Panel>
          </div>
        </TabsContent>

        <TabsContent value="records" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-3">
            <Panel>
              <PanelHeader title="门诊病历记录" />
              <div className="space-y-2 p-4">
                {records.isError ? (
                  <ErrorState title="病历加载失败" onRetry={() => void records.refetch()} />
                ) : recordRows.length === 0 ? (
                  <EmptyState title="暂无病历" />
                ) : (
                  <VirtualList
                    items={recordRows}
                    estimateSize={88}
                    ariaLabel="门诊病历记录列表"
                    getKey={(rec, i) => asNumber(rec.id) || i}
                    renderItem={rec => (
                      <div className="rounded border border-line bg-raised p-3 text-xs space-y-1">
                        <div className="font-semibold text-ink">{asText(rec.diagnosis, '门诊接诊')}</div>
                        <div className="text-ink-secondary">主诉：{asText(rec.chief_complaint)}</div>
                        <div className="text-ink-tertiary">医嘱：{asText(rec.treatment)}</div>
                      </div>
                    )}
                  />
                )}
                {records.hasNextPage && (
                  <Button variant="ghost" disabled={records.isFetchingNextPage} onClick={() => void records.fetchNextPage()}>
                    {records.isFetchingNextPage ? '加载中…' : '加载更多病历'}
                  </Button>
                )}
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="检查检验单" />
              <div className="space-y-2 p-4">
                {exams.isError ? (
                  <ErrorState title="检查检验单加载失败" onRetry={() => void exams.refetch()} />
                ) : asArray(exams.data).length === 0 ? (
                  <EmptyState title="暂无检查检验项目" />
                ) : (
                  asArray(exams.data).map((ex, i) => (
                    <div key={i} className="rounded border border-line bg-raised p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">{asText(ex.item_name)}</span>
                        <Badge tone={asText(ex.status) === 'DONE' ? 'verified' : 'caution'}>{humanStatus(asText(ex.status))}</Badge>
                      </div>
                      <div className="text-ink-secondary">结果：{asText(ex.result_text, '等待医技回传结果')}</div>
                    </div>
                  ))
                )}
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="电子处方明细" />
              <div className="space-y-2 p-4">
                {prescriptions.isError ? (
                  <ErrorState title="处方加载失败" onRetry={() => void prescriptions.refetch()} />
                ) : asArray(prescriptions.data).length === 0 ? (
                  <EmptyState title="暂无处方" />
                ) : (
                  asArray(prescriptions.data).map((rx, idx) => {
                    const items = asArray(rx.items)
                    return (
                      <div key={idx} className="rounded border border-line bg-raised p-3 text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-semibold text-ink">
                            <Pill className="h-3.5 w-3.5 text-signal" />
                            处方 #{asText(rx.id)}
                          </span>
                          <Badge tone="verified">{humanStatus(asText(rx.status, 'ISSUED'))}</Badge>
                        </div>
                        {items.length > 0 ? (
                          items.map((it, j) => (
                            <div key={j} className="rounded bg-surface px-2 py-1 text-[11px] text-ink-secondary">
                              {asText(it.drug_name)} × {asText(it.quantity)} · {asText(it.dosage)} · {asText(it.frequency)}
                            </div>
                          ))
                        ) : (
                          <div className="text-[11px] text-ink-tertiary">请至药房核对用药清单</div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </Panel>
          </div>
        </TabsContent>

        <TabsContent value="profiles" className="mt-3">
          <Panel>
            <PanelHeader title="家庭成员档案管理" />
            {profiles.isError ? (
              <div className="p-4">
                <ErrorState title="家庭成员档案加载失败" onRetry={() => void profiles.refetch()} />
              </div>
            ) : (
              <div className="grid gap-3 p-4 sm:grid-cols-3">
                {asArray(profiles.data).map(p => {
                  const pid = asNumber(p.id)
                  const isDef = p.is_default === 1 || p.isDefault === true
                  return (
                    <div key={pid} className="rounded border border-line bg-raised p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">{asText(p.name)}</span>
                        <Badge tone={isDef ? 'verified' : 'neutral'}>{isDef ? '默认就诊人' : relationLabel(asText(p.relation))}</Badge>
                      </div>
                      <div className="text-ink-tertiary">
                        {asText(p.gender)} · {asText(p.age)}岁 · 过敏史：{asText(p.allergic_history, '无')}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>
        </TabsContent>

        {!['triage', 'visits', 'records', 'profiles'].includes(tab) ? (
          <div className="mt-3">
            <EmptyState title="页面不存在" description="该页面不存在或已被移动，请从上方标签重新选择。" />
          </div>
        ) : null}
      </Tabs>

      <ConfirmDialog
        open={pendingCancel !== null}
        onOpenChange={open => {
          if (!open) setPendingCancel(null)
        }}
        title="确认退号？"
        description={
          pendingCancel
            ? `将退掉 ${asText(pendingCancel.department_name)} · ${asText(pendingCancel.doctor_name)}（${asText(pendingCancel.work_date)} ${asText(pendingCancel.period)}）的挂号，退号后该号源将被释放。`
            : undefined
        }
        confirmLabel="确认退号"
        danger
        loading={cancelReg.isPending}
        onConfirm={() => {
          if (pendingCancel) cancelReg.mutate(asNumber(pendingCancel.id))
        }}
      />
      <ConfirmDialog
        open={rechargeOpen}
        onOpenChange={setRechargeOpen}
        title="确认模拟充值 ¥200？"
        description="模拟充值（演示环境，不产生真实资金），仅用于演示缴费流程。"
        confirmLabel="确认模拟充值"
        loading={recharge.isPending}
        onConfirm={() => recharge.mutate()}
      />
    </div>
  )
}
