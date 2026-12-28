import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel, PanelHeader } from '../../components/ui/primitives'

export interface ToolLatencyDatum {
  name: string
  ms: number
}

export function DoctorToolLatencyPanel({ data }: { data: ToolLatencyDatum[] }) {
  if (data.length === 0) return null
  return (
    <Panel>
      <PanelHeader title="工具调用耗时分布（ms）" />
      <div
        className="h-44 p-3"
        role="img"
        aria-label={`工具调用耗时分布柱状图，共 ${data.length} 个步骤：${data.map(d => `${d.name} ${d.ms} 毫秒`).join('，')}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} width={35} />
            <Tooltip />
            <Bar dataKey="ms" fill="var(--agent)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  )
}
