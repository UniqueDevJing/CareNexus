<template>
  <section class="workspace symptom-workspace precision-calm-rules" aria-label="症状标签库工作区">
    <section class="page-intro"><div><span class="eyebrow">分诊规则 · Triage ontology</span><h2>症状与安全规则图谱</h2><p>从患者表达，到科室路由，再到危急硬拦截：在一张三层规则图谱中维护分诊行为。</p></div></section>
    <section v-if="loading || loadError" class="module-state" aria-live="polite">
      <span v-if="loading">正在同步症状与安全规则…</span>
      <template v-else>
        <span class="empty-state--error">{{ loadError }}</span>
        <el-button size="small" @click="load">重试</el-button>
      </template>
    </section>
    <section class="rule-flow"><div><span>01</span><b>症状标签</b><small>{{ tags.length }} 个语义锚点</small></div><i>→</i><div><span>02</span><b>科室映射</b><small>{{ maps.length }} 条路由规则</small></div><i>→</i><div class="critical"><span>03</span><b>危急拦截</b><small>{{ flags.length }} 条安全规则</small></div></section>
    <section class="rule-governance"><div><span class="eyebrow">规则治理 · CDS governance</span><strong>少而准，先解释再触发</strong><small>每条规则都应能回答：命中了什么、为什么路由、下一步由谁接手。</small></div><div class="rule-governance-status"><i></i><span>{{ flags.length ? `${flags.length} 条危急规则已接入` : '暂无危急规则' }}</span><small>当前页面仅维护规则，不替代临床判断</small></div></section>
    <WorkspaceDataContext
      title="分诊规则图谱"
      :detail="lastLoadedAt ? `本页同步于 ${lastLoadedAt} · 保存后会影响后续分诊行为` : '尚未完成首次同步 · 保存后会影响后续分诊行为'"
      :status-text="loading ? '正在同步规则' : loadError ? '同步异常，请重新加载' : '来源：分诊规则接口 · 保存前请核对影响范围'"
      :state="loading ? 'loading' : loadError ? 'error' : 'ready'"
      aria-label="分诊规则数据上下文"
    />
    <section class="surface symptom-stage">
      <div class="sym-grid">
        <!-- ① 症状标签 -->
        <div class="sym-card sym-card--tags">
          <div class="sym-head">
            <b>① 症状标签（{{ tags.length }}）</b>
            <el-button size="small" type="primary" plain @click="openTag(null)">新增标签</el-button>
          </div>
          <table>
            <thead><tr><th>标签</th><th>默认科室</th><th>危急</th><th></th></tr></thead>
            <tbody v-if="tags.length">
              <tr v-for="t in tags" :key="t.id">
                <td><b>{{ t.name }}</b><div class="dns">{{ t.description }}</div></td>
                <td>{{ deptName(t.department_id) }}</td>
                <td>
                  <span v-if="isCritical(t.name)" class="chip red">危急</span>
                  <span v-else class="dns">—</span>
                </td>
                <td class="ops">
                  <el-button size="small" text type="primary" @click="openTag(t)">编辑</el-button>
                  <el-button size="small" text type="danger" @click="del('/symptom-tags/delete', t.id, '标签')">删</el-button>
                </td>
              </tr>
            </tbody><tbody v-else><tr><td colspan="4" class="rule-empty">暂无症状标签，请先建立语义锚点。</td></tr></tbody>
          </table>
        </div>

        <!-- ② 症状→科室映射 -->
        <div class="sym-card sym-card--maps">
          <div class="sym-head">
            <b>② 症状 → 科室映射（{{ maps.length }}）</b>
            <el-button size="small" type="primary" plain @click="openMap(null)">新增映射</el-button>
          </div>
          <table>
            <thead><tr><th>症状关键词</th><th>科室</th><th>权重</th><th></th></tr></thead>
            <tbody v-if="maps.length">
              <tr v-for="m in maps" :key="m.id">
                <td><b>{{ m.symptom_keyword }}</b></td>
                <td>{{ m.department_name || deptName(m.department_id) }}</td>
                <td><span class="readout">{{ m.weight }}</span></td>
                <td class="ops">
                  <el-button size="small" text type="primary" @click="openMap(m)">编辑</el-button>
                  <el-button size="small" text type="danger" @click="del('/symptom-maps/delete', m.id, '映射')">删</el-button>
                </td>
              </tr>
            </tbody><tbody v-else><tr><td colspan="4" class="rule-empty">暂无科室映射，标签暂时不会自动路由。</td></tr></tbody>
          </table>
        </div>

        <!-- ③ 危急征象规则 -->
        <div class="sym-card sym-card--flags">
          <div class="sym-head">
            <b>③ 危急征象规则（{{ flags.length }}）</b>
            <el-button size="small" type="danger" plain @click="openFlag(null)">新增规则</el-button>
          </div>
          <table>
            <thead><tr><th>征象 / 命中关键词</th><th>等级</th><th></th></tr></thead>
            <tbody v-if="flags.length">
              <tr v-for="f in flags" :key="f.id">
                <td><b>{{ f.name }}</b><div class="dns">{{ f.keywords }}</div><div class="dns">{{ f.advice }}</div></td>
                <td><span class="chip" :class="levelClass(f.level)">{{ levelText(f.level) }}</span></td>
                <td class="ops">
                  <el-button size="small" text type="primary" @click="openFlag(f)">编辑</el-button>
                  <el-button size="small" text type="danger" @click="del('/red-flags/delete', f.id, '规则')">删</el-button>
                </td>
              </tr>
            </tbody><tbody v-else><tr><td colspan="3" class="rule-empty">暂无危急规则，当前没有配置硬拦截。</td></tr></tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 标签对话框 -->
    <el-dialog v-model="tagDlg" :title="tagForm.id ? '编辑症状标签' : '新增症状标签'" width="440px">
      <div v-if="tagError" class="rule-form-alert" role="alert"><strong>保存前需要补齐信息</strong><span>{{ tagError }}</span></div>
      <el-form label-width="84px">
        <el-form-item label="标签名"><el-input v-model="tagForm.name" placeholder="如：胸痛"></el-input></el-form-item>
        <el-form-item label="默认科室">
          <el-select v-model="tagForm.department_id" placeholder="选择科室" style="width:100%" clearable>
            <el-option v-for="d in depts" :key="d.id" :label="d.name" :value="d.id"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="描述"><el-input v-model="tagForm.description" type="textarea" :rows="2"></el-input></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="tagDlg = false">取消</el-button>
        <el-button type="primary" @click="saveTag">保存</el-button>
      </template>
    </el-dialog>

    <!-- 映射对话框 -->
    <el-dialog v-model="mapDlg" :title="mapForm.id ? '编辑映射' : '新增症状→科室映射'" width="440px">
      <div v-if="mapError" class="rule-form-alert" role="alert"><strong>保存前需要补齐信息</strong><span>{{ mapError }}</span></div>
      <el-form label-width="84px">
        <el-form-item label="症状关键词"><el-input v-model="mapForm.symptom_keyword" placeholder="如：咳嗽（分诊回退检索用）"></el-input></el-form-item>
        <el-form-item label="目标科室">
          <el-select v-model="mapForm.department_id" placeholder="选择科室" style="width:100%">
            <el-option v-for="d in depts" :key="d.id" :label="d.name" :value="d.id"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="权重"><el-input-number v-model="mapForm.weight" :min="1" :max="100"></el-input-number></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="mapDlg = false">取消</el-button>
        <el-button type="primary" @click="saveMap">保存</el-button>
      </template>
    </el-dialog>

    <!-- 危急规则对话框 -->
    <el-dialog v-model="flagDlg" :title="flagForm.id ? '编辑危急规则' : '新增危急规则'" width="500px">
      <div v-if="flagError" class="rule-form-alert rule-form-alert--risk" role="alert"><strong>危急规则还不完整</strong><span>{{ flagError }}</span></div>
      <el-form label-width="84px">
        <el-form-item label="征象名"><el-input v-model="flagForm.name" placeholder="如：急性心肌梗死"></el-input></el-form-item>
        <el-form-item label="命中关键词"><el-input v-model="flagForm.keywords" placeholder="逗号分隔，如：胸痛大汗,压榨样疼痛"></el-input></el-form-item>
        <el-form-item label="等级">
          <el-select v-model="flagForm.level" style="width:120px">
            <el-option :value="1" label="1 紧急"></el-option>
            <el-option :value="2" label="2 高危"></el-option>
            <el-option :value="3" label="3 注意"></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="处置建议"><el-input v-model="flagForm.advice" type="textarea" :rows="2" placeholder="如：立即转急诊绿色通道"></el-input></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="flagDlg = false">取消</el-button>
        <el-button type="primary" @click="saveFlag">保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'

