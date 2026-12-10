import type { LucideIcon } from 'lucide-react'
import { Activity, ClipboardList, HeartPulse, ShieldCheck, Stethoscope } from 'lucide-react'
import type { Role } from '../lib/types'

/** 每个角色只有一个工作区。多而浅的导航不如少而深的一个面。 */
export type NavItem = { path: string; label: string; detail: string; icon: LucideIcon }
export type Workspace = { role: Role; label: string; shortLabel: string; description: string; nav: NavItem[] }

export const workspaces: Workspace[] = [
  {
    role: 'patient',
    label: '我的就医',
    shortLabel: '患者',
    description: '只关注这一次就医：现在到哪一步、下一步做什么。',
    nav: [{ path: '/care', label: '我的就医', detail: '进展 · 事实 · 依据', icon: HeartPulse }]
  },
  {
    role: 'receptionist',
    label: '门诊服务台',
    shortLabel: '服务台',
    description: '处理签到、改约与取消，不替临床做判断。',
    nav: [{ path: '/frontdesk', label: '预约受理', detail: '签到 · 改约 · 取消', icon: ClipboardList }]
  },
  {
    role: 'triage_nurse',
    label: '风险分流台',
    shortLabel: '护士',
    description: '把高风险、缺信息与待确认分开处理。',
    nav: [{ path: '/triage', label: '复核队列', detail: '风险 · 证据 · 裁决', icon: ClipboardList }]
  },
  {
    role: 'doctor',
    label: '临床判断台',
    shortLabel: '医生',
    description: '在一份可读的病案上完成一次临床判断。',
    nav: [{ path: '/doctor', label: '接诊病案', detail: '主诉 · 证据 · 病历', icon: Stethoscope }]
  },
  {
    role: 'clinical_lead',
    label: '临床治理台',
    shortLabel: '治理',
    description: '审核规则、知识来源与人工复核质量。',
    // 三个视图（规则 / 来源 / 质量）在页面内切换；导航项指向 /clinical，
    // 前缀匹配让三个子路由都保持高亮，不必为了视图切换再加两个导航项。
    nav: [{ path: '/clinical', label: '治理复核', detail: '规则 · 来源 · 质量', icon: ShieldCheck }]
  },
  {
    role: 'ops_admin',
    label: '平台运营台',
    shortLabel: '运营',
    description: '看见 Agent 执行、证据与审计边界。',
    nav: [{ path: '/ops', label: 'Agent 运行', detail: '运行 · 证据 · Trace', icon: Activity }]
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
