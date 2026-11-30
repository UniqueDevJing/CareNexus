<template>
  <section :class="['workspace module-workspace', { 'precision-calm-execution': mode === 'agentRuns' || mode === 'toolLogs', 'precision-calm-prompts': mode === 'prompts' }]" :aria-label="title">
    <section class="page-intro"><div><span class="eyebrow">{{ kicker }}</span><h2>{{ title }}</h2><p>{{ description }}</p></div><button class="secondary-button" @click="load">刷新数据</button></section>
    <section v-if="mode === 'prompts'" class="prompt-governance"><div><span class="eyebrow">Prompt runtime · 当前运行模板</span><strong>先检查变量，再保存到绑定模型</strong><small>当前后端将模板保存在对话模型配置中；页面不伪造历史版本和评估分数。</small></div><div class="prompt-governance-status"><i></i><span>{{ dirtyPromptCount ? `${dirtyPromptCount} 个模板有未保存修改` : '所有模板与运行配置一致' }}</span><small>生产发布前建议先完成代表性样例评估</small></div></section>
    <section v-if="mode === 'prompts'" class="prompt-runtime-strip" aria-label="Prompt 运行概览"><div><span>绑定模型</span><strong>{{ prompts.length }}</strong><small>当前接口返回</small></div><div><span>变量数量</span><strong>{{ variableCount }}</strong><small>从模板实时解析</small></div><div><span>未保存</span><strong>{{ dirtyPromptCount }}</strong><small>需要人工确认</small></div><div><span>发布状态</span><strong>{{ dirtyPromptCount ? '编辑中' : '稳定' }}</strong><small>当前实例</small></div></section>
    <section v-if="mode === 'prompts'" class="prompt-release-rail" aria-label="Prompt 发布流程"><div><b>01</b><span><strong>编辑模板</strong><small>只修改当前草稿</small></span></div><i>→</i><div><b>02</b><span><strong>检查变量</strong><small>避免运行时缺参</small></span></div><i>→</i><div><b>03</b><span><strong>保存运行配置</strong><small>下一次 Agent 调用生效</small></span></div></section>
