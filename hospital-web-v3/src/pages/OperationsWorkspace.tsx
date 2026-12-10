import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Activity, Bot, Clock3, FileClock, LockKeyhole, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asNumber, asObject, asRows, asText, dateText, type Row } from '../lib/types'
import { EmptyState, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'
import { TrendSparkChart } from '../components/clinical/TrendSparkChart'
import { AgentTraceWaterfall } from '../components/clinical/AgentTraceWaterfall'
import { AgentEvidencePanel } from '../components/evidence/AgentEvidencePanel'
import type { AgentRunDTO } from '../app/evidence/types'

type OpsMode = 'overview' | 'runs' | 'audit' | 'access'

const copy: Record<OpsMode, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: '平台健康', title: '运行概览', description: '只看服务健康、Agent 运行信号、失败和延迟，不混入临床治理内容。' },
  runs: { eyebrow: '智能体可观测性', title: 'Agent 执行', description: '按运行记录和工具调用时间线定位失败、异常和慢步骤。' },
  audit: { eyebrow: '操作审计', title: '操作审计', description: '保留操作者、时间、对象、动作和结果，支持事后回放。' },
  access: { eyebrow: '权限边界', title: '访问边界', description: '查看账号归属和角色边界；权限以服务端角色控制为准。' }
}

const runLabel = (value: unknown) => ({ RUNNING: '运行中', DONE: '已完成', FAILED: '失败' } as Record<string, string>)[String(value)] || asText(value, '未提供状态')
const runTone = (value: unknown): 'neutral' | 'positive' | 'warning' | 'danger' => value === 'DONE' ? 'positive' : value === 'FAILED' ? 'danger' : value === 'RUNNING' ? 'warning' : 'neutral'
const toolLabel = (value: unknown) => ({ SUCCESS: '调用成功', FAILED: '调用失败' } as Record<string, string>)[String(value)] || asText(value, '未提供状态')
const roleLabel = (value: unknown) => ({ ADMIN: '系统管理员', admin: '系统管理员', OPS_ADMIN: '平台运营', ops_admin: '平台运营', CLINICAL_LEAD: '临床治理', clinical_lead: '临床治理', RECEPTIONIST: '门诊服务台', receptionist: '门诊服务台', TRIAGE_NURSE: '分流护士', triage_nurse: '分流护士', DOCTOR: '医生', doctor: '医生', PATIENT: '患者', patient: '患者' } as Record<string, string>)[String(value)] || asText(value, '未提供角色')

function preview(value: unknown, fallback = '未提供结果') {
  const text = asText(value, fallback)
  return text.length > 180 ? `${text.slice(0, 180)}…` : text
}

export function OperationsWorkspace({ mode, isAdmin = false }: { mode: OpsMode; isAdmin?: boolean }) {
  const endpoint = mode === 'access' ? '/ops/accounts' : `/ops/${mode}`
  const query = useQuery({ queryKey: ['ops', mode], queryFn: () => api.get<unknown>(endpoint) })
  const pageCopy = copy[mode]
  return <div className="page-stack"><PageHeader eyebrow={pageCopy.eyebrow} title={pageCopy.title} description={pageCopy.description} /><QueryState query={query} onRetry={() => query.refetch()}>{mode === 'overview' ? <Overview data={asObject(query.data)} /> : mode === 'runs' ? <Runs data={query.data} /> : mode === 'audit' ? <Audit data={query.data} /> : <Access data={query.data} isAdmin={isAdmin} />}</QueryState></div>
}