const depts = ref([])
const tags = ref([])
const maps = ref([])
const flags = ref([])
const loading = ref(false)
const loadError = ref('')
const lastLoadedAt = ref('')
const tagError = ref('')
const mapError = ref('')
const flagError = ref('')

const tagDlg = ref(false)
const mapDlg = ref(false)
const flagDlg = ref(false)
const tagForm = reactive({ id: null, name: '', department_id: null, description: '' })
const mapForm = reactive({ id: null, symptom_keyword: '', department_id: null, weight: 1 })
const flagForm = reactive({ id: null, name: '', keywords: '', level: 1, advice: '' })

function deptName(id) { const d = depts.value.find(x => x.id === id); return d ? d.name : '未指定' }
function levelText(l) { return { 1: '紧急', 2: '高危', 3: '注意' }[l] || l }
function levelClass(l) { return { 1: 'red', 2: 'warn', 3: '' }[l] || '' }
function isCritical(name) {
  return flags.value.some(f => String(f.keywords).split(/[,，]/).map(s => s.trim())
    .filter(Boolean).some(k => name.includes(k) || k.includes(name)))
}
function listOrEmpty(value) { return Array.isArray(value) ? value.filter(Boolean) : [] }

async function load() {
  loading.value = true
  loadError.value = ''
  lastLoadedAt.value = ''
  depts.value = []; tags.value = []; maps.value = []; flags.value = []
  try {
    const [d, t, m, f] = await Promise.all([
      api.get('/admin/departments'),
      api.get('/admin/symptom-tags'),
      api.get('/admin/symptom-maps'),
      api.get('/admin/red-flags')
    ])
    depts.value = listOrEmpty(d); tags.value = listOrEmpty(t); maps.value = listOrEmpty(m); flags.value = listOrEmpty(f); lastLoadedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  } catch (err) {
    loadError.value = err?.message || '症状规则加载失败，请重试。'
  } finally {
    loading.value = false
  }
}

