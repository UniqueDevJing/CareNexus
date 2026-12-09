import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { Check, Plus, ShieldAlert, UserCheck, Users } from 'lucide-react'
import { api } from '../lib/api'
import { useFamilyStore } from '../app/familyStore'
import { asBoolean, asNumber, asRows, asText, type Row } from '../lib/types'
import { PageHeader, Panel, QueryState, StatusPill } from '../components/Primitives'

const relationLabels: Record<string, string> = {
  SELF: '本人',
  PARENT: '父母',
  CHILD: '子女',
  SPOUSE: '配偶',
  OTHER: '其他家人'
}

const familySchema = z.object({
  name: z.string().trim().min(1, '请填写姓名').max(32, '姓名不能超过 32 个字符'),
  relation: z.enum(['SELF', 'PARENT', 'CHILD', 'SPOUSE', 'OTHER']),
  gender: z.enum(['男', '女', '']),
  age: z.string().trim().refine(v => v === '' || (/^\d+$/.test(v) && Number(v) >= 0 && Number(v) <= 130), '年龄需在 0-130 之间'),
  allergic_history: z.string().max(255),
  past_history: z.string().max(255),
  is_pregnant: z.boolean(),
  gestational_weeks: z.string().trim().refine(v => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 44), '孕周需在 1-44 周之间')
})