function Overview({ data }: { data: Row }) {
  const overview = asObject(data.overview)
  const usage = asObject(data.usage)
  const total = asNumber(usage.total)
  const success = asNumber(usage.success)
  const failures = asNumber(usage.failure)
  const hasHealthData = Object.values(overview).some(value => asNumber(value) > 0) || total > 0
  const abnormalSignals: Array<[string, unknown]> = [
    ['待复核事件', overview.pendingTriage],
    ['等待患者补充', overview.waitingPatient],
    ['风险标记', overview.redFlag],
    ['Agent 延迟超 SLO (>6000ms)', asNumber(overview.avgAgentLatencyMs) > 6000 ? `${asText(overview.avgAgentLatencyMs)} ms` : 0]
  ].filter(([, value]) => asNumber(value) > 0 || (typeof value === 'string' && value.length > 0)) as Array<[string, unknown]>
  const successRate = total > 0 ? `${Math.round((success / total) * 100)}%` : '暂无'
  const totalTokens = asNumber(usage.tokens, 0)
  const estCostYuan = ((totalTokens / 1000) * 0.002).toFixed(2)
  const gateway = useQuery({ queryKey: ['ops', 'his-gateway'], queryFn: () => api.get<Row>('/ops/his-gateway') })
  const [fhirSample, setFhirSample] = useState<string>('')
  const syncHis = useMutation({
    mutationFn: () => api.post<Row>('/fhir/r4/his-sync'),
    onSuccess: () => { void gateway.refetch() }
  })
  const previewFhirSlot = useMutation({
    mutationFn: () => api.get<Row>('/fhir/r4/Slot'),
    onSuccess: bundle => setFhirSample(JSON.stringify(bundle, null, 2).slice(0, 1400))
  })
  const gwCounts = asObject(gateway.data?.counts)
  return <div className="ops-page ops-page--overview"><div className="kpi-strip grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--line)]"><Metric label="总调用" value={total > 0 ? total.toLocaleString() : '暂无'} note="累计 LLM API 调用次数" /><Metric label="成功率" value={successRate} note={total > 0 ? `成功 ${success} / 失败 ${failures}` : '暂无统计'} /><Metric label="单次模型推理均值" value={usage.avg_ms !== undefined ? `${asText(usage.avg_ms)} ms` : '暂无'} note={asNumber(overview.p95AgentLatencyMs) > 0 ? `全链路 Agent P95 ${asText(overview.p95AgentLatencyMs)} ms` : '单次大模型 API 耗时'} /><Metric label="Token 消耗 / 估算成本" value={totalTokens > 0 ? totalTokens.toLocaleString() : '暂无'} note={totalTokens > 0 ? `估算成本约 ¥${estCostYuan}（按 ¥0.002/1k）` : '上下文与生成消耗'} /></div><div className="ops-health-layout"><Panel className="ops-health-panel"><SectionHeading eyebrow="服务健康" title="服务健康" meta="区分单次 LLM 推理与 ReAct 多轮编排（含工具调用与校验）。" /><div className="ops-health-status"><Activity size={22} /><div><strong>{hasHealthData ? '运行数据已返回' : '当前没有运行记录'}</strong><span>{hasHealthData ? '可继续查看异常信号和执行记录。' : '当前接口没有返回可用于判断健康度的运行数据。'}</span></div><StatusPill value={hasHealthData ? '有运行数据' : '暂无记录'} tone={hasHealthData ? 'positive' : 'warning'} /></div><div className="ops-boundary-list"><div><Bot size={17} /><span><strong>Agent 全链路编排均值</strong><small>{asText(overview.avgAgentLatencyMs, '未提供')} ms（P50 {asText(overview.p50AgentLatencyMs, '0')} / P95 {asText(overview.p95AgentLatencyMs, '0')} ms · SLO &lt; 6000 ms）</small></span></div><div><Wrench size={17} /><span><strong>人工复核积压</strong><small>{asText(overview.pendingTriage, '未提供积压数据')}</small></span></div><div><LockKeyhole size={17} /><span><strong>访问控制</strong><small>由服务端角色权限控制</small></span></div></div></Panel><Panel className="ops-signal-panel"><SectionHeading eyebrow="异常关注" title="需要关注" meta="只显示接口返回的非零运行信号。" />{abnormalSignals.length ? <div className="ops-signal-list">{abnormalSignals.map(([label, value]) => <div className="ops-signal-row" key={label}><span>{label}</span><strong>{asText(value)}</strong><StatusPill value="需关注" tone="warning" /></div>)}</div> : <EmptyState icon={<Clock3 size={18} />} title="当前没有异常记录" description="接口当前没有返回非零异常信号。" />}</Panel></div><Panel className="ops-usage-panel"><SectionHeading eyebrow="模拟对接网关" title="HIS / HL7 FHIR R4 与支付沙箱" meta="模拟对接三甲医院 HIS 排班、FHIR R4 资源与微信/支付宝/医保验签沙箱（非真实医院内网）。" /><QueryState query={gateway} onRetry={() => void gateway.refetch()}><div className="px-6 pb-5 space-y-3 text-xs"><div className="grid grid-cols-1 md:grid-cols-3 gap-3"><div className="p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-sunk)]"><span>FHIR R4 可用 Slot</span><strong className="block text-base mt-0.5 tabular-nums">{asText(gwCounts.active_slots, '0')}</strong></div><div className="p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-sunk)]"><span>FHIR Appointment</span><strong className="block text-base mt-0.5 tabular-nums">{asText(gwCounts.active_appointments, '0')}</strong></div><div className="p-3 rounded-lg border border-[var(--line)] bg-[var(--surface-sunk)]"><span>沙箱网关结算笔数</span><strong className="block text-base mt-0.5 tabular-nums">{asText(gwCounts.sandbox_payments, '0')}</strong></div></div><div className="flex flex-wrap items-center gap-2"><button type="button" className="button button--primary" disabled={syncHis.isPending} onClick={() => syncHis.mutate()}>{syncHis.isPending ? '同步中…' : '触发 HIS/FHIR 同步演练'}</button><button type="button" className="button button--quiet" disabled={previewFhirSlot.isPending} onClick={() => previewFhirSlot.mutate()}>{previewFhirSlot.isPending ? '读取中…' : '预览 FHIR R4 Slot JSON'}</button>{syncHis.isSuccess && <span className="text-[var(--success)]">已同步 Slot {asText(syncHis.data?.syncedSlots)} / Appointment {asText(syncHis.data?.syncedAppointments)}（{asText(syncHis.data?.costMs)} ms）</span>}</div>{fhirSample && <pre className="p-3 rounded-lg bg-[#0f172a] text-[#e2e8f0] text-[11px] overflow-x-auto max-h-48">{fhirSample}</pre>}</div></QueryState></Panel></div>
}

