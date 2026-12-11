import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  BookOpen,
  Calendar,
  ClipboardList,
  FileCheck2,
  FlaskConical,
  HeartPulse,
  Pill,
  Play,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Users
} from 'lucide-react'
import type { Role } from '../lib/types'

/**
 * 每个角色只有一个工作区，但工作区内部按职责切成若干「工作面」。
 * 工作面既对应页面内的一个标签页，也对应一个可直达的路由，
 * 因此顶栏导航按钮点下去一定有真实变化，不会出现点了没反应的空按钮。
 */
export type NavItem = { path: string; label: string; detail: string; icon: LucideIcon }
export type Workspace = { role: Role; label: string; shortLabel: string; description: string; nav: NavItem[] }

export const workspaces: Workspace[] = [
  {
    role: 'patient',
    label: '我的就医',
    shortLabel: '患者',
    description: '只关注这一次就医：现在到哪一步、下一步做什么。',
    nav: [
      { path: '/care/triage', label: '智能分诊', detail: '进展 · 事实 · 依据', icon: HeartPulse },
      { path: '/care/visits', label: '就诊记录', detail: '挂号 · 缴费 · 病历', icon: ClipboardList },
      { path: '/care/records', label: '健康档案', detail: '报告 · 处方 · 随访', icon: FileCheck2 },
      { path: '/care/profiles', label: '家庭成员', detail: '档案 · 授权', icon: Users }
    ]
  },
  {
    role: 'receptionist',
    label: '门诊服务台',
    shortLabel: '服务台',
    description: '处理签到、改约与取消，不替临床做判断。',
    nav: [
      { path: '/frontdesk/requests', label: '预约受理', detail: '签到 · 改约 · 取消', icon: ClipboardList },
      { path: '/frontdesk/schedule', label: '号源排班', detail: '号源 · 停诊', icon: Calendar }
    ]
  },
  {
    role: 'triage_nurse',
    label: '风险分流台',
    shortLabel: '护士',
    description: '把高风险、缺信息与待确认分开处理。',
    nav: [
      { path: '/triage/inbox', label: '复核队列', detail: '风险 · 证据 · 裁决', icon: ShieldAlert },
      { path: '/triage/pharmacy', label: '药房核对', detail: '处方 · 发药', icon: Pill },
      { path: '/triage/exams', label: '结果回传', detail: '检验 · 检查', icon: FlaskConical }
    ]
  },
  {
    role: 'doctor',
    label: '临床判断台',
    shortLabel: '医生',
    description: '在一份可读的病案上完成一次临床判断。',
    nav: [
      { path: '/doctor/emr', label: '接诊病案', detail: '主诉 · 证据 · 病历', icon: Stethoscope },
      { path: '/doctor/orders', label: '检查处方', detail: '开单 · 审核 · 配药', icon: FlaskConical },
      { path: '/doctor/schedule', label: '出诊排班', detail: '号源 · 停诊', icon: Calendar }
    ]
  },
  {
    role: 'clinical_lead',
    label: '临床治理台',
    shortLabel: '治理',
    description: '审核规则、知识来源与人工复核质量。',
    nav: [
      { path: '/clinical/evidence', label: '循证来源', detail: '审核 · 上传 · 检索', icon: BookOpen },
      { path: '/clinical/rules', label: '规则与映射', detail: '红旗 · 症状标签', icon: ShieldCheck },
      { path: '/clinical/quality', label: '质量 KPI', detail: '复核 · 拦截', icon: Activity }
    ]
  },
  {
    role: 'ops_admin',
    label: '平台运营台',
    shortLabel: '运营',
    description: '看见 Agent 执行、证据与审计边界。',
    nav: [
      { path: '/ops/traces', label: 'Agent 运行', detail: '运行 · 证据 · Trace', icon: Activity },
      { path: '/ops/eval', label: '基准评测', detail: 'Golden Eval 回归', icon: Play },
      { path: '/ops/gateway', label: '网关与审计', detail: 'HIS · 审计日志', icon: ShieldCheck }
    ]
  }
]

export const workspaceFor = (role: Role) => workspaces.find(item => item.role === role) ?? workspaces[0]

export const canonicalRole = (value: unknown): Role =>
  ({
    patient: 'patient',
    nurse: 'triage_nurse',
    triage_nurse: 'triage_nurse',
    doctor: 'doctor',
    admin: 'ops_admin',
    ops_admin: 'ops_admin',
    receptionist: 'receptionist',
    frontdesk: 'receptionist',
    clinical: 'clinical_lead',
    clinical_lead: 'clinical_lead'
  } as Record<string, Role>)[String(value || '').trim().toLowerCase()] ?? 'patient'
