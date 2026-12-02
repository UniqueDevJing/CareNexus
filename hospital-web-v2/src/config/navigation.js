export const navigation = {
  patient: {
    label: '患者服务',
    description: '先把今天要解决的事说清楚',
    note: '其他工作台仅向对应角色开放，患者资料会在授权范围内流转。',
    links: [
      { path: '/patient/pre', title: '智能导诊', tag: '01', hint: '描述不适，获得下一步' },
      { path: '/patient/records', title: '我的就医事件', tag: '02', hint: '查看分诊与预约进展' }
    ],
    sections: [
      { title: '当前就诊', links: [
        { path: '/patient/pre', title: '智能导诊', tag: '01', hint: '描述不适，获得下一步' }
      ] },
      { title: '就诊进展', links: [
        { path: '/patient/records', title: '我的就医事件', tag: '02', hint: '查看分诊与预约进展' }
      ] }
    ]
  },
  doctor: {
    label: '医生接诊',
    description: '只处理需要临床判断的事项',
    note: '预问诊只提供结构化信息，诊断与处置由医生完成。',
    links: [{ path: '/doctor/console', title: '接诊工作台', tag: '01', hint: '查看待处理患者' }],
    sections: [{ title: '临床工作', links: [{ path: '/doctor/console', title: '接诊工作台', tag: '01', hint: '查看待处理患者' }] }]
  },
  nurse: {
    label: '护士工作台',
    description: '只处理需要人工接管的事项',
    note: '分诊确认、患者补问和事实确认均会写入审计记录。',
    links: [{ path: '/nurse/triage', title: '临床接管台', tag: '01', hint: '处理风险与人工复核' }],
    sections: [{ title: '临床工作', links: [{ path: '/nurse/triage', title: '临床接管台', tag: '01', hint: '处理风险与人工复核' }] }]
  },
  admin: {
    label: '运营与安全',
    description: '只保留运行所需的配置入口',
    note: '按运行状态、临床规则、知识来源和审计记录分组。',
    links: [
      { path: '/admin/dashboard', title: '运营概览', tag: '01', hint: '查看服务状态' },
      { path: '/admin/agent-runs', title: '执行记录', tag: '02', hint: '追踪每次智能体运行' },
      { path: '/admin/usage', title: '运行质量', tag: '03', hint: '检查模型与接口健康' },
      { path: '/admin/basedata', title: '医疗资源', tag: '04', hint: '维护科室与医生资料' },
      { path: '/admin/symptoms', title: '临床规则', tag: '05', hint: '维护风险识别词表' },
      { path: '/admin/knowledge', title: '知识治理', tag: '06', hint: '管理已审核的依据' }
    ],
    sections: [
      { title: '运行概览', links: [
        { path: '/admin/dashboard', title: '运营概览', tag: '01', hint: '查看服务状态' },
        { path: '/admin/agent-runs', title: '执行记录', tag: '02', hint: '追踪每次智能体运行' },
        { path: '/admin/usage', title: '运行质量', tag: '03', hint: '检查模型与接口健康' }
      ] },
      { title: '临床数据', links: [
        { path: '/admin/basedata', title: '医疗资源', tag: '04', hint: '维护科室与医生资料' },
        { path: '/admin/symptoms', title: '临床规则', tag: '05', hint: '维护风险识别词表' }
      ] },
      { title: '证据与审计', links: [
        { path: '/admin/knowledge', title: '知识治理', tag: '06', hint: '管理已审核的依据' },
        { path: '/admin/agent-runs', title: '执行审计', tag: '02', hint: '追踪人工与 Agent 处理' }
      ] }
    ]
  }
}

export const roleMeta = {
  patient: { label: '患者服务', description: '先把今天要解决的事说清楚', avatar: '患', session: '隐私连接已保护' },
  doctor: { label: '医生接诊', description: '只处理需要临床判断的事项', avatar: '医', session: '临床会话安全' },
  nurse: { label: '护士工作台', description: '只处理需要人工接管的事项', avatar: '护', session: '临床会话安全' },
  admin: { label: '运营与安全', description: '只保留运行所需的配置入口', avatar: '运', session: '运行数据已同步' }
}

export function getNavigation(role) {
  return navigation[role] || navigation.patient
}

export function getRoleMeta(role) {
  return roleMeta[role] || roleMeta.patient
}