export function PatientProfilePage() {
  const client = useQueryClient()
  const { activePatientId, setActivePatientId } = useFamilyStore()
  const profilesQuery = useQuery({
    queryKey: ['patient-profiles'],
    queryFn: () => api.get<Row[]>('/patient/profiles')
  })
  const profiles = asRows(profilesQuery.data)
  const selectedId = activePatientId || asNumber(profiles[0]?.id, 0) || null
  const current = profiles.find(item => asNumber(item.id) === selectedId) || profiles[0] || null

  const [showAdd, setShowAdd] = useState(false)
  const [formError, setFormError] = useState('')
  const [saveNotice, setSaveNotice] = useState('')
  const [editForm, setEditForm] = useState({
    name: '',
    gender: '',
    age: '',
    allergic_history: '',
    past_history: '',
    is_pregnant: false,
    gestational_weeks: ''
  })
  const [newForm, setNewForm] = useState({
    name: '',
    relation: 'PARENT' as 'SELF' | 'PARENT' | 'CHILD' | 'SPOUSE' | 'OTHER',
    gender: '女',
    age: '',
    allergic_history: '',
    past_history: '',
    is_pregnant: false,
    gestational_weeks: ''
  })

  useEffect(() => {
    if (!current) return
    setEditForm({
      name: asText(current.name, ''),
      gender: asText(current.gender, ''),
      age: current.age === null || current.age === undefined ? '' : String(current.age),
      allergic_history: asText(current.allergic_history, ''),
      past_history: asText(current.past_history, ''),
      is_pregnant: asBoolean(current.is_pregnant),
      gestational_weeks: current.gestational_weeks === null || current.gestational_weeks === undefined ? '' : String(current.gestational_weeks)
    })
    setSaveNotice('')
  }, [current?.id, current?.name, current?.gender, current?.age, current?.allergic_history, current?.past_history, current?.is_pregnant, current?.gestational_weeks])

  const saveProfile = useMutation({
    mutationFn: () => api.post('/patient/profile/save', {
      id: asNumber(current?.id),
      name: editForm.name.trim(),
      gender: editForm.gender,
      age: editForm.age.trim() === '' ? null : Number(editForm.age),
      allergic_history: editForm.allergic_history.trim(),
      past_history: editForm.past_history.trim(),
      is_pregnant: editForm.gender === '女' && editForm.is_pregnant,
      gestational_weeks: editForm.gender === '女' && editForm.is_pregnant && editForm.gestational_weeks.trim() !== ''
        ? Number(editForm.gestational_weeks) : null
    }),
    onSuccess: () => {
      setSaveNotice('健康档案已保存，后续导诊与开药校验将自动引用最新信息。')
      client.invalidateQueries({ queryKey: ['patient-profiles'] })
    }
  })

  const addMember = useMutation({
    mutationFn: () => {
      const parsed = familySchema.safeParse(newForm)
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message || '请检查填写信息')
      }
      return api.post<Row>('/patient/profiles', {
        name: parsed.data.name,
        relation: parsed.data.relation,
        gender: parsed.data.gender,
        age: parsed.data.age === '' ? null : Number(parsed.data.age),
        allergic_history: parsed.data.allergic_history.trim(),
        past_history: parsed.data.past_history.trim(),
        is_pregnant: parsed.data.gender === '女' && parsed.data.is_pregnant,
        gestational_weeks: parsed.data.gender === '女' && parsed.data.is_pregnant && parsed.data.gestational_weeks !== ''
          ? Number(parsed.data.gestational_weeks) : null
      })
    },
    onSuccess: created => {
      setShowAdd(false)
      setFormError('')
      setNewForm({
        name: '', relation: 'PARENT', gender: '女', age: '',
        allergic_history: '', past_history: '', is_pregnant: false, gestational_weeks: ''
      })
      const createdId = asNumber(created?.id, 0)
      if (createdId > 0) setActivePatientId(createdId)
      client.invalidateQueries({ queryKey: ['patient-profiles'] })
    },
    onError: err => {
      setFormError(err instanceof Error ? err.message : '添加失败，请重试')
    }
  })

  const setDefault = useMutation({
    mutationFn: (patientId: number) => api.post('/patient/profiles/default', { patientId }),
    onSuccess: (_, patientId) => {
      setActivePatientId(patientId)
      client.invalidateQueries({ queryKey: ['patient-profiles'] })
    },
    onError: err => setFormError(err instanceof Error ? err.message : '切换默认就诊人失败')
  })

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="家庭健康档案"
        title="就诊人与健康档案"
        description="支持绑定父母、子女等家庭成员；导诊与开药过敏拦截会严格关联当前所选就诊人。"
        actions={
          <button
            type="button"
            className="button button--primary"
            onClick={() => { setShowAdd(v => !v); setFormError('') }}
          >
            <Plus size={16} />
            {showAdd ? '收起表单' : '添加家庭就诊人'}
          </button>
        }
      />

      {showAdd && (
        <Panel className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text)]">新增家庭就诊人</h2>
              <p className="text-xs text-[var(--subtle)] mt-1">添加后可在导诊页一键切换，适合代老人、儿童挂号咨询</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <label className="input-field">
              <span>姓名</span>
              <input value={newForm.name} onChange={e => setNewForm(f => ({ ...f, name: e.target.value }))} placeholder="如：张建国" />
            </label>
            <label className="input-field">
              <span>关系</span>
              <select value={newForm.relation} onChange={e => setNewForm(f => ({ ...f, relation: e.target.value as typeof newForm.relation }))}>
                <option value="PARENT">父母</option>
                <option value="CHILD">子女</option>
                <option value="SPOUSE">配偶</option>
                <option value="OTHER">其他家人</option>
              </select>
            </label>
            <label className="input-field">
              <span>性别</span>
              <select value={newForm.gender} onChange={e => setNewForm(f => ({ ...f, gender: e.target.value }))}>
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            </label>
            <label className="input-field">
              <span>年龄</span>
              <input value={newForm.age} inputMode="numeric" onChange={e => setNewForm(f => ({ ...f, age: e.target.value }))} placeholder="0-130" />
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <label className="input-field">
              <span>药物/食物过敏史</span>
              <input value={newForm.allergic_history} onChange={e => setNewForm(f => ({ ...f, allergic_history: e.target.value }))} placeholder="如：青霉素过敏、磺胺类过敏" />
            </label>
            <label className="input-field">
              <span>既往病史与慢病</span>
              <input value={newForm.past_history} onChange={e => setNewForm(f => ({ ...f, past_history: e.target.value }))} placeholder="如：高血压 5 年、2 型糖尿病" />
            </label>
          </div>
          {newForm.gender === '女' && (
            <div className="flex flex-wrap items-center gap-4 mt-4 pt-3 border-t border-[var(--line)]">
              <label className="inline-flex items-center gap-2 text-sm text-[var(--text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newForm.is_pregnant}
                  onChange={e => setNewForm(f => ({ ...f, is_pregnant: e.target.checked }))}
                />
                当前处于妊娠期（用于孕期高危症状优先安全拦截）
              </label>
              {newForm.is_pregnant && (
                <label className="inline-flex items-center gap-2 text-sm">
                  <span className="text-[var(--subtle)]">孕周</span>
                  <input
                    className="w-20 px-2 py-1 border border-[var(--line)] rounded-md bg-white"
                    inputMode="numeric"
                    value={newForm.gestational_weeks}
                    onChange={e => setNewForm(f => ({ ...f, gestational_weeks: e.target.value }))}
                    placeholder="如 18"
                  />
                  <span className="text-[var(--subtle)]">周</span>
                </label>
              )}
            </div>
          )}
          {formError && <div className="form-error mt-3">{formError}</div>}
          <div className="flex justify-end gap-3 mt-4">
            <button type="button" className="button button--quiet" onClick={() => setShowAdd(false)}>取消</button>
            <button type="button" className="button button--primary" disabled={addMember.isPending} onClick={() => addMember.mutate()}>
              {addMember.isPending ? '保存中…' : '确认添加'}
            </button>
          </div>
        </Panel>
      )}

      <QueryState query={profilesQuery} onRetry={() => profilesQuery.refetch()}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--subtle)] uppercase tracking-wider px-1">
              <Users size={14} />
              已绑定就诊人 ({profiles.length})
            </div>
            {profiles.map(member => {
              const id = asNumber(member.id)
              const isSelected = id === asNumber(current?.id)
              const isDefault = asBoolean(member.is_default)
              const rel = relationLabels[asText(member.relation, 'SELF')] || '家人'
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActivePatientId(id)}
                  className={`w-full text-left p-4 rounded-xl border transition-all ${
                    isSelected
                      ? 'bg-[#ffffff] border-[var(--action)] ring-1 ring-[var(--action)]/20 shadow-sm'
                      : 'bg-[#ffffff] border-[var(--line)] hover:border-[#c5c1b6]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-9 h-9 rounded-full bg-[#e5f1f2] text-[var(--action)] font-semibold text-sm grid place-items-center">
                        {asText(member.name, '患').slice(0, 1)}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-sm font-semibold text-[var(--text)]">{asText(member.name)}</strong>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#efede6] text-[var(--muted)]">{rel}</span>
                        </div>
                        <p className="text-xs text-[var(--subtle)] mt-0.5">
                          {asText(member.gender, '性别未填')} · {member.age !== null && member.age !== undefined ? `${member.age} 岁` : '年龄未填'}
                          {asBoolean(member.is_pregnant) ? ` · 孕 ${asText(member.gestational_weeks, '?')} 周` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {isDefault && <StatusPill value="默认就诊人" tone="positive" />}
                      {isSelected && !isDefault && <StatusPill value="当前选中" tone="neutral" />}
                    </div>
                  </div>
                  {asText(member.allergic_history, '').trim() && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-[var(--danger)] bg-[#fef2f1] px-2.5 py-1 rounded-md">
                      <ShieldAlert size={13} />
                      过敏史：{asText(member.allergic_history)}
                    </div>
                  )}
                </button>
              )
            })}
          </div>

          <div className="lg:col-span-7 pb-8">
            {current && (
              <Panel>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[var(--line)]">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">编辑档案 · {asText(current.name)}</h2>
                    <p className="text-xs text-[var(--subtle)] mt-0.5">
                      身份证：{asText(current.id_card, '未登记')} · 手机号：{asText(current.phone, '未登记')}
                    </p>
                  </div>
                  {!asBoolean(current.is_default) && (
                    <button
                      type="button"
                      className="button button--quiet"
                      disabled={setDefault.isPending}
                      onClick={() => setDefault.mutate(asNumber(current.id))}
                    >
                      <UserCheck size={15} />
                      设为默认就诊人
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label className="input-field">
                    <span>姓名</span>
                    <input value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} />
                  </label>
                  <label className="input-field">
                    <span>性别</span>
                    <select value={editForm.gender} onChange={e => setEditForm(f => ({ ...f, gender: e.target.value }))}>
                      <option value="">未填写</option>
                      <option value="男">男</option>
                      <option value="女">女</option>
                    </select>
                  </label>
                  <label className="input-field">
                    <span>年龄</span>
                    <input inputMode="numeric" value={editForm.age} onChange={e => setEditForm(f => ({ ...f, age: e.target.value }))} />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 mt-4">
                  <label className="input-field">
                    <span>药物/食物过敏史（开药时自动拦截冲突药物）</span>
                    <input
                      value={editForm.allergic_history}
                      onChange={e => setEditForm(f => ({ ...f, allergic_history: e.target.value }))}
                      placeholder="无已知过敏请留空，有过敏请写明如：青霉素过敏、头孢过敏"
                    />
                  </label>
                  <label className="input-field">
                    <span>既往病史与慢性病（预问诊与分诊自动参考）</span>
                    <textarea
                      rows={3}
                      value={editForm.past_history}
                      onChange={e => setEditForm(f => ({ ...f, past_history: e.target.value }))}
                      placeholder="如：高血压 5 年规律服药、冠心病 PCI 术后、2 型糖尿病"
                    />
                  </label>
                </div>

                {editForm.gender === '女' && (
                  <div className="flex flex-wrap items-center gap-4 mt-4 pt-3 border-t border-[var(--line)]">
                    <label className="inline-flex items-center gap-2 text-sm text-[var(--text)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.is_pregnant}
                        onChange={e => setEditForm(f => ({ ...f, is_pregnant: e.target.checked }))}
                      />
                      当前处于妊娠期
                    </label>
                    {editForm.is_pregnant && (
                      <label className="inline-flex items-center gap-2 text-sm">
                        <span className="text-[var(--subtle)]">孕周</span>
                        <input
                          className="w-20 px-2 py-1 border border-[var(--line)] rounded-md bg-white"
                          inputMode="numeric"
                          value={editForm.gestational_weeks}
                          onChange={e => setEditForm(f => ({ ...f, gestational_weeks: e.target.value }))}
                        />
                        <span className="text-[var(--subtle)]">周</span>
                      </label>
                    )}
                  </div>
                )}

                {saveNotice && (
                  <div className="mt-4 p-3 rounded-lg bg-[#e9f7f0] text-[var(--success)] text-xs flex items-center gap-2">
                    <Check size={15} />
                    {saveNotice}
                  </div>
                )}
                {saveProfile.isError && (
                  <div className="form-error mt-4">
                    {saveProfile.error instanceof Error ? saveProfile.error.message : '保存失败'}
                  </div>
                )}

                <div className="flex justify-end mt-5">
                  <button
                    type="button"
                    className="button button--primary"
                    disabled={saveProfile.isPending}
                    onClick={() => saveProfile.mutate()}
                  >
                    {saveProfile.isPending ? '保存中…' : '保存健康档案'}
                  </button>
                </div>
              </Panel>
            )}
          </div>
        </div>
      </QueryState>
    </div>
  )
}
