import { asArray, asNumber, asText } from '../../lib/types'
import { relationLabel } from '../../console/labels'
import { Badge, ErrorState, Panel, PanelHeader } from '../../components/ui/primitives'

export interface PatientProfilesTabProps {
  profilesData: unknown
  isError: boolean
  onRetry: () => void
}

export function PatientProfilesTab({ profilesData, isError, onRetry }: PatientProfilesTabProps) {
  return (
    <Panel>
      <PanelHeader title="家庭成员档案管理" />
      {isError ? (
        <div className="p-4">
          <ErrorState title="家庭成员档案加载失败" onRetry={onRetry} />
        </div>
      ) : (
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          {asArray(profilesData).map(p => {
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
  )
}
