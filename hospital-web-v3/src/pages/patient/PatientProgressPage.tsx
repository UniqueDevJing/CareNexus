import { useState } from 'react'
import { toast } from 'sonner'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowUpRight, Check, Clock3, FileText, ShieldAlert, WalletCards } from 'lucide-react'
import { api } from '../../lib/api'
import { useFamilyStore } from '../../app/familyStore'
import { asNumber, asRows, asText, dateText, humanStatus, periodText, registrationStatus, type Row } from '../../lib/types'
import { EmptyState, KeyValue, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../../components/Primitives'
import { PaymentCountdown } from '../../components/PaymentCountdown'
import { errorText } from './patientHelpers'

function eventDetailText(payloadJson: unknown) {
  const raw = asText(payloadJson, '')
  if (!raw) return ''
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown }
    if (parsed && typeof parsed.detail === 'string') return parsed.detail
  } catch {
    // 非 JSON 时直接回退展示原文
  }
  return raw
}

export function PatientProgress() {
  const client = useQueryClient()
  const activePatientId = useFamilyStore(state => state.activePatientId)
  const patientParam = activePatientId ? { patientId: activePatientId } : undefined
  const episode = useQuery({ queryKey: ['patient-episode', activePatientId], queryFn: () => api.get<Row>('/patient/episode/current', patientParam) })
  const registrations = useQuery({ queryKey: ['patient-registrations', activePatientId], queryFn: () => api.get<Row[]>('/patient/registrations', patientParam), refetchInterval: 15000, refetchIntervalInBackground: false })
  const records = useQuery({ queryKey: ['patient-records', activePatientId], queryFn: () => api.get<Row[]>('/patient/records', patientParam) })
  const exams = useQuery({ queryKey: ['patient-exams', activePatientId], queryFn: () => api.get<Row[]>('/patient/exam-orders', patientParam), refetchInterval: 30000, refetchIntervalInBackground: false })
  const prescriptions = useQuery({ queryKey: ['patient-prescriptions', activePatientId], queryFn: () => api.get<Row[]>('/patient/prescriptions', patientParam), refetchInterval: 30000, refetchIntervalInBackground: false })
  const bills = useQuery({ queryKey: ['patient-bills', activePatientId], queryFn: () => api.get<Row[]>('/patient/payment/bills', patientParam), refetchInterval: 15000, refetchIntervalInBackground: false })
  const balance = useQuery({ queryKey: ['patient-balance', activePatientId], queryFn: () => api.get<Row>('/patient/payment/balance', patientParam) })
  const episodeId = asNumber(episode.data?.id, 0) || null
  const timeline = useQuery({ queryKey: ['patient-timeline', episodeId, activePatientId], enabled: Boolean(episodeId), queryFn: () => api.get<Row>('/patient/episode/timeline', { episodeId, ...(patientParam || {}) }), refetchInterval: 15000, refetchIntervalInBackground: false })
  const [expandedRecord, setExpandedRecord] = useState<number | null>(null)
  const [rechargeAmount, setRechargeAmount] = useState('')
  const [followUpNote, setFollowUpNote] = useState('')
  const recordDetail = useQuery({ queryKey: ['patient-record-detail', expandedRecord], enabled: Boolean(expandedRecord), queryFn: () => api.get<Row>('/patient/record/detail', { recordId: expandedRecord }) })

  const events = asRows(timeline.data?.timeline || timeline.data?.events)
  const nextTasks = asRows(episode.data?.next_tasks)
  const registrationsRows = asRows(registrations.data)
  const recordRows = asRows(records.data)
  const examRows = asRows(exams.data)
  const prescriptionRows = asRows(prescriptions.data)
  const billRows = asRows(bills.data)

  const payBill = useMutation({
    mutationFn: (billId: number) => api.post<Row>('/patient/payment/pay', { billId, channel: 'BALANCE', patientId: activePatientId || undefined }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['patient-bills'] })
      client.invalidateQueries({ queryKey: ['patient-balance'] })
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
      client.invalidateQueries({ queryKey: ['patient-timeline'] })
    }
  })

  const sandboxPay = useMutation({
    mutationFn: async ({ billId, channel }: { billId: number; channel: 'WECHAT' | 'ALIPAY' | 'MEDICAL_INSURANCE' }) => {
      const order = await api.post<Row>('/patient/payment/sandbox/create', {
        billId,
        channel,
        patientId: activePatientId || undefined
      })
      const detail = await api.post<Row>('/patient/payment/sandbox/notify', {
        billId,
        channel,
        tradeNo: order.tradeNo,
        signature: order.signature,
        patientId: activePatientId || undefined
      })
      return { order, detail, channel }
    },
    onSuccess: ({ order, channel }) => {
      const label = channel === 'MEDICAL_INSURANCE'
        ? `医保模拟结算成功（统筹 ¥${asText(order.insuranceFundAmount, '0.00')} + 自付 ¥${asText(order.selfPayAmount, '0.00')}）`
        : `${channel === 'WECHAT' ? '微信沙箱' : '支付宝沙箱'}验签支付成功（流水 ${asText(order.tradeNo)}）`
      toast.success(label)
      client.invalidateQueries({ queryKey: ['patient-bills'] })
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
      client.invalidateQueries({ queryKey: ['patient-timeline'] })
      client.invalidateQueries({ queryKey: ['patient-history'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
    },
    onError: err => toast.error(errorText(err, '沙箱支付未完成'))
  })

  const checkIn = useMutation({
    mutationFn: (registrationId: number) => api.post<Row>('/patient/registration/check-in', undefined, { registrationId }),
    onSuccess: () => {
      toast.success('到院签到成功')
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-timeline'] })
    }
  })

  const cancelRegistration = useMutation({
    mutationFn: (registrationId: number) => api.post<Row>('/patient/registration/cancel', undefined, { registrationId }),
    onSuccess: () => {
      toast.success('预约已取消，号源已释放')
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
      client.invalidateQueries({ queryKey: ['patient-bills'] })
      client.invalidateQueries({ queryKey: ['patient-balance'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-timeline'] })
    },
    onError: err => toast.error(errorText(err, '取消预约失败'))
  })

  const recharge = useMutation({
    mutationFn: () => api.post<Row>('/patient/payment/recharge', { amount: rechargeAmount.trim(), patientId: activePatientId || undefined }),
    onSuccess: () => {
      setRechargeAmount('')
      client.invalidateQueries({ queryKey: ['patient-balance'] })
    }
  })

  const submitFollowUp = useMutation({
    mutationFn: (outcome: 'RECOVERED' | 'IMPROVING' | 'WORSENED') => api.post<Row>('/patient/episode/follow-up', {
      episodeId,
      patientId: activePatientId || undefined,
      outcome,
      note: followUpNote.trim()
    }),
    onSuccess: () => {
      setFollowUpNote('')
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-timeline'] })
    }
  })

  const canFollowUp = Boolean(episodeId) && ['COMPLETED', 'FOLLOW_UP'].includes(asText(episode.data?.status))

  const activeRegsCount = registrationsRows.filter(row => !['EXPIRED', 'CANCEL', 'CANCELLED', 'DONE'].includes(registrationStatus(row))).length
  const historyRegsCount = registrationsRows.length - activeRegsCount

  return (
    <div className="page-stack patient-progress-page">
      <PageHeader eyebrow="就医记录" title="就医进展" description="挂号、缴费、到院签到、检查处方与电子病历汇集在一条可回看的健康记录中。" />

      {/* 状态行动英雄卡 */}
      <div className="mb-5 p-5 rounded-2xl bg-gradient-to-r from-[#112a27] to-[var(--action)] text-white flex flex-wrap items-center justify-between gap-4 shadow-md">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-[var(--brand-on-dark-2)]">当前就诊进度 · 事件 #{asText(episode.data?.id)}</span>
          <h2 className="text-xl font-semibold mt-1">{humanStatus(episode.data?.status)}</h2>
          <p className="text-xs text-[var(--brand-on-dark-2)] mt-1">
            {nextTasks[0] ? asText(nextTasks[0].detail) : '您的就诊记录与状态节点已实时同步到下方健康档案中。'}
          </p>
        </div>
        <Link className="px-4 py-2 rounded-full bg-white text-[#0B5D66] text-xs font-semibold hover:bg-[#F8FAFC] transition-colors shadow-xs" to="/patient/case">
          返回智能导诊
        </Link>
      </div>

      <div className="metric-row">
        <div className="event-summary">
          <span>当前就医事件</span>
          <strong>{humanStatus(episode.data?.status)}</strong>
          <small>事件编号 {asText(episode.data?.id)}</small>
        </div>
        <Metric label="时间节点" value={events.length} tone="positive" />
        <Metric label="当前有效预约" value={activeRegsCount} note={historyRegsCount > 0 ? `历史累计 ${historyRegsCount} 条已完结/过期` : '暂无历史记录'} />
        <Metric label="临床资料" value={recordRows.length + examRows.length + prescriptionRows.length} />
      </div>

      {/* 诊中/诊后主动待办提醒卡（报告出齐回诊、3天随访、复诊提醒） */}
      {nextTasks.length > 0 && (
        <div className="mb-5 flex flex-col gap-2.5">
          {nextTasks.map(task => (
            <div
              key={String(task.id)}
              className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                task.priority === 'URGENT'
                  ? 'bg-[#fef2f1] border-[var(--danger)]/30 text-[var(--danger)]'
                  : task.priority === 'HIGH'
                    ? 'bg-[#fef5e7]/80 border-[#9a4a06]/30 text-[#9a4a06]'
                    : 'bg-[#e5f1f2]/60 border-[var(--action)]/25 text-[#0b474d]'
              }`}
            >
              <div>
                <strong className="text-sm font-semibold block">{asText(task.title)}</strong>
                <p className="text-xs mt-1 opacity-90">{asText(task.detail)}</p>
              </div>
              {task.task_type === 'RECONSULT_RECOMMENDED' && (
                <Link className="button button--primary" to="/patient/case">前往导诊台复诊</Link>
              )}
            </div>
          ))}
        </div>
      )}

      {canFollowUp && (
        <Panel className="mb-5">
          <SectionHeading eyebrow="诊后随访" title="恢复情况反馈" actions={<StatusPill value="医生随访" tone="positive" />} />
          <p className="text-xs text-[var(--muted)] mb-3">请告知本次就诊后的恢复情况；若症状加重，系统将立即为您拉起高优复诊通道。</p>
          <div className="flex flex-wrap gap-2 mb-3">
            <input
              className="flex-1 min-w-[220px] px-3 py-2 text-xs rounded-lg border border-[var(--line)] bg-[var(--surface-sunk)]"
              placeholder="选填：补充体温、服药后反应或新出现的不适"
              value={followUpNote}
              onChange={e => setFollowUpNote(e.target.value)}
            />
          </div>
          {submitFollowUp.isError && (
            <div className="action-error mb-3">{errorText(submitFollowUp.error, '随访提交失败')}</div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button--primary" disabled={submitFollowUp.isPending} onClick={() => submitFollowUp.mutate('RECOVERED')}>
              已明显好转 / 康复
            </button>
            <button type="button" className="button button--quiet" disabled={submitFollowUp.isPending} onClick={() => submitFollowUp.mutate('IMPROVING')}>
              症状缓解中，继续观察
            </button>
            <button type="button" className="button button--fact-reject" disabled={submitFollowUp.isPending} onClick={() => submitFollowUp.mutate('WORSENED')}>
              症状未缓解或加重
            </button>
          </div>
        </Panel>
      )}

      <div className="progress-grid">
        <Panel>
          <SectionHeading eyebrow="事件轨迹" title="状态时间线" actions={<StatusPill value={humanStatus(episode.data?.status)} tone="positive" />} />
          <QueryState query={timeline} onRetry={() => timeline.refetch()}>
            {events.length ? (
              <div className="event-timeline">
                {events.map((event, index) => (
                  <div className="event-row" key={`${String(event.id)}-${index}`}>
                    <span className="event-marker" />
                    <div>
                      <small>{dateText(event.create_time)}</small>
                      <strong>{humanStatus(event.event_type)} · {humanStatus(event.to_status)}</strong>
                      <p>{eventDetailText(event.payload_json)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={<Clock3 size={18} />} title="还没有状态事件" description="完成一次预约或接诊后，状态会在这里留下可回看的记录。" />
            )}
          </QueryState>
        </Panel>

        <Panel>
          <SectionHeading eyebrow="预约管理" title="当前预约与历史挂号" />
          <QueryState query={registrations} onRetry={() => registrations.refetch()}>
            {(() => {
              const activeRegs = registrationsRows.filter(row => !['EXPIRED', 'CANCEL', 'CANCELLED', 'DONE'].includes(registrationStatus(row)))
              const historyRegs = registrationsRows.filter(row => ['EXPIRED', 'CANCEL', 'CANCELLED', 'DONE'].includes(registrationStatus(row)))
              const renderRegRow = (row: Row) => {
                const regId = asNumber(row.id || row.registration_id)
                const status = registrationStatus(row)
                const payable = status === 'AWAITING_PAYMENT' && asText(row.payment_status) === 'UNPAID'
                const checkInAllowed = status === 'PAID' && asText(row.payment_status) === 'PAID'
                const cancelAllowed = status === 'AWAITING_PAYMENT' || status === 'PAID'
                return (
                  <div className="appointment-row" key={String(regId)}>
                    <div>
                      <strong>{asText(row.department_name, '待匹配科室')}</strong>
                      <span>{asText(row.doctor_name, '待匹配医生')} · {dateText(row.work_date)} {periodText(row.period)}</span>
                      {payable && <PaymentCountdown deadline={row.payment_deadline} />}
                      {checkIn.isError && <span className="fact-action-error" role="alert">{errorText(checkIn.error, '签到未完成，请刷新后重试。')}</span>}
                    </div>
                    <span className="appointment-row-actions">
                      <StatusPill value={humanStatus(status)} tone={status === 'DONE' ? 'positive' : status === 'EXPIRED' ? 'warning' : 'neutral'} />
                      {checkInAllowed && (
                        <button type="button" className="button button--quiet" disabled={checkIn.isPending} onClick={() => checkIn.mutate(regId)}>
                          {checkIn.isPending ? '签到中' : '到院签到'}
                        </button>
                      )}
                      {cancelAllowed && (
                        <button type="button" className="button button--quiet text-[#DC2626]" disabled={cancelRegistration.isPending} onClick={() => cancelRegistration.mutate(regId)}>
                          取消预约
                        </button>
                      )}
                    </span>
                  </div>
                )
              }
              return (
                <div className="space-y-3">
                  {activeRegs.length ? (
                    <div className="appointment-stack">{activeRegs.map(renderRegRow)}</div>
                  ) : (
                    <EmptyState icon={<Clock3 size={18} />} title="当前就医事件暂无有效预约" description="确认分流建议并选择号源后，预约单会显示在这里。" />
                  )}
                  {historyRegs.length > 0 && (
                    <details className="mx-6 mb-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
                      <summary className="cursor-pointer text-xs font-medium text-[#475569]">
                        查看历史挂号记录（{historyRegs.length} 条已完结/已过期）
                      </summary>
                      <div className="appointment-stack !px-0 mt-2">{historyRegs.map(renderRegRow)}</div>
                    </details>
                  )}
                </div>
              )
            })()}
          </QueryState>
        </Panel>

        <Panel>
          <SectionHeading eyebrow="费用结算" title="账单与余额" meta={<span>余额 ¥{asText(balance.data?.balance, '0.00')}</span>} />
          <QueryState query={bills} onRetry={() => bills.refetch()}>
            {billRows.length ? (
              <div className="appointment-stack">
                {billRows.map(row => {
                  const unpaid = asText(row.status) === 'UNPAID'
                  return (
                    <div className="appointment-row" key={String(row.id)}>
                      <div>
                        <strong>{asText(row.description, '医疗服务账单')}</strong>
                        <span>{asText(row.department_name, '业务账单')} · ¥{asText(row.amount, '0.00')}</span>
                        {unpaid && row.payment_deadline !== undefined && <PaymentCountdown deadline={row.payment_deadline} />}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" className="button button--quiet" disabled={payBill.isPending || sandboxPay.isPending || !unpaid} onClick={() => payBill.mutate(asNumber(row.id))}>
                          <WalletCards size={15} />
                          {unpaid ? '余额支付' : humanStatus(row.status)}
                        </button>
                        {unpaid && (
                          <>
                            <button type="button" className="button button--quiet" disabled={payBill.isPending || sandboxPay.isPending} onClick={() => sandboxPay.mutate({ billId: asNumber(row.id), channel: 'WECHAT' })}>微信沙箱</button>
                            <button type="button" className="button button--quiet" disabled={payBill.isPending || sandboxPay.isPending} onClick={() => sandboxPay.mutate({ billId: asNumber(row.id), channel: 'ALIPAY' })}>支付宝沙箱</button>
                            <button type="button" className="button button--quiet" disabled={payBill.isPending || sandboxPay.isPending} onClick={() => sandboxPay.mutate({ billId: asNumber(row.id), channel: 'MEDICAL_INSURANCE' })}>医保模拟</button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <EmptyState icon={<WalletCards size={18} />} title="暂无账单" description="预约、检查或处方产生的账单会在这里展示。" />
            )}
          </QueryState>
          {payBill.isError && (
            <div className="action-error" role="alert">
              <AlertCircle size={16} />
              <span>{errorText(payBill.error, '支付未完成，请刷新后重试。')}</span>
            </div>
          )}
          <div className="recharge-box">
            <label className="input-field">
              <span>账户充值金额（元）</span>
              <input value={rechargeAmount} onChange={event => setRechargeAmount(event.target.value)} inputMode="decimal" placeholder="例如：100.00" />
            </label>
            <button type="button" className="button button--quiet" disabled={recharge.isPending || !rechargeAmount.trim()} onClick={() => recharge.mutate()}>
              {recharge.isPending ? '充值中' : '充值'}
            </button>
            {recharge.isError && <span className="fact-action-error" role="alert">{errorText(recharge.error, '充值未完成，请检查金额后重试。')}</span>}
          </div>
          <p className="detail-action-note">支持账户余额支付，以及微信/支付宝/医保模拟沙箱（HMAC-SHA256 服务端验签结算，非真实资金扣款）。</p>
        </Panel>
      </div>

      <div className="records-grid">
        <Panel>
          <SectionHeading eyebrow="病历记录" title="电子病历" meta={<span>{recordRows.length} 份</span>} />
          <QueryState query={records} onRetry={() => records.refetch()}>
            {recordRows.length ? (
              <div className="record-list">
                {recordRows.map(row => {
                  const id = asNumber(row.id || row.record_id)
                  const expanded = expandedRecord === id
                  return (
                    <article className={`record-card ${expanded ? 'is-expanded' : ''}`} key={String(id)}>
                      <button type="button" className="record-card-toggle" aria-expanded={expanded} onClick={() => setExpandedRecord(expanded ? null : id)}>
                        <span>
                          <strong>{asText(row.department_name, '门诊病历')}</strong>
                          <small>{dateText(row.create_time || row.work_date)} · {asText(row.doctor_name, '医生未提供')}</small>
                        </span>
                        <StatusPill value={humanStatus(row.status)} tone={row.status === 'SUBMITTED' ? 'positive' : 'neutral'} />
                        <span className="record-toggle-label">{expanded ? '收起详情' : '查看详情'}</span>
                      </button>
                      {expanded && (
                        <QueryState query={recordDetail} onRetry={() => recordDetail.refetch()}>
                          {recordDetail.data && (
                            <div className="record-detail-grid">
                              <KeyValue label="主诉" value={recordDetail.data.chief_complaint} />
                              <KeyValue label="现病史" value={recordDetail.data.present_illness} />
                              <KeyValue label="既往史" value={recordDetail.data.past_history} />
                              <KeyValue label="过敏史" value={recordDetail.data.allergy_history} />
                              <KeyValue label="检查" value={recordDetail.data.assistant_exam} />
                              <KeyValue label="诊断" value={recordDetail.data.diagnosis} />
                              <KeyValue label="处理意见" value={recordDetail.data.treatment} />
                            </div>
                          )}
                        </QueryState>
                      )}
                    </article>
                  )
                })}
              </div>
            ) : (
              <EmptyState icon={<FileText size={18} />} title="还没有电子病历" description="医生提交病历后，完整内容会出现在这里。" />
            )}
          </QueryState>
        </Panel>

        <Panel>
          <SectionHeading eyebrow="检查与用药" title="检查与处方" />
          <QueryState query={exams} onRetry={() => { void exams.refetch(); void prescriptions.refetch() }}>
            <div className="clinical-order-list">
              {examRows.map(row => (
                <div className="clinical-order" key={`exam-${String(row.id)}`}>
                  <div>
                    <strong>检查 · {asText(row.item_name)}</strong>
                    <span>{asText(row.result_text, '结果待回填')}</span>
                  </div>
                  <StatusPill value={humanStatus(row.status)} tone={row.status === 'RESULT_READY' ? 'positive' : 'neutral'} />
                </div>
              ))}
              {prescriptionRows.map(row => (
                <div className="clinical-order" key={`prescription-${String(row.id)}`}>
                  <div className="w-full">
                    <div className="flex items-center justify-between gap-2">
                      <strong>处方 · {asText(row.note, '门诊用药')}</strong>
                      <StatusPill value={humanStatus(row.status)} tone={row.status === 'DISPENSED' ? 'positive' : 'neutral'} />
                    </div>
                    <div className="mt-2 flex flex-col gap-1.5">
                      {asRows(row.items).map((item, idx) => (
                        <div key={idx} className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunk)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">{asText(item.drug_name)}</span>
                          <span className="text-[var(--action)]">每次 {asText(item.dosage)} · {asText(item.frequency)} · 连用 {asText(item.days)} 天</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
              {!examRows.length && !prescriptionRows.length && (
                <EmptyState icon={<FileText size={18} />} title="暂无检查或处方" description="医生开立医嘱后，状态和结果会在这里同步。" />
              )}
            </div>
          </QueryState>
        </Panel>
      </div>
    </div>
  )
}
