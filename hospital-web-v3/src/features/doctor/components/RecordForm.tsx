import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ClipboardList } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../../../lib/api'
import { asNumber, asText } from '../../../lib/types'
import { Button, TextArea, TextField } from '../../../ui'

/** 建议草稿只填检查与处理，不写诊断——诊断必须由医生本人确认。 */
const TEMPLATES = [
  { label: '消化溃疡', exam: '建议完善 C13 呼气试验及电子胃镜检查', tx: '抑酸护胃对症治疗，清淡规律饮食，2 周后复诊' },
  { label: '上感发热', exam: '查血常规 + CRP，排除下呼吸道感染', tx: '多饮水注意休息，对症退热止咳，症状加重随时复诊' },
  { label: '急性胃肠炎', exam: '查大便常规 + 电解质，评估脱水情况', tx: '口服补液盐防脱水，清淡流食，必要时复诊' }
]

type Props = { selected: Record<string, unknown> | null; isLocked: boolean; onNotice: (v: string) => void }

export function RecordForm({ selected, isLocked, onNotice }: Props) {
  const client = useQueryClient()
  const [chief, setChief] = useState('')
  const [illness, setIllness] = useState('')
  const [exam, setExam] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [treatment, setTreatment] = useState('')

  // 切换患者时重新载入草稿
  const [loadedId, setLoadedId] = useState<number | null>(null)
  const regId = asNumber(selected?.registration_id, 0)
  if (selected && loadedId !== regId) {
    setLoadedId(regId)
    setChief(asText(selected.chief_complaint, ''))
    setIllness(asText(selected.present_illness, '') || asText(selected.present_illness_draft, ''))
    setExam(asText(selected.assistant_exam, ''))
    setDiagnosis(asText(selected.diagnosis, ''))
    setTreatment(asText(selected.treatment, ''))
  }

  const save = useMutation({
    mutationFn: () => api.post('/doctor/record/save', {
      id: selected?.record_id || undefined,
      registration_id: regId,
      patient_id: selected?.patient_id,
      chief_complaint: chief.trim(),
      present_illness: illness.trim(),
      past_history: asText(selected?.past_history, ''),
      allergy_history: asText(selected?.allergic_history, ''),
      assistant_exam: exam.trim(),
      diagnosis: diagnosis.trim(),
      treatment: treatment.trim()
    }),
    onSuccess: () => {
      onNotice('病历草稿已保存。')
      toast.success('病历草稿已保存')
      void client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    },
    onError: err => toast.error((err as Error).message)
  })

  const finish = useMutation({
    mutationFn: () => api.post('/doctor/registration/done', undefined, { registrationId: regId }),
    onSuccess: () => {
      onNotice('病历已提交并完成本次接诊。')
      toast.success('病历已锁定归档')
      void client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    },
    onError: err => toast.error((err as Error).message)
  })

  if (!selected) {
    return <div className="v3-panel v3-col-action p-8 text-center text-sm text-muted">请先从左侧队列选择一位患者。</div>
  }

  return (
    <section className="v3-panel v3-col-action" aria-label="临床操作">
      <div className="v3-panel__head flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold m-0 flex items-center gap-2">
          <ClipboardList size={16} aria-hidden />
          结构化病历
        </h2>
        <span className={`v3-pill ${isLocked ? 'v3-pill--positive' : 'v3-pill--warning'}`}>
          <i aria-hidden />
          {isLocked ? '已签名锁定' : '草稿'}
        </span>
      </div>
      <div className="v3-panel__body flex flex-col gap-3">
        {!isLocked && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-subtle">快捷模板：</span>
            {TEMPLATES.map(t => (
              <Button
                key={t.label}
                size="sm"
                onClick={() => {
                  if (!exam.trim()) setExam(t.exam)
                  if (!treatment.trim()) setTreatment(t.tx)
                  toast.info(`已填入「${t.label}」建议草稿，诊断仍需医生确认`)
                }}
              >
                + {t.label}
              </Button>
            ))}
          </div>
        )}

        <TextField label="① 主诉" disabled={isLocked} value={chief} onChange={e => setChief(e.target.value)} />
        <TextArea label="② 现病史" rows={3} disabled={isLocked} value={illness} onChange={e => setIllness(e.target.value)} />
        <TextArea label="⑤ 辅助检查" rows={2} disabled={isLocked} value={exam} onChange={e => setExam(e.target.value)} />
        <TextField
          label="⑥ 临床诊断"
          disabled={isLocked}
          value={diagnosis}
          onChange={e => setDiagnosis(e.target.value)}
          hint="AI 建议不自动填入此处，需医生确认后填写"
          placeholder="请填写明确诊断或待查方向"
        />
        <TextArea label="⑦ 处理意见" rows={3} disabled={isLocked} value={treatment} onChange={e => setTreatment(e.target.value)} />

        {(save.isError || finish.isError) && (
          <div role="alert" className="rounded-sm bg-danger-soft text-danger text-xs p-2.5 v3-wrap">
            {((save.error || finish.error) as Error)?.message || '操作未完成'}
          </div>
        )}

        {!isLocked && (
          <div className="flex flex-wrap justify-end gap-2 mt-2">
            <Button onClick={() => window.print()}>打印病历</Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? '保存中…' : '保存草稿'}
            </Button>
            <Button variant="primary" disabled={finish.isPending} onClick={() => finish.mutate()}>
              <Check size={15} aria-hidden />
              {finish.isPending ? '提交中…' : '提交病历并结诊'}
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