<section v-if="mode === 'prompts'" class="prompt-stage"><div v-if="loading" class="surface module-state" role="status">正在同步模型配置…</div><div v-else-if="loadError" class="surface module-state module-state--error" role="alert"><strong>模型配置暂时无法加载</strong><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div><div v-else-if="!prompts.length" class="prompt-empty"><span>∅</span><div><strong>当前没有可编辑的对话模型 Prompt</strong><p>先在模型配置页登记并启用 CHAT 模型，再回到这里维护运行模板。</p><router-link class="secondary-button" to="/admin/aiconfig">打开模型配置</router-link></div></div><article v-else v-for="p in prompts" :key="p.name" class="prompt-editor"><header><div><span class="eyebrow">提示词模板 · Prompt template</span><h3>{{ p.name }}</h3><p>{{ p.description }}</p></div><span :class="['prompt-state', p.dirty ? 'draft' : 'stable']"><i></i>{{ p.dirty ? '未保存修改' : '当前运行版本' }}</span></header><div class="prompt-binding"><span>{{ p.modelRow?.provider || 'Provider 未指定' }}</span><code>{{ p.modelRow?.model || '模型未指定' }}</code><span>{{ Number(p.modelRow?.enabled) === 1 ? '已启用' : '未启用' }}</span></div><label class="prompt-field"><span>System template <small>支持 &#123;&#123;variable&#125;&#125; 形式的运行变量</small></span><textarea v-model="p.template" rows="12" spellcheck="false" @input="markPromptDirty(p)"></textarea></label><div v-if="p.error" class="prompt-form-alert" role="alert"><strong>保存前需要修正模板</strong><span>{{ p.error }}</span></div><div class="prompt-variable-row"><span>识别到的变量</span><template v-if="p.variables.length"><code v-for="variable in p.variables" :key="variable">{{ variable }}</code></template><small v-else>未发现变量，当前模板将只接收固定文本。</small></div><footer><span class="prompt-save-note">{{ p.dirty ? '修改尚未写入运行配置' : '已与模型配置中的当前模板同步' }}</span><div><button class="secondary-button" type="button" :disabled="!p.dirty" @click="resetPrompt(p)">撤销修改</button><button class="primary-button" type="button" :disabled="!p.dirty || p.saving" @click="savePrompt(p)">{{ p.saving ? '保存中…' : '保存到运行配置' }}</button></div></footer></article></section>
    <section v-else-if="mode === 'knowledgeDocs' || mode === 'knowledgeChunks'" class="surface module-table-card"><header class="panel-head"><div><span class="eyebrow">知识检索 · {{ mode === 'knowledgeDocs' ? 'Documents' : 'Chunks' }}</span><h3>{{ mode === 'knowledgeDocs' ? '知识文档' : '知识片段' }}</h3></div><span class="panel-note">{{ docs.length }} 条记录</span></header><div v-if="loading" class="module-state" role="status">正在同步知识库数据…</div><div v-else-if="loadError" class="module-state module-state--error" role="alert"><strong>知识库数据暂时无法加载</strong><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div><div v-else-if="!docs.length" class="module-state">当前知识库没有可展示记录。</div><div v-else class="table-scroll"><table><thead><tr><th>文档名称</th><th>知识库</th><th>切片数</th><th>向量化</th><th>更新时间</th><th>详情</th></tr></thead><tbody><tr v-for="d in docs" :key="d.id"><td><strong>{{ d.title || d.name }}</strong><small>{{ d.file_name || '结构化内容' }}</small></td><td>{{ d.base_name || '医学知识库' }}</td><td>{{ d.chunk_count || d.chunks || '—' }}</td><td><span class="chip ok">已向量化</span></td><td>{{ d.update_time || d.updated_at || '实时' }}</td><td><button class="text-button" type="button" @click="openDetail(d)">查看详情</button></td></tr></tbody></table></div></section>
    <section v-else-if="mode === 'knowledgeSearch'" class="surface retrieval-module"><header class="panel-head"><div><span class="eyebrow">检索验证 · Retrieval</span><h3>向量化与检索</h3></div><span class="panel-note">按知识库收窄候选 · Top K</span></header><div class="retrieval-search"><input v-model="query" placeholder="输入医学问题，例如：哮喘急性发作如何处理？" @keyup.enter="search"><button class="primary-button" :disabled="searching" @click="search">{{ searching ? '检索中…' : '执行检索' }}</button></div><div v-if="searchError" class="module-state module-state--error" role="alert"><span>{{ searchError }}</span><button class="text-button" type="button" @click="search">重试</button></div><div class="retrieval-results"><article v-for="(hit, i) in hits" :key="i"><header><span>结果 {{ String(i + 1).padStart(2, '0') }}</span><b>{{ hit.score || '—' }}</b></header><p>{{ hit.content || hit.text }}</p><span class="score-bar"><i :style="{width: `${Math.min(Number(hit.score || 0) * 100, 100)}%`}"></i></span></article><div v-if="searched && !searchError && !hits.length" class="retrieval-placeholder">暂无命中片段</div></div></section>
    <section v-else-if="mode === 'toolLogs' || mode === 'agentRuns'" class="execution-records">
      <section class="execution-metrics" aria-label="执行记录摘要">
        <article class="execution-metric"><span>记录总数 <em>TRACE</em></span><strong>{{ rows.length }}</strong><small>当前接口返回的记录</small></article>
        <article class="execution-metric execution-metric--ok"><span>完成记录 <em>SUCCESS</em></span><strong>{{ successCount }}</strong><small>状态为成功或完成</small></article>
        <article :class="['execution-metric', { 'execution-metric--risk': attentionCount > 0 }]" aria-live="polite"><span>需关注 <em>REVIEW</em></span><strong>{{ attentionCount }}</strong><small>{{ attentionCount ? '建议打开详情核对原因' : '当前没有异常状态' }}</small></article>
        <article class="execution-metric"><span>平均耗时 <em>LATENCY</em></span><strong>{{ averageDuration }}<i>ms</i></strong><small>仅基于有耗时字段的记录</small></article>
      </section>
      <section class="execution-layout">
        <article class="surface execution-feed">
          <header class="panel-head"><div><span class="eyebrow">{{ mode === 'toolLogs' ? '工具调用 · Tool log' : '运行回放 · Agent trace' }}</span><h3>{{ mode === 'toolLogs' ? '工具调用日志' : 'Agent 执行时间线' }}</h3><p class="panel-note">每条记录保留状态、来源、耗时和原始详情，便于从异常回到一次具体运行。</p></div><span class="execution-count">{{ filteredRows.length }} / {{ rows.length }}</span></header>
          <div class="execution-filters" role="group" aria-label="记录筛选"><button v-for="filter in executionFilters" :key="filter.value" :class="{ active: executionFilter === filter.value }" type="button" @click="executionFilter = filter.value">{{ filter.label }} <span>{{ filterCount(filter.value) }}</span></button></div>
          <div v-if="loading" class="module-state" role="status">正在同步运行记录…</div><div v-else-if="loadError" class="module-state module-state--error" role="alert"><strong>运行记录暂时无法加载</strong><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div><div v-else-if="!rows.length" class="execution-empty"><span>∅</span><strong>当前没有可展示记录</strong><p>当 Agent 或工具产生一次运行后，这里会保留可回放的状态和上下文。</p></div><div v-else-if="!filteredRows.length" class="execution-empty"><span>⌁</span><strong>没有符合条件的记录</strong><p>切换筛选条件即可返回全部执行记录。</p></div><div v-else class="execution-list"><button v-for="r in filteredRows" :key="r.id || r.run_id" class="execution-row" type="button" @click="openDetail(r)"><span :class="['execution-state', isSuccessful(r) ? 'ok' : 'risk']" aria-hidden="true"></span><span class="execution-primary"><strong>{{ recordName(r) }}</strong><small>{{ r.source || r.final_department_name || '系统运行' }}</small></span><span class="execution-status" :class="{ 'execution-status--risk': !isSuccessful(r) }">{{ statusLabel(r) }}</span><span class="execution-meta"><b>{{ duration(r) }} ms</b><small>{{ r.create_time || '实时记录' }}</small></span><span class="execution-action">查看详情 <i>↗</i></span></button></div>
        </article>
        <aside class="surface execution-guide"><span class="eyebrow">Traceability / 可追踪性</span><h3>从一次运行回到可核验事实</h3><p>记录状态本身不是临床结论。异常运行应结合原始输入、模型版本、工具调用和人工复核记录判断。</p><div class="execution-guide-list"><div><b>01</b><span><strong>先看状态</strong><small>区分成功、失败和未完成。</small></span></div><div><b>02</b><span><strong>再看耗时</strong><small>定位慢调用或外部依赖。</small></span></div><div><b>03</b><span><strong>最后看详情</strong><small>保留原始字段供审计。</small></span></div></div></aside>
      </section>
    </section>
    <section v-else class="surface"><div class="module-note-grid"><div><span class="eyebrow">运营能力 · Care operations</span><h3>模块已接入</h3><p>管理、知识库、Agent 与观测能力已按产品业务域拆分，可独立访问和审计。</p></div><router-link class="primary-button" to="/admin/dashboard">打开运营看板</router-link></div></section>
    <el-dialog v-model="detailVisible" title="调用详情" width="620px"><pre class="readout">{{ JSON.stringify(detail, null, 2) }}</pre></el-dialog>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'