function openTag(row) {
  tagError.value = ''
  Object.assign(tagForm, row || { id: null, name: '', department_id: null, description: '' })
  tagDlg.value = true
}
async function saveTag() {
  tagError.value = !String(tagForm.name || '').trim() ? '请填写症状标签名称。' : ''
  if (tagError.value) return
  try {
    await api.post('/admin/symptom-tags/save', null, { ...tagForm })
    ElMessage.success('已保存'); tagDlg.value = false; await load()
  } catch (err) {
    ElMessage.error(err?.message || '保存失败，请稍后重试')
  }
}

function openMap(row) {
  mapError.value = ''
  Object.assign(mapForm, row || { id: null, symptom_keyword: '', department_id: null, weight: 1 })
  mapDlg.value = true
}
async function saveMap() {
  mapError.value = !String(mapForm.symptom_keyword || '').trim() ? '请填写症状关键词。' : !mapForm.department_id ? '请选择目标科室。' : !Number(mapForm.weight) || Number(mapForm.weight) < 1 ? '权重必须是大于 0 的数字。' : ''
  if (mapError.value) return
  try {
    await api.post('/admin/symptom-maps/save', null, { ...mapForm })
    ElMessage.success('已保存'); mapDlg.value = false; await load()
  } catch (err) {
    ElMessage.error(err?.message || '保存失败，请稍后重试')
  }
}

function openFlag(row) {
  flagError.value = ''
  Object.assign(flagForm, row || { id: null, name: '', keywords: '', level: 1, advice: '' })
  flagDlg.value = true
}
async function saveFlag() {
  flagError.value = !String(flagForm.name || '').trim() ? '请填写危急征象名称。' : !String(flagForm.keywords || '').trim() ? '请填写至少一个命中关键词。' : !String(flagForm.advice || '').trim() ? '请填写命中后的处置建议。' : ''
  if (flagError.value) return
  try {
    await api.post('/admin/red-flags/save', null, { ...flagForm })
    ElMessage.success('已保存'); flagDlg.value = false; await load()
  } catch (err) {
    ElMessage.error(err?.message || '保存失败，请稍后重试')
  }
}

async function del(url, id, label) {
  try {
    await ElMessageBox.confirm(`确认删除该${label}？删除立即生效并影响分诊行为。`, '删除确认', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
    await api.post(url, { id })
    ElMessage.success('已删除'); await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close' || err?.action === 'cancel' || err?.action === 'close') return
    ElMessage.error(err?.message || '删除失败，请稍后重试')
  }
}

onMounted(load)
</script>

<style scoped>
.sym-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
.sym-card { min-width:0;background:var(--vital-panel-soft);border:1px solid var(--vital-line);border-radius:12px;padding:12px;overflow:auto }
.sym-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.sym-head b { font-size: 13px; color: var(--vital-ink); }
.sym-card table { width: 100%; font-size: 12px; }
.sym-card th { text-align: left; color: #8a94a6; font-weight: 500; padding: 4px 6px; border-bottom: 1px solid #e8edf3; }
.sym-card td { padding: 7px 6px; border-bottom: 1px dashed #eef2f7; vertical-align: top; }
.ops { white-space: nowrap; text-align: right; }
.ops .el-button { padding: 0 4px; }
@media (max-width: 1100px) { .sym-grid { grid-template-columns: 1fr; } }
</style>
