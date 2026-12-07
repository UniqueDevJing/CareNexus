import type { LucideIcon } from 'lucide-react'
import { Activity, CalendarClock, ClipboardList, FileCheck2, Gauge, HeartPulse, ListChecks, ShieldCheck, Stethoscope, Users } from 'lucide-react'
import type { Role } from '../lib/types'

export type NavItem = { path: string; label: string; detail: string; icon: LucideIcon }
export type Workspace = { role: Role; label: string; shortLabel: string; description: string; nav: NavItem[] }

export const workspaces: Workspace[] = [
  { role: 'patient', label: '我的就医', shortLabel: '患者', description: '只关注这一次就医事件，以及下一步该做什么。', nav: [
    { path: '/patient/case', label: '智能导诊', detail: '描述 · 事实 · 分流', icon: HeartPulse },
    { path: '/patient/progress', label: '就医进展', detail: '预约与状态记录', icon: CalendarClock },
    { path: '/patient/profile', label: '健康档案', detail: '本人与家庭就诊人', icon: Users }
  ] },
  { role: 'receptionist', label: '门诊服务台', shortLabel: '服务台', description: '处理预约、号源和到诊状态，不替临床做判断。', nav: [
    { path: '/frontdesk/requests', label: '预约与号源', detail: '申请 · 状态 · 排班', icon: ClipboardList }
  ] },
  { role: 'triage_nurse', label: '风险分流台', shortLabel: '护士', description: '把高风险、缺信息和待确认事件分开处理。', nav: [
    { path: '/triage/inbox', label: '复核队列', detail: '风险与证据', icon: ListChecks }
  ] },
  { role: 'doctor', label: '临床判断台', shortLabel: '医生', description: '在可回看的事实和依据上完成一次临床判断。', nav: [
    { path: '/doctor/queue', label: '接诊队列', detail: '今日待处理', icon: Stethoscope }
  ] },
  { role: 'clinical_lead', label: '临床治理台', shortLabel: '治理', description: '审核规则、知识来源和人工复核质量。', nav: [
    { path: '/clinical/rules', label: '风险规则', detail: '红旗与症状', icon: ShieldCheck },
    { path: '/clinical/evidence', label: '知识依据', detail: '来源与审核', icon: FileCheck2 },
    { path: '/clinical/quality', label: '质量回看', detail: '人工复核信号', icon: Gauge }
  ] },
  { role: 'ops_admin', label: '平台运营台', shortLabel: '运营', description: '看见服务健康、Agent 执行与审计边界。', nav: [
    { path: '/ops/overview', label: '运行概览', detail: '健康与积压', icon: Activity },
    { path: '/ops/runs', label: 'Agent 执行', detail: '步骤与工具', icon: ListChecks },
    { path: '/ops/audit', label: '操作审计', detail: '事件与操作者', icon: FileCheck2 },
    { path: '/ops/access', label: '访问边界', detail: '账号与能力', icon: ShieldCheck }
  ] }
]

export const workspaceFor = (role: Role) => workspaces.find(item => item.role === role) || workspaces[0]

export const canonicalRole = (value: unknown): Role => ({
  patient: 'patient', nurse: 'triage_nurse', triage_nurse: 'triage_nurse', doctor: 'doctor',
  admin: 'ops_admin', ops_admin: 'ops_admin', receptionist: 'receptionist', frontdesk: 'receptionist',
  clinical: 'clinical_lead', clinical_lead: 'clinical_lead'
} as Record<string, Role>)[String(value || '').trim().toLowerCase()] || 'patient'