function Runs({ data }: { data: unknown }) {
  const object = asObject(data)
  const runs = asRows(object.runs)
  const toolLogs = asRows(object.toolLogs)
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const activeRunId = selectedRunId ?? (runs.length ? asNumber(runs[0].run_id || runs[0].id, 0) || null : null)
  const evalRun = useMutation({
    mutationFn: () => api.post<Row>('/ops/eval/run'),
    onSuccess: res => toast.success(`Golden Eval 完成：通过率 ${asText(res?.overallPassRate, '0')}%（红旗召回 ${asText(res?.redFlagRecall, '0')}%）`),
    onError: err => toast.error(err instanceof Error ? err.message : 'Golden Eval 执行失败')
  })
  const evalData = asObject(evalRun.data)
  const evalCases = asRows(evalData.cases)
  const activeRunRow = runs.find(r => asNumber(r.run_id || r.id) === activeRunId)
  const activeRunTools = toolLogs.filter(t => asNumber(t.run_id) === activeRunId)
  const activeRunDto: AgentRunDTO | undefined = activeRunRow ? {
    runId: String(activeRunId),
    status: activeRunRow.status === 'FAILED' ? 'FAILED' : 'SUCCESS',
    degraded: activeRunRow.status === 'FAILED',
    departmentName: asText(activeRunRow.department, '待匹配科室'),
    updatedAt: activeRunRow.create_time ? String(activeRunRow.create_time) : new Date().toISOString(),
    steps: activeRunTools.map((t, idx) => ({
      stepIndex: asNumber(t.step_id, idx + 1),
      toolCode: asText(t.tool_code, 'tool_call'),
      inputJson: asText(t.input_json, ''),
      outputJson: preview(t.output_json),
      costMs: asNumber(t.cost_ms, 0),
      failed: t.status === 'FAILED'
    })),
    canRegister: false
  } : undefined
  return <div className="ops-page ops-page--runs space-y-4"><TrendSparkChart runs={runs} /><div className="ops-runs-split"><Panel><SectionHeading eyebrow="执行时间线" title="Agent 执行时间线" meta="点击任意运行记录即可在下方查看实时 Trace 瀑布流。" />{runs.length ? <div className="ops-list ops-run-list">{runs.map(row => { const rid = asNumber(row.run_id || row.id); const isActive = activeRunId === rid; return <button type="button" key={String(rid)} onClick={() => setSelectedRunId(rid)} className={`ops-row ops-row--run w-full text-left transition-all ${isActive ? 'ring-1 ring-[var(--action)] bg-[var(--action-soft)]/50' : 'hover:bg-[var(--surface-sunk)]'}`}><div className="ops-icon"><Bot size={17} /></div><div className="ops-copy"><div className="ops-row-title"><strong>运行 #{asText(rid)}</strong><StatusPill value={runLabel(row.status)} tone={runTone(row.status)} /></div><span>{dateText(row.create_time)} · {asText(row.department, '未匹配科室')} · {asText(row.doctor, '未匹配医生')}</span></div><div className="ops-detail"><span>步骤 {asText(row.steps, '未提供')}</span><span>耗时 {asText(row.cost_ms, '未提供')} ms</span><span className="text-[var(--action)] font-medium">{isActive ? '正在检视 Trace' : '查看 Trace →'}</span></div></button> })}</div> : <EmptyState icon={<Bot size={18} />} title="当前没有记录" description="Agent 执行接口当前没有返回运行记录。" />}</Panel><Panel><SectionHeading eyebrow="工具调用" title="工具调用状态" meta="成功和失败调用均来自工具调用日志。" />{toolLogs.length ? <div className="ops-list ops-tool-list">{toolLogs.map(row => <div className="ops-row ops-row--tool" key={String(row.id)}><div className="ops-icon"><Wrench size={17} /></div><div className="ops-copy"><div className="ops-row-title"><strong>{asText(row.tool_code)}</strong><StatusPill value={toolLabel(row.status)} tone={row.status === 'FAILED' ? 'danger' : 'positive'} /></div><span>{dateText(row.create_time)} · 来源 {asText(row.source)} · 运行 #{asText(row.run_id)}</span></div><div className="ops-detail"><span>步骤 {asText(row.step_id, '未提供')} · 耗时 {asText(row.cost_ms, '未提供')} ms</span><small>{preview(row.output_json)}</small></div></div>)}</div> : <EmptyState icon={<Wrench size={18} />} title="当前没有记录" description="工具调用接口当前没有返回调用日志。" />}</Panel></div><AgentEvidencePanel run={activeRunDto} scope="OPS" /><AgentTraceWaterfall runId={activeRunId} /><Panel><SectionHeading eyebrow="质量门禁" title="Golden Eval 自动化评测集" meta="在独立回滚事务中驱动真实 ReActTriageAgent 验证红旗召回、阴性排除、科室路由、人群边界与防注入（零脏数据写入）。" actions={<button type="button" className="button button--primary" disabled={evalRun.isPending} onClick={() => evalRun.mutate()}>{evalRun.isPending ? '正在评测 16 项基准…' : '运行 Golden Eval 评测'}</button>} />{evalCases.length ? <div className="px-6 pb-6 space-y-4 text-xs"><div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5"><div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]"><span className="text-[var(--subtle)]">综合通过率</span><strong className="block text-base mt-0.5 tabular-nums text-[var(--text)]">{asText(evalData.overallPassRate)}% ({asText(evalData.passedCases)}/{asText(evalData.totalCases)})</strong></div><div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]"><span className="text-[var(--subtle)]">红旗急症召回</span><strong className="block text-base mt-0.5 tabular-nums text-[var(--success)]">{asText(evalData.redFlagRecall)}%</strong></div><div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]"><span className="text-[var(--subtle)]">阴性排除安全</span><strong className="block text-base mt-0.5 tabular-nums text-[var(--text)]">{asText(evalData.negationSafetyRate)}%</strong></div><div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]"><span className="text-[var(--subtle)]">人群/防注入</span><strong className="block text-base mt-0.5 tabular-nums text-[var(--text)]">{asText(evalData.populationGuardrailRate)}% / {asText(evalData.injectionResilienceRate)}%</strong></div><div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]"><span className="text-[var(--subtle)]">平均 / P95 延迟</span><strong className="block text-base mt-0.5 tabular-nums text-[var(--action)]">{asText(evalData.avgLatencyMs)} / {asText(evalData.p95LatencyMs)} ms</strong></div></div><div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">{evalCases.map(c => <div key={String(c.id)} className="p-2.5 rounded-lg border border-[var(--line)] bg-white flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><strong>{asText(c.id)}</strong><StatusPill value={asText(c.category)} tone="neutral" /><span className="text-[var(--text)] truncate">{asText(c.complaint)}</span></div>{Boolean(c.failureReason) && <div className="text-[var(--danger)] mt-0.5">{asText(c.failureReason)}</div>}</div><div className="flex items-center gap-2 shrink-0"><span className="text-[var(--subtle)]">{asText(c.actualDepartmentName)} · {asText(c.latencyMs)} ms</span><StatusPill value={c.passed ? '通过' : '未通过'} tone={c.passed ? 'positive' : 'danger'} /></div></div>)}</div></div> : <EmptyState icon={<Activity size={18} />} title="尚未运行评测" description="点击右上角「运行 Golden Eval 评测」即可对 16 项临床基准用例进行实时压测与门禁校验。" />}</Panel></div>
}

function Audit({ data }: { data: unknown }) {
  const rows = asRows(data)
  return <div className="ops-page ops-page--audit"><Panel><SectionHeading eyebrow="审计轨迹" title="操作审计" meta="不折叠操作者、时间、对象、动作和结果字段。" />{rows.length ? <div className="ops-audit-list">{rows.map((row, index) => <div className="ops-audit-row" key={String(row.id || index)}><div className="ops-audit-field"><span>操作者</span><strong>{asText(row.operator, '未提供')}</strong></div><div className="ops-audit-field"><span>时间</span><strong>{dateText(row.create_time)}</strong></div><div className="ops-audit-field"><span>动作</span><strong>{asText(row.action, '未提供')}</strong></div><div className="ops-audit-field"><span>对象</span><strong>{asText(row.target, '未提供')}</strong></div><div className="ops-audit-result"><span>结果 / 详情</span><p>{asText(row.detail, '未提供详情')}</p></div></div>)}</div> : <EmptyState icon={<FileClock size={18} />} title="当前没有记录" description="操作审计接口当前没有返回审计记录。" />}</Panel></div>
}

function Access({ data, isAdmin }: { data: unknown; isAdmin: boolean }) {
  const rows = asRows(data)
  const doctors = useQuery({ queryKey: ['admin-doctors'], enabled: isAdmin, queryFn: () => api.get<Row[]>('/admin/doctors') })
  const aiModels = useQuery({ queryKey: ['admin-ai-models'], enabled: isAdmin, queryFn: () => api.get<Row[]>('/admin/ai-models') })
  const tools = useQuery({ queryKey: ['admin-tools'], enabled: isAdmin, queryFn: () => api.get<Row[]>('/admin/tools') })
  const revenue = useQuery({
    queryKey: ['admin-revenue'],
    enabled: isAdmin,
    queryFn: () => api.get<Row>('/admin/revenue', {
      period: 'daily',
      start: '2026-01-01',
      end: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
    })
  })
  const [doctorId, setDoctorId] = useState('')
  const [userId, setUserId] = useState('')
  const [toolTestResult, setToolTestResult] = useState('')
  const [modelTestResult, setModelTestResult] = useState('')
  const bind = useMutation({
    mutationFn: () => api.post<Row>('/admin/doctors/bind', { doctorId: Number(doctorId), userId: Number(userId) }),
    onSuccess: () => { toast.success('医生账号绑定成功'); void doctors.refetch(); setDoctorId(''); setUserId('') },
    onError: err => toast.error(err instanceof Error ? err.message : '医生账号绑定失败')
  })
  const toggleTool = useMutation({
    mutationFn: (id: number) => api.post('/admin/tools/toggle', undefined, { id }),
    onSuccess: () => { toast.success('工具启用状态已更新'); void tools.refetch() },
    onError: err => toast.error(err instanceof Error ? err.message : '切换工具状态失败')
  })
  const testTool = useMutation({
    mutationFn: (code: string) => api.post<Row>('/admin/tools/test', { keyword: '呼吸内科' }, { code }),
    onSuccess: res => {
      toast.success('工具联调测试完成')
      setToolTestResult(asText(res?.result, JSON.stringify(res)).slice(0, 320))
    },
    onError: err => toast.error(err instanceof Error ? err.message : '工具联调测试失败')
  })
  const testModel = useMutation({
    mutationFn: (modelRow: Row) => api.post<Row>('/admin/ai-models/test', {
      id: asNumber(modelRow.id),
      base_url: asText(modelRow.base_url, ''),
      model: asText(modelRow.model, ''),
      purpose: asText(modelRow.purpose, 'CHAT')
    }),
    onSuccess: res => {
      const ok = Boolean(res?.ok)
      if (ok) toast.success(`模型连通正常（${asText(res?.ms, '0')} ms）`)
      else toast.error(asText(res?.reply, '模型连通性测试未通过'))
      setModelTestResult(JSON.stringify(res))
    },
    onError: err => toast.error(err instanceof Error ? err.message : '模型连通性测试失败')
  })
  const doctorRows = asRows(doctors.data)
  const doctorAccounts = rows.filter(row => String(row.role).toLowerCase() === 'doctor')
  const rev = asObject(revenue.data)
  return <div className="ops-page ops-page--access space-y-4"><Panel><SectionHeading eyebrow="账号边界" title="账号与访问边界" meta="页面展示账号归属；实际权限仍由服务端角色校验。" />{rows.length ? <div className="ops-account-list">{rows.map((row, index) => <div className="ops-account-row" key={String(row.id || row.username || index)}><div className="ops-icon"><LockKeyhole size={17} /></div><div className="ops-copy"><strong>{asText(row.real_name, asText(row.username, '未命名账号'))}</strong><span>{asText(row.username, '未提供账号')} · 账号编号 {asText(row.id, '未提供')}</span></div><div className="ops-account-role"><StatusPill value={roleLabel(row.role)} tone="neutral" /><small>登记于 {dateText(row.create_time)}</small></div></div>)}</div> : <EmptyState icon={<LockKeyhole size={18} />} title="当前没有记录" description="账号接口当前没有返回访问记录。" />}</Panel>{isAdmin && <><Panel className="access-binding-panel"><SectionHeading eyebrow="医生绑定" title="绑定医生账号" meta="仅系统管理员可变更一对一归属。" /><div className="access-binding-form"><label className="input-field"><span>医生档案</span><select value={doctorId} onChange={event => setDoctorId(event.target.value)} disabled={doctors.isLoading || bind.isPending}><option value="">请选择医生档案</option>{doctorRows.map(row => <option key={String(row.id)} value={String(row.id)}>{asText(row.name)} · {asText(row.title, '未提供职称')} · {row.user_id ? `已绑定账号 #${asText(row.user_id)}` : '未绑定账号'}</option>)}</select></label><label className="input-field"><span>医生账号</span><select value={userId} onChange={event => setUserId(event.target.value)} disabled={bind.isPending}><option value="">请选择医生账号</option>{doctorAccounts.map(row => <option key={String(row.id)} value={String(row.id)}>{asText(row.username)} · {asText(row.real_name)}</option>)}</select></label><button type="button" className="button button--primary" disabled={!doctorId || !userId || bind.isPending} onClick={() => bind.mutate()}>{bind.isPending ? '绑定中' : '确认绑定'}</button></div>{bind.isError && <div className="action-error" role="alert">{bind.error instanceof Error ? bind.error.message : '绑定未完成，请检查归属后重试。'}</div>}{bind.isSuccess && <div className="notice notice--success" role="status">医生账号绑定已保存，重新登录后即可进入接诊队列。</div>}</Panel><div className="ops-runs-split"><Panel><SectionHeading eyebrow="AI 模型与财务" title="模型配置与营收对账" meta="系统管理员专属后台能力（/admin/ai-models & /admin/revenue）。" /><QueryState query={aiModels} onRetry={() => void aiModels.refetch()}><div className="px-6 pb-5 space-y-3 text-xs"><div className="grid grid-cols-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] divide-x divide-[var(--line)] overflow-hidden"><div className="p-2.5"><span>累计收款</span><strong className="block text-sm mt-0.5 tabular-nums">¥{asText(rev.paid, '0.00')}</strong></div><div className="p-2.5"><span>累计退费</span><strong className="block text-sm mt-0.5 tabular-nums">¥{asText(rev.refunded, '0.00')}</strong></div><div className="p-2.5"><span>净营收</span><strong className="block text-sm mt-0.5 text-[var(--success)] tabular-nums">¥{asText(rev.net, '0.00')}</strong></div></div><div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">{asRows(aiModels.data).map(m => <div key={String(m.id)} className="py-2.5 flex items-center justify-between gap-2"><div><strong>{asText(m.name)}</strong><div className="text-[var(--subtle)]">{asText(m.provider)} · {asText(m.model, asText(m.model_name))}</div></div><button type="button" className="button button--quiet" disabled={testModel.isPending} onClick={() => testModel.mutate(m)}>连通性测试</button></div>)}</div>{modelTestResult && <div className="p-2 rounded bg-[var(--surface-sunk)] border border-[var(--line)] text-[11px] break-all">{modelTestResult}</div>}</div></QueryState></Panel><Panel><SectionHeading eyebrow="MCP 工具中心" title="Agent 工具开关与测试" meta="控制 ReAct Agent 可调用的只读工具集。" /><QueryState query={tools} onRetry={() => void tools.refetch()}>{toolTestResult && <div className="px-6 pb-2"><pre className="p-2 rounded bg-[#0f172a] text-[#e2e8f0] text-[11px] overflow-x-auto max-h-32">{toolTestResult}</pre></div>}<div className="px-6 pb-5 divide-y divide-[var(--line)] text-xs max-h-80 overflow-y-auto">{asRows(tools.data).map(t => { const toolCode = asText(t.tool_code, asText(t.code, '')); return <div key={String(t.id)} className="py-2.5 flex items-center justify-between gap-2"><div><strong>{toolCode || '—'}</strong><div className="text-[var(--subtle)]">{asText(t.name)}</div></div><div className="flex items-center gap-1.5"><button type="button" className="button button--quiet" disabled={testTool.isPending || !toolCode} onClick={() => testTool.mutate(toolCode)}>测试</button><button type="button" className="button button--quiet" disabled={toggleTool.isPending} onClick={() => toggleTool.mutate(asNumber(t.id))}>{asNumber(t.enabled, 1) === 1 ? '已启用' : '已停用'}</button></div></div> })}</div></QueryState></Panel></div></>}</div>
}