const props = defineProps({ mode: { type: String, default: 'prompts' } })
const mode = computed(() => props.mode)
const titles = { prompts: 'Prompt模板', knowledgeDocs: '知识文档', knowledgeChunks: '知识片段', knowledgeSearch: '向量化与检索', toolLogs: '工具调用日志', agentRuns: 'Agent执行时间线' }
const title = computed(() => titles[mode.value] || 'AI能力模块')
const kicker = computed(() => mode.value.startsWith('knowledge') ? '医学知识库 / RAG' : mode.value.startsWith('tool') || mode.value.startsWith('agent') ? 'Agent工具中心 / OBSERVABILITY' : 'AI能力配置')
const description = computed(() => ({ prompts: '把变量、版本和用途放在一个可审计的配置页面。', knowledgeDocs: '上传后的原始文档与解析状态。', knowledgeChunks: '文档切片、向量化状态与召回准备度。', knowledgeSearch: '用真实检索结果验证进入 Agent 上下文的知识片段。', toolLogs: '成功失败都留痕，停用工具后可追溯调用变化。', agentRuns: '按运行实例回放分诊 Agent 的步骤、工具与耗时。' }[mode.value] || 'AI 管理模块'))
const prompts = ref([{ name: '预问诊与分诊 Agent', description: '症状理解、风险识别与科室推荐。', template: '请基于患者症状{{symptoms}}，输出结构化分诊建议。', originalTemplate: '请基于患者症状{{symptoms}}，输出结构化分诊建议。', variables: ['{{symptoms}}'], modelRow: null, dirty: false, saving: false, error: '' }])
const docs = ref([]); const rows = ref([]); const hits = ref([]); const query = ref(''); const searched = ref(false); const detailVisible = ref(false); const detail = ref(null)
const loading = ref(false); const loadError = ref(''); const searching = ref(false); const searchError = ref('')
const executionFilter = ref('all')
const executionFilters = [{ value: 'all', label: '全部' }, { value: 'success', label: '已完成' }, { value: 'attention', label: '需关注' }]
const filteredRows = computed(() => executionFilter.value === 'all' ? rows.value : rows.value.filter(row => executionFilter.value === (isSuccessful(row) ? 'success' : 'attention')))
const successCount = computed(() => rows.value.filter(isSuccessful).length)
const attentionCount = computed(() => rows.value.length - successCount.value)
const averageDuration = computed(() => { const values = rows.value.map(row => Number(row.cost_ms ?? row.duration_ms)).filter(Number.isFinite); return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0 })
const dirtyPromptCount = computed(() => prompts.value.filter(prompt => prompt.dirty).length)
const variableCount = computed(() => prompts.value.reduce((count, prompt) => count + prompt.variables.length, 0))
function listOrEmpty(value) { return Array.isArray(value) ? value.filter(Boolean) : [] }
function extractVariables(template) { return [...new Set(String(template || '').match(/\{\{\s*[\w.-]+\s*\}\}/g) || [])] }
function markPromptDirty(prompt) { prompt.variables = extractVariables(prompt.template); prompt.error = ''; prompt.dirty = prompt.template !== prompt.originalTemplate }
function resetPrompt(prompt) { prompt.template = prompt.originalTemplate; prompt.variables = extractVariables(prompt.template); prompt.error = ''; prompt.dirty = false }
function isSuccessful(row) { return ['SUCCESS', 'DONE', 'COMPLETED', '成功', '完成'].includes(String(row?.status || '').toUpperCase()) }
function statusLabel(row) { return isSuccessful(row) ? '已完成' : (row?.status || '需关注') }
function recordName(row) { return mode.value === 'toolLogs' ? (row.tool_code || row.tool_name || '未命名工具') : `Run #${row.run_id || row.id || '—'}` }
function duration(row) { const value = Number(row?.cost_ms ?? row?.duration_ms); return Number.isFinite(value) ? value : 0 }
function filterCount(value) { return value === 'all' ? rows.value.length : value === 'success' ? successCount.value : attentionCount.value }
async function load() {
  loading.value = true
  loadError.value = ''
  docs.value = []
  rows.value = []
  detailVisible.value = false
  detail.value = null
  try {
    if (mode.value === 'prompts') { const models = listOrEmpty(await api.get('/admin/ai-models')); prompts.value = models.filter(m => m.purpose === 'CHAT').map(m => { const template = m.prompt_template || '请基于患者症状{{symptoms}}输出结构化、可核验的医疗建议。'; return { name: `${m.name || m.model} · Prompt`, description: '症状理解、风险识别与科室推荐。', template, originalTemplate: template, variables: extractVariables(template), modelRow: m, dirty: false, saving: false, error: '' } }) }
    else if (mode.value === 'knowledgeDocs' || mode.value === 'knowledgeChunks') { const bases = listOrEmpty(await api.get('/admin/knowledge/bases')); docs.value = bases.length ? listOrEmpty(await api.get('/admin/knowledge/docs', { baseId: bases[0].id })) : [] }
    else if (mode.value === 'agentRuns') rows.value = listOrEmpty(await api.get('/admin/dashboard/runs'))
    else if (mode.value === 'toolLogs') { const runs = listOrEmpty(await api.get('/admin/dashboard/runs')); rows.value = runs.length ? listOrEmpty(await api.get('/admin/dashboard/tool-logs', { runId: runs[0].run_id })) : [] }
  } catch (e) { loadError.value = e.response?.data?.msg || e.message || '加载失败'; ElMessage.error(loadError.value) }
  finally { loading.value = false }
}
async function search() { searched.value = true; searching.value = true; searchError.value = ''; hits.value = []; try { hits.value = await api.get('/admin/knowledge/retrieve', { q: query.value, topK: 6 }) } catch (e) { searchError.value = e.response?.data?.msg || e.message || '检索失败'; ElMessage.error(searchError.value) } finally { searching.value = false } }
async function savePrompt(p) {
  if (!p.modelRow) return
  const text = String(p.template || '').trim()
  p.error = !text ? 'Prompt 不能为空。' : /\{\{[^}]*$|^[^{]*\}\}/.test(text) ? '变量括号不完整，请检查 {{variable}} 写法。' : ''
  if (p.error) return
  p.saving = true
  try { await api.post('/admin/ai-models/save', null, { ...p.modelRow, prompt_template: p.template }); p.originalTemplate = p.template; p.dirty = false; ElMessage.success(`${p.name} 已保存，下一次 Agent 调用立即生效`) }
  catch (e) { p.error = e.response?.data?.msg || e.message || 'Prompt 保存失败'; ElMessage.error(p.error) }
  finally { p.saving = false }
}
function openDetail(r) { detail.value = r; detailVisible.value = true }
onMounted(load)
</script>
