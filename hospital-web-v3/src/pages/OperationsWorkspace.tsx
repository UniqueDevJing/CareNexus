import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Activity, Bot, Clock3, FileClock, LockKeyhole, Wrench } from 'lucide-react'
import { api } from '../lib/api'
import { asNumber, asObject, asRows, asText, dateText, type Row } from '../lib/types'
import { EmptyState, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type OpsMode = 'overview' | 'runs' | 'audit' | 'access'

const copy: Record<OpsMode, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: 'PLATFORM HEALTH', title: '运行概览', description: '只看服务健康、Agent 运行信号、失败和延迟，不混入临床治理内容。' },
  runs: { eyebrow: 'AGENT OBSERVABILITY', title: 'Agent 执行', description: '按运行记录和工具调用时间线定位失败、异常和慢步骤。' },
  audit: { eyebrow: 'OPERATION AUDIT', title: '操作审计', description: '保留操作者、时间、对象、动作和结果，支持事后回放。' },
  access: { eyebrow: 'ACCESS BOUNDARY', title: '访问边界', description: '查看账号归属和角色边界；权限以服务端角色控制为准。' }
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
  const query = useQuery({ queryKey: ['ops', mode], queryFn: () => api.get<unknown>(`/ops/${mode}`) })
  const pageCopy = copy[mode]
  return <div className="page-stack"><PageHeader eyebrow={pageCopy.eyebrow} title={pageCopy.title} description={pageCopy.description} /><QueryState query={query} onRetry={() => query.refetch()}>{mode === 'overview' ? <Overview data={asObject(query.data)} /> : mode === 'runs' ? <Runs data={query.data} /> : mode === 'audit' ? <Audit data={query.data} /> : <Access data={query.data} isAdmin={isAdmin} />}</QueryState></div>
}

function Overview({ data }: { data: Row }) {
  const overview = asObject(data.overview)
  const usage = asObject(data.usage)
  const total = asNumber(usage.total)
  const success = asNumber(usage.success)
  const failures = asNumber(usage.failures, total > 0 ? Math.max(0, total - success) : 0)
  const hasHealthData = Object.values(overview).some(value => asNumber(value) > 0) || total > 0
  const abnormalSignals: Array<[string, unknown]> = [
    ['待复核事件', overview.pendingTriage],
    ['等待患者补充', overview.waitingPatient],
    ['风险标记', overview.redFlag],
    ['平均 Agent 延迟', overview.avgAgentLatencyMs]
  ].filter(([, value]) => asNumber(value) > 0) as Array<[string, unknown]>
  return <div className="ops-page ops-page--overview"><div className="ops-health-layout"><Panel className="ops-health-panel"><SectionHeading eyebrow="SERVICE HEALTH" title="服务健康" meta="健康状态只根据当前接口返回的数据判断。" /><div className="ops-health-status"><Activity size={22} /><div><strong>{hasHealthData ? '运行数据已返回' : '当前没有运行记录'}</strong><span>{hasHealthData ? '可继续查看异常信号和执行记录。' : '当前接口没有返回可用于判断健康度的运行数据。'}</span></div><StatusPill value={hasHealthData ? '有运行数据' : '暂无记录'} tone={hasHealthData ? 'positive' : 'warning'} /></div><div className="ops-boundary-list"><div><Bot size={17} /><span><strong>Agent 执行</strong><small>{asText(overview.avgAgentLatencyMs, '未提供延迟数据')} {overview.avgAgentLatencyMs !== undefined ? 'ms 平均耗时' : ''}</small></span></div><div><Wrench size={17} /><span><strong>人工复核积压</strong><small>{asText(overview.pendingTriage, '未提供积压数据')}</small></span></div><div><LockKeyhole size={17} /><span><strong>访问控制</strong><small>由服务端角色权限控制</small></span></div></div></Panel><Panel className="ops-signal-panel"><SectionHeading eyebrow="ATTENTION" title="需要关注" meta="只显示接口返回的非零运行信号。" />{abnormalSignals.length ? <div className="ops-signal-list">{abnormalSignals.map(([label, value]) => <div className="ops-signal-row" key={label}><span>{label}</span><strong>{asText(value)}</strong><StatusPill value="需关注" tone="warning" /></div>)}</div> : <EmptyState icon={<Clock3 size={18} />} title="当前没有异常记录" description="接口当前没有返回非零异常信号。" />}</Panel></div><Panel className="ops-usage-panel"><SectionHeading eyebrow="MODEL USAGE" title="模型调用概况" meta="只在存在真实调用记录时展示统计。" />{total > 0 ? <div className="ops-usage-grid"><div><span>总调用</span><strong>{total}</strong></div><div><span>成功</span><strong>{success}</strong></div><div><span>失败</span><strong>{failures}</strong></div><div><span>平均延迟</span><strong>{asText(usage.avg_ms)} ms</strong></div><div><span>Token</span><strong>{asText(usage.tokens)}</strong></div></div> : <EmptyState title="当前没有记录" description="接口当前没有返回模型调用记录。" />}</Panel></div>
}

