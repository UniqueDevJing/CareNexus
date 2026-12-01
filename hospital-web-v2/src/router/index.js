import { createRouter, createWebHistory } from 'vue-router'

const Tools = () => import('../views/admin/Tools.vue')
const Knowledge = () => import('../views/admin/Knowledge.vue')
const Dashboard = () => import('../views/admin/Dashboard.vue')
const Usage = () => import('../views/admin/Usage.vue')
const BaseData = () => import('../views/admin/BaseData.vue')
const AiConfig = () => import('../views/admin/AiConfig.vue')
const SymptomLibrary = () => import('../views/admin/SymptomLibrary.vue')
const AdminModule = () => import('../views/admin/AdminModule.vue')
const PreTriage = () => import('../views/patient/PreTriage.vue')
const Records = () => import('../views/patient/Records.vue')
const MyBills = () => import('../views/patient/MyBills.vue')
const MyExams = () => import('../views/patient/MyExams.vue')
const MyPrescriptions = () => import('../views/patient/MyPrescriptions.vue')
const DoctorConsole = () => import('../views/doctor/DoctorConsole.vue')
const NurseConsole = () => import('../views/nurse/NurseConsole.vue')
const Login = () => import('../views/Login.vue')

export const roleHome = {
  patient: '/patient/pre',
  nurse: '/nurse/triage',
  doctor: '/doctor/console',
  admin: '/admin/dashboard'
}

export function normalizeRole(role) {
  const value = String(role || '').trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(roleHome, value) ? value : null
}

const routes = [
  { path: '/', redirect: '/patient/pre' },
  { path: '/login', name: 'login', component: Login, meta: { public: true, title: '登录' } },
  { path: '/admin/tools', name: 'tools', component: Tools, meta: { group: 'admin', title: '工具注册表', tag: 'MCP' } },
  { path: '/admin/knowledge', name: 'knowledge', component: Knowledge, meta: { group: 'admin', title: '医学知识库', tag: 'RAG' } },
  { path: '/admin/aiconfig', name: 'aiconfig', component: AiConfig, meta: { group: 'admin', title: 'AI 模型配置', tag: 'LLM' } },
  { path: '/admin/dashboard', name: 'dashboard', component: Dashboard, meta: { group: 'admin', title: '运营看板', tag: 'KPI' } },
  { path: '/admin/usage', name: 'usage', component: Usage, meta: { group: 'admin', title: 'AI 观测', tag: 'Token' } },
  { path: '/admin/basedata', name: 'basedata', component: BaseData, meta: { group: 'admin', title: '基础数据', tag: 'CRUD' } },
  { path: '/admin/symptoms', name: 'symptoms', component: SymptomLibrary, meta: { group: 'admin', title: '症状标签库', tag: 'TRIAGE' } },
  { path: '/admin/prompts', name: 'prompts', component: AdminModule, props: { mode: 'prompts' }, meta: { group: 'admin', title: 'Prompt模板', tag: 'PROMPT' } },
  { path: '/admin/knowledge/docs', name: 'knowledgeDocs', component: AdminModule, props: { mode: 'knowledgeDocs' }, meta: { group: 'admin', title: '知识文档', tag: 'DOC' } },
  { path: '/admin/knowledge/chunks', name: 'knowledgeChunks', component: AdminModule, props: { mode: 'knowledgeChunks' }, meta: { group: 'admin', title: '知识片段', tag: 'CHUNK' } },
  { path: '/admin/knowledge/search', name: 'knowledgeSearch', component: AdminModule, props: { mode: 'knowledgeSearch' }, meta: { group: 'admin', title: '向量化与检索', tag: 'TOPK' } },
  { path: '/admin/tools/logs', name: 'toolLogs', component: AdminModule, props: { mode: 'toolLogs' }, meta: { group: 'admin', title: '工具调用日志', tag: 'LOG' } },
  { path: '/admin/agent-runs', name: 'agentRuns', component: AdminModule, props: { mode: 'agentRuns' }, meta: { group: 'admin', title: 'Agent执行时间线', tag: 'TRACE' } },
  { path: '/doctor/console', name: 'doctorConsole', component: DoctorConsole, meta: { group: 'doctor', title: '门诊接诊台', tag: 'EMR' } },
  { path: '/nurse/triage', name: 'nurseTriage', component: NurseConsole, meta: { group: 'nurse', title: '临床接管台', tag: 'REVIEW' } },
  { path: '/patient/pre', name: 'pre', component: PreTriage, meta: { group: 'patient', title: '智能预问诊', tag: 'SSE' } },
  { path: '/patient/records', name: 'records', component: Records, meta: { group: 'patient', title: '我的就诊', tag: 'EMR' } },
  { path: '/patient/bills', name: 'bills', component: MyBills, meta: { group: 'patient', title: '我的账单', tag: 'PAY' } },
  { path: '/patient/exams', name: 'exams', component: MyExams, meta: { group: 'patient', title: '我的检查', tag: 'EXAM' } },
  { path: '/patient/prescriptions', name: 'prescriptions', component: MyPrescriptions, meta: { group: 'patient', title: '我的处方', tag: 'RX' } },
]

const router = createRouter({
  history: createWebHistory('/CareNexus/'),
  routes,
  scrollBehavior() {
    return { top: 0, left: 0 }
  }
})

function readStoredUser() {
  try {
    const raw = localStorage.getItem('hospital_user')
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    // 登录态损坏时清理缓存，让守卫按未登录路径恢复，而不是阻断整个路由。
    localStorage.removeItem('hospital_user')
    return null
  }
}

router.beforeEach(to => {
  if (to.meta.public) return true
  const user = readStoredUser()
  if (!user) return '/login'
  const role = normalizeRole(user.role)
  if (!role) {
    localStorage.removeItem('hospital_user')
    return '/login'
  }
  const group = to.meta.group
  if (group && group !== role) {
    return roleHome[role]
  }
  return true
})

export default router
