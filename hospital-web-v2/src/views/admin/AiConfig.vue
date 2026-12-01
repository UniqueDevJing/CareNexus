<template>
  <section class="workspace model-workspace precision-calm-models" aria-label="AI 模型配置工作区">
    <section class="page-intro"><div><span class="eyebrow">模型运行 · Model runtime</span><h2>AI 模型与提示词</h2><p>把对话模型和向量模型作为可解释的运行时资源管理：先确认用途、凭据和状态，再让配置进入临床工作流。</p></div><button class="primary-button" @click="openNew">新增模型配置</button></section>
    <section class="model-governance"><div><span class="eyebrow">运行治理 · Runtime governance</span><strong>配置可以热更新，密钥不能进浏览器</strong><small>页面只维护模型元数据；凭据由服务端环境变量注入，连通测试也经由服务端完成。</small></div><div class="model-governance-status"><i></i><span>{{ credentialCount ? `${credentialCount} 个配置已接入凭据` : '等待服务端凭据' }}</span><small>配置改变会影响下一次 Agent 调用</small></div></section>
    <WorkspaceDataContext
      title="模型运行资源"
      :detail="lastLoadedAt ? `本页同步于 ${lastLoadedAt} · 密钥状态只来自服务端` : '尚未完成首次同步 · 密钥状态只来自服务端'"
      :status-text="loading ? '正在同步模型' : loadError ? '同步异常，请重新加载' : '来源：模型配置接口 · 密钥不进入浏览器'"
      :state="loading ? 'loading' : loadError ? 'error' : 'ready'"
      aria-label="模型运行资源数据上下文"
    />
    <section class="model-runtime-strip" aria-label="模型运行概览">
      <div><span>运行资源</span><strong>{{ models.length }}</strong><small>已登记模型</small></div>
      <div><span>对话模型</span><strong>{{ chatCount }}</strong><small>CHAT 路由</small></div>
      <div><span>向量模型</span><strong>{{ embeddingCount }}</strong><small>EMBEDDING 检索</small></div>
      <div><span>已启用</span><strong>{{ enabledCount }}</strong><small>当前可被调用</small></div>
    </section>
    <div v-if="loading" class="surface module-state" role="status">正在同步模型配置…</div><div v-else-if="loadError" class="surface module-state module-state--error" role="alert"><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div>
    <section v-else class="model-stage">
      <div v-if="!models.length" class="model-empty"><span class="model-empty-mark">◎</span><div><strong>还没有运行时模型</strong><p>先登记一个对话模型，再把连通测试结果带入真实预问诊流程。</p></div></div>
      <article v-for="m in models" :key="m.id" :class="['model-card', { disabled: !m.enabled }]">
        <header><span class="provider-mark">{{ (m.provider || 'AI').slice(0, 2).toUpperCase() }}</span><div class="model-card-state"><span :class="['tool-state', Number(m.enabled) === 1 ? 'on' : 'off']"><i></i>{{ Number(m.enabled) === 1 ? '运行中' : '未启用' }}</span><small :class="['credential-state', Number(m.has_api_key) === 1 ? 'ready' : 'missing']">{{ Number(m.has_api_key) === 1 ? '服务端凭据已配置' : '未检测到凭据' }}</small></div></header>
        <span class="eyebrow">{{ purposeText(m.purpose) }} · {{ m.provider || '未指定 Provider' }}</span><h3>{{ m.name || '未命名模型' }}</h3><code>{{ m.model || '未指定模型名' }}</code>
        <div class="model-endpoint"><span>接口地址 · API endpoint</span><p>{{ m.base_url }}</p></div>
        <div class="model-capabilities"><span>{{ m.purpose === 'CHAT' ? '多轮对话' : '语义向量' }}</span><span>运行时热更新</span><span v-if="m.prompt_template">自定义 Prompt</span><span v-if="m.sort !== undefined">优先级 {{ m.sort }}</span></div>
        <footer><button class="secondary-button" @click="openEdit(m)">编辑配置</button><button class="text-button" :disabled="m.purpose !== 'CHAT' || testBusy" @click="test(m)">{{ testBusy && testing.model === m.model ? '测试中…' : '连通测试 →' }}</button></footer>
      </article>
      <button class="model-card model-card--new" @click="openNew"><span>＋</span><b>连接另一个模型</b><small>兼容 OpenAI 风格接口</small></button>
    </section>

    <el-dialog v-model="dlg" :title="form.id ? '编辑配置' : '新增配置'" width="620px">
      <div v-if="formError" class="model-form-alert" role="alert"><strong>保存前需要补齐运行参数</strong><span>{{ formError }}</span></div>
      <div class="model-secret-note"><i></i><span>API Key 不在此页面保存或回显。系统会从服务端环境变量读取凭据。</span></div>
      <el-form label-width="110px">
        <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="用途">
          <el-select v-model="form.purpose" style="width:100%">
            <el-option label="CHAT 对话" value="CHAT" /><el-option label="EMBEDDING 向量" value="EMBEDDING" />
          </el-select>
        </el-form-item>
        <el-form-item label="Provider"><el-input v-model="form.provider" placeholder="dashscope / deepseek / openai" /></el-form-item>
        <el-form-item label="Base URL"><el-input v-model="form.base_url" placeholder="https://provider.example/v1" /></el-form-item>
        <el-form-item label="模型名"><el-input v-model="form.model" placeholder="qwen-flash / text-embedding-v3" /></el-form-item>
        <el-form-item label="Prompt 模板">
          <el-input v-model="form.prompt_template" type="textarea" :rows="4"
                    placeholder="分诊 Agent 的系统提示词（留空则用代码内置默认值）" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="form.enabled" :active-value="1" :inactive-value="0" />
        </el-form-item>
        <el-form-item label="排序"><el-input-number v-model="form.sort" :min="0" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="testDlg" title="连通性测试结果" width="480px">
      <div class="model-test-intro"><span class="eyebrow">Server-side probe</span><p>测试请求由后端发起，不会把密钥暴露给浏览器。</p></div>
      <el-descriptions :column="1" border>
        <el-descriptions-item label="模型">{{ testing.model }}</el-descriptions-item>
        <el-descriptions-item label="结果">
          <el-tag :type="testing.pending ? 'warning' : testing.ok ? 'success' : 'danger'">{{ testing.pending ? '测试中' : testing.ok ? '连通正常' : '连通失败' }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="耗时">{{ testing.ms }} ms</el-descriptions-item>
        <el-descriptions-item label="模型回复">{{ testing.reply }}</el-descriptions-item>
      </el-descriptions>
    </el-dialog>
  </section>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'

const models = ref([])
const loading = ref(false)
const loadError = ref('')
const lastLoadedAt = ref('')
const formError = ref('')
const testBusy = ref(false)
const dlg = ref(false)
const form = reactive({})
const testDlg = ref(false)
const testing = reactive({ model: '', ok: false, pending: false, ms: 0, reply: '' })

const chatCount = computed(() => models.value.filter(m => m.purpose === 'CHAT').length)
const embeddingCount = computed(() => models.value.filter(m => m.purpose === 'EMBEDDING').length)
const enabledCount = computed(() => models.value.filter(m => Number(m.enabled) === 1).length)
const credentialCount = computed(() => models.value.filter(m => Number(m.has_api_key) === 1).length)
function listOrEmpty(value) { return Array.isArray(value) ? value.filter(Boolean) : [] }
function purposeText(purpose) { return purpose === 'EMBEDDING' ? '向量模型' : '对话模型' }

function formatLoadedAt(date = new Date()) { return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
async function load() { loading.value = true; loadError.value = ''; lastLoadedAt.value = ''; models.value = []; try { models.value = listOrEmpty(await api.get('/admin/ai-models')); lastLoadedAt.value = formatLoadedAt() } catch (e) { loadError.value = e.response?.data?.msg || e.message || '模型配置加载失败'; ElMessage.error(loadError.value) } finally { loading.value = false } }
onMounted(load)

function openNew() {
  formError.value = ''
  Object.keys(form).forEach(k => delete form[k])
  Object.assign(form, { name: '', provider: 'dashscope', purpose: 'CHAT', enabled: 1, sort: 40,
    base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: '', prompt_template: '' })
  dlg.value = true
}
function openEdit(row) {
  formError.value = ''
  Object.keys(form).forEach(k => delete form[k])
  Object.assign(form, { ...row })
  dlg.value = true
}
async function save() {
  formError.value = !String(form.name || '').trim() ? '请填写配置名称。' : !String(form.provider || '').trim() ? '请填写 Provider。' : !String(form.base_url || '').trim() ? '请填写 Base URL。' : !/^https?:\/\//i.test(String(form.base_url || '').trim()) ? 'Base URL 必须以 http:// 或 https:// 开头。' : !String(form.model || '').trim() ? '请填写模型名。' : ''
  if (formError.value) return
  try { await api.post('/admin/ai-models/save', null, form); ElMessage.success('已保存'); dlg.value = false; await load() }
  catch (e) { ElMessage.error(e.response?.data?.msg || e.message || '模型配置保存失败') }
}
async function test(row) {
  testBusy.value = true
  testing.model = row.model; testing.ok = false; testing.pending = true; testing.ms = 0; testing.reply = '正在通过服务端发起测试…'; testDlg.value = true
  try { const r = await api.post('/admin/ai-models/test', null, { base_url: row.base_url, model: row.model, purpose: row.purpose }); testing.ok = Boolean(r.ok); testing.ms = r.ms || 0; testing.reply = r.reply || (r.ok ? '服务端已收到模型响应。' : '模型未返回有效响应。') }
  catch (e) { testing.reply = e.response?.data?.msg || e.message || '连接测试失败' }
  finally { testing.pending = false; testBusy.value = false }
}
</script>