function Runs({ data }: { data: unknown }) {
  const object = asObject(data)
  const runs = asRows(object.runs)
  const toolLogs = asRows(object.toolLogs)
  return <div className="ops-page ops-page--runs"><Panel><SectionHeading eyebrow="RUN TIMELINE" title="Agent 执行时间线" meta="按真实运行时间、步骤数和耗时展示。" />{runs.length ? <div className="ops-list ops-run-list">{runs.map(row => <div className="ops-row ops-row--run" key={String(row.run_id || row.id)}><div className="ops-icon"><Bot size={17} /></div><div className="ops-copy"><div className="ops-row-title"><strong>运行 #{asText(row.run_id || row.id)}</strong><StatusPill value={runLabel(row.status)} tone={runTone(row.status)} /></div><span>{dateText(row.create_time)} · {asText(row.department, '未匹配科室')} · {asText(row.doctor, '未匹配医生')}</span></div><div className="ops-detail"><span>步骤 {asText(row.steps, '未提供')}</span><span>耗时 {asText(row.cost_ms, '未提供')} ms</span><span>{row.red_flag ? '命中风险标记' : '未命中风险标记'}</span></div></div>)}</div> : <EmptyState icon={<Bot size={18} />} title="当前没有记录" description="Agent 执行接口当前没有返回运行记录。" />}</Panel><Panel><SectionHeading eyebrow="TOOL CALLS" title="工具调用状态" meta="成功和失败调用均来自工具调用日志。" />{toolLogs.length ? <div className="ops-list ops-tool-list">{toolLogs.map(row => <div className="ops-row ops-row--tool" key={String(row.id)}><div className="ops-icon"><Wrench size={17} /></div><div className="ops-copy"><div className="ops-row-title"><strong>{asText(row.tool_code)}</strong><StatusPill value={toolLabel(row.status)} tone={row.status === 'FAILED' ? 'danger' : 'positive'} /></div><span>{dateText(row.create_time)} · 来源 {asText(row.source)} · 运行 #{asText(row.run_id)}</span></div><div className="ops-detail"><span>步骤 {asText(row.step_id, '未提供')} · 耗时 {asText(row.cost_ms, '未提供')} ms</span><small>{preview(row.output_json)}</small></div></div>)}</div> : <EmptyState icon={<Wrench size={18} />} title="当前没有记录" description="工具调用接口当前没有返回调用日志。" />}</Panel></div>
}

function Audit({ data }: { data: unknown }) {
  const rows = asRows(data)
  return <div className="ops-page ops-page--audit"><Panel><SectionHeading eyebrow="AUDIT TRAIL" title="操作审计" meta="不折叠操作者、时间、对象、动作和结果字段。" />{rows.length ? <div className="ops-audit-list">{rows.map((row, index) => <div className="ops-audit-row" key={String(row.id || index)}><div className="ops-audit-field"><span>操作者</span><strong>{asText(row.operator, '未提供')}</strong></div><div className="ops-audit-field"><span>时间</span><strong>{dateText(row.create_time)}</strong></div><div className="ops-audit-field"><span>动作</span><strong>{asText(row.action, '未提供')}</strong></div><div className="ops-audit-field"><span>对象</span><strong>{asText(row.target, '未提供')}</strong></div><div className="ops-audit-result"><span>结果 / 详情</span><p>{asText(row.detail, '未提供详情')}</p></div></div>)}</div> : <EmptyState icon={<FileClock size={18} />} title="当前没有记录" description="操作审计接口当前没有返回审计记录。" />}</Panel></div>
}

function Access({ data, isAdmin }: { data: unknown; isAdmin: boolean }) {
  const accessRows = asRows(data)
  const accounts = useQuery({ queryKey: ['ops-accounts'], queryFn: () => api.get<Row[]>('/ops/accounts') })
  const rows = asRows(accounts.data)
  const doctors = useQuery({ queryKey: ['admin-doctors'], enabled: isAdmin, queryFn: () => api.get<Row[]>('/admin/doctors') })
  const [doctorId, setDoctorId] = useState('')
  const [userId, setUserId] = useState('')
  const bind = useMutation({ mutationFn: () => api.post<Row>('/admin/doctors/bind', { doctorId: Number(doctorId), userId: Number(userId) }), onSuccess: () => { void doctors.refetch(); setDoctorId(''); setUserId('') } })
  const doctorRows = asRows(doctors.data)
  const doctorAccounts = rows.filter(row => String(row.role).toLowerCase() === 'doctor')
  return <div className="ops-page ops-page--access"><Panel><SectionHeading eyebrow="ACCOUNT BOUNDARY" title="账号与访问边界" meta="账号归属与真实访问记录分开展示；权限仍由服务端角色校验。" />{rows.length ? <div className="ops-account-list">{rows.map((row, index) => <div className="ops-account-row" key={String(row.id || row.username || index)}><div className="ops-icon"><LockKeyhole size={17} /></div><div className="ops-copy"><strong>{asText(row.real_name, asText(row.username, '未命名账号'))}</strong><span>{asText(row.username, '未提供账号')} · 账号编号 {asText(row.id, '未提供')}</span></div><div className="ops-account-role"><StatusPill value={roleLabel(row.role)} tone="neutral" /><small>登记于 {dateText(row.create_time)}</small></div></div>)}</div> : <EmptyState icon={<LockKeyhole size={18} />} title="当前没有账号" description="账号接口当前没有返回账号记录。" />}</Panel><Panel><SectionHeading eyebrow="ACCESS EVENTS" title="访问事件" meta="仅展示服务端 operation_audit 中与登录、读取或访问边界有关的事件。" />{accessRows.length ? <div className="ops-audit-list">{accessRows.map((row, index) => <div className="ops-audit-row" key={String(row.id || index)}><div className="ops-audit-field"><span>操作者</span><strong>{asText(row.operator)}</strong></div><div className="ops-audit-field"><span>时间</span><strong>{dateText(row.create_time)}</strong></div><div className="ops-audit-field"><span>动作</span><strong>{asText(row.action)}</strong></div><div className="ops-audit-result"><span>对象 / 详情</span><p>{asText(row.target)} · {asText(row.detail)}</p></div></div>)}</div> : <EmptyState icon={<FileClock size={18} />} title="当前没有访问事件" description="服务端尚未记录登录或访问边界事件。" />}</Panel>{isAdmin && <Panel className="access-binding-panel"><SectionHeading eyebrow="DOCTOR BINDING" title="绑定医生账号" meta="仅系统管理员可变更一对一归属。" /><div className="access-binding-form"><label className="input-field"><span>医生档案</span><select value={doctorId} onChange={event => setDoctorId(event.target.value)} disabled={doctors.isLoading || bind.isPending}><option value="">请选择医生档案</option>{doctorRows.map(row => <option key={String(row.id)} value={String(row.id)}>{asText(row.name)} · {asText(row.title, '未提供职称')} · {row.user_id ? `已绑定账号 #${asText(row.user_id)}` : '未绑定账号'}</option>)}</select></label><label className="input-field"><span>医生账号</span><select value={userId} onChange={event => setUserId(event.target.value)} disabled={bind.isPending}><option value="">请选择医生账号</option>{doctorAccounts.map(row => <option key={String(row.id)} value={String(row.id)}>{asText(row.username)} · {asText(row.real_name)}</option>)}</select></label><button type="button" className="button button--primary" disabled={!doctorId || !userId || bind.isPending} onClick={() => bind.mutate()}>{bind.isPending ? '绑定中' : '确认绑定'}</button></div>{bind.isError && <div className="action-error" role="alert">{bind.error instanceof Error ? bind.error.message : '绑定未完成，请检查归属后重试。'}</div>}{bind.isSuccess && <div className="notice notice--success" role="status">医生账号绑定已保存，重新登录后即可进入接诊队列。</div>}</Panel>}</div>
}
