import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, Bot, FileClock, LockKeyhole, Wrench } from 'lucide-react'
import { api } from '../lib/api'
import { asObject, asRows, asText, type Row } from '../lib/types'
import { EmptyState, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type OpsMode = 'overview' | 'runs' | 'audit' | 'access'

export function OperationsWorkspace({ mode }: { mode: OpsMode }) {
  const query = useQuery({ queryKey: ['ops', mode], queryFn: () => api.get<unknown>(`/ops/${mode}`) })
  const config = {
    overview: ['', '运行概览', ''],
    runs: ['', 'Agent 执行', ''],
    audit: ['', '操作审计', ''],
    access: ['', '访问边界', '']
  }[mode]
  return <div className="page-stack"><PageHeader eyebrow={config[0]} title={config[1]} description={config[2]} /><QueryState query={query} onRetry={() => query.refetch()}>{mode === 'overview' ? <Overview data={asObject(query.data)} /> : <ListBoard mode={mode} data={query.data} />}</QueryState></div>
}

function Overview({ data }: { data: Row }) {
  const overview = asObject(data.overview); const usage = asObject(data.usage)
  return <><div className="metric-grid">{[...Object.entries(overview), ...Object.entries(usage)].slice(0, 10).map(([key, value], index) => <Metric key={`${key}-${index}`} label={key} value={asText(value)} tone={index === 0 ? 'positive' : 'neutral'} />)}</div><div className="ops-overview-grid"><Panel><SectionHeading eyebrow="" title="系统边界" /><div className="boundary-list"><div><Activity size={17} /><span><strong>服务健康</strong></span><StatusPill value="观察中" tone="positive" /></div><div><Bot size={17} /><span><strong>Agent 执行</strong></span><StatusPill value="可追踪" tone="positive" /></div><div><LockKeyhole size={17} /><span><strong>访问控制</strong></span><StatusPill value="受控" tone="positive" /></div></div></Panel></div></>
}

function ListBoard({ mode, data }: { mode: Exclude<OpsMode, 'overview'>; data: unknown }) {
  const object = asObject(data)
  const list = useMemo(() => Array.isArray(data) ? asRows(data) : asRows(object.runs || object.toolLogs || object.access || object.audit), [data, object])
  const title = mode === 'runs' ? '最近执行' : mode === 'audit' ? '操作审计' : '账号与能力'
  const icon = mode === 'runs' ? <Wrench size={18} /> : mode === 'audit' ? <FileClock size={18} /> : <LockKeyhole size={18} />
  return <Panel><SectionHeading eyebrow={mode.toUpperCase()} title={title} meta="按后端返回的真实记录展示。" />{list.length ? <div className="ops-list">{list.map((row, index) => <div className="ops-row" key={String(row.id || row.run_id || row.username || index)}><div className="ops-icon">{icon}</div><div><strong>{asText(row.action || row.title || row.username || row.run_id, '未命名记录')}</strong><span>{asText(row.operator || row.status || row.create_time || row.role, '未提供状态')}</span></div><div className="ops-detail">{asText(row.detail || row.model || row.tool_code || row.capabilities, '—')}</div><StatusPill value={asText(row.status || row.role, '记录')} tone="neutral" /></div>)}</div> : <EmptyState icon={icon} title="暂无记录" description="当前接口没有返回可展示的数据。" />}</Panel>
}
