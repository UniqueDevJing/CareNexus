<template>
  <section class="workspace registry-workspace tool-registry-studio" aria-label="工具注册表工作区">
    <section class="tool-governance">
      <div><span class="eyebrow">Tool runtime · 受控工具池</span><h2>Agent 工具注册中心</h2><p>管理 Agent 下一次运行可见的工具清单，先核对契约，再开放调用。</p></div>
      <div class="tool-governance-actions"><router-link class="secondary-button" to="/admin/tools/logs">查看调用审计 ↗</router-link><button class="primary-button" type="button" @click="openReg(null)">注册新工具</button></div>
    </section>

    <section class="tool-governance-note"><div><i></i><strong>数据库开关已接入运行时</strong><span>停用工具会从下一次 Agent 的工具清单中移除；人工测试仍会直接调用服务端分发逻辑。</span></div><span class="tool-governance-note__tag">DATABASE SWITCH</span></section>
    <WorkspaceDataContext
      title="工具注册表"
      :detail="lastLoadedAt ? `本页同步于 ${lastLoadedAt} · 当前页面以接口返回为准` : '尚未完成首次同步 · 当前页面以接口返回为准'"
      :status-text="loading ? '正在同步工具' : loadError ? '同步异常，请重新加载' : '来源：工具注册接口 · 可回看调用审计'"
      :state="loading ? 'loading' : loadError ? 'error' : 'ready'"
      aria-label="工具注册表数据上下文"
    />

    <section class="tool-metrics" aria-label="工具运行概览"><div><span>工具总数</span><strong>{{ tools.length }}</strong><small>当前注册表返回</small></div><div><span>Agent 可见</span><strong>{{ enabledCount }}</strong><small>enabled = 1</small></div><div><span>已停用</span><strong>{{ disabledCount }}</strong><small>不会进入下一次工具清单</small></div><div><span>筛选结果</span><strong>{{ filteredTools.length }}</strong><small>{{ filterQuery ? '匹配当前搜索' : '当前全部工具' }}</small></div></section>

    <section class="tool-flow" aria-label="工具上线流程"><div><b>01</b><span><strong>登记能力</strong><small>名称与用途</small></span></div><i>→</i><div><b>02</b><span><strong>检查契约</strong><small>参数与必填项</small></span></div><i>→</i><div><b>03</b><span><strong>人工测试</strong><small>记录 source=manual</small></span></div><i>→</i><div><b>04</b><span><strong>开放调用</strong><small>进入 Agent 工具池</small></span></div></section>

    <section class="tool-toolbar"><label><span>查找工具</span><input v-model="filterQuery" type="search" placeholder="按工具码或名称搜索" /></label><div class="tool-filter" role="group" aria-label="工具状态筛选"><button v-for="item in filters" :key="item.value" :class="{ active: statusFilter === item.value }" type="button" @click="statusFilter = item.value">{{ item.label }}</button></div><button class="text-button" type="button" @click="load">刷新数据</button></section>

    <div v-if="loading" class="surface module-state" role="status">正在同步工具注册表…</div><div v-else-if="loadError" class="surface module-state module-state--error" role="alert"><strong>工具注册表暂时无法加载</strong><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div><section v-else-if="!filteredTools.length" class="surface tool-empty"><span>∅</span><div><strong>{{ tools.length ? '没有符合条件的工具' : '当前没有注册工具' }}</strong><p>{{ tools.length ? '调整搜索词或状态筛选即可返回工具清单。' : '注册一个工具后，它才会出现在 Agent 能力清单中。' }}</p><button class="secondary-button" type="button" @click="tools.length ? clearFilters() : openReg(null)">{{ tools.length ? '清除筛选' : '注册第一个工具' }}</button></div></section>

    <section v-else class="tool-registry-list"><article v-for="(t, i) in filteredTools" :key="t.id" :class="['tool-registry-card', { disabled: !isEnabled(t) }]">
      <header><div class="tool-card-identity"><span class="tool-index">{{ String(i + 1).padStart(2, '0') }}</span><div><code>{{ t.tool_code }}</code><h3>{{ t.name || '未命名工具' }}</h3></div></div><span :class="['tool-state', isEnabled(t) ? 'on' : 'off']"><i></i>{{ isEnabled(t) ? 'Agent 可调用' : '已停用' }}</span></header>
      <p class="tool-card-description">{{ t.description || '暂无能力描述' }}</p>
      <div class="tool-card-contract"><div><span>展示参数</span><strong>{{ schemaFields(t).length }} 个字段</strong></div><div><span>必填字段</span><strong>{{ requiredFields(t) }}</strong></div><div><span>排序</span><strong>{{ t.sort ?? '—' }}</strong></div><small>Agent 实际运行契约由服务端 ToolCenter 固定定义</small></div>
      <div class="tool-parameter-chips"><code v-for="field in schemaFields(t).slice(0, 5)" :key="field.name">{{ field.name }}<i v-if="field.required">*</i></code><span v-if="!schemaFields(t).length">未登记展示参数</span><span v-if="schemaFields(t).length > 5">+{{ schemaFields(t).length - 5 }} 项</span></div>
      <footer><button class="primary-button" type="button" @click="openTest(t)">运行人工测试</button><button class="secondary-button" type="button" @click="openReg(t)">编辑登记</button><button class="text-button" type="button" @click="toggle(t)">{{ isEnabled(t) ? '停用 Agent 调用' : '开放 Agent 调用' }}</button><button class="danger-link" type="button" @click="del(t)">删除</button></footer>
    </article></section>

    <el-dialog v-model="dialog" :title="'人工测试 · ' + (cur?.tool_code || '')" width="620px"><div class="tool-test-context"><strong>{{ cur?.name || '工具' }}</strong><span>{{ isEnabled(cur) ? '当前 Agent 可调用' : '当前已停用，仅允许人工测试' }}</span><small>测试请求会进入工具调用日志，source=manual；结果仅用于验证，不代表 Agent 已成功使用。</small></div><label class="tool-test-field"><span>请求参数 JSON</span><textarea v-model="args" rows="7" spellcheck="false" placeholder='例如：{"keyword":"呼吸"}'></textarea></label><div v-if="testError" class="tool-test-alert" role="alert">{{ testError }}</div><div v-if="result" class="tool-test-result"><header><span :class="['tool-test-result__state', testStatus]">{{ testStatus === 'success' ? '调用返回' : testStatus === 'failed' ? '调用失败' : '调用中' }}</span><small v-if="testDuration !== null">客户端耗时 {{ testDuration }} ms</small></header><pre>{{ result }}</pre></div><template #footer><el-button @click="dialog=false">关闭</el-button><el-button type="primary" :loading="testing" @click="runTest">执行人工测试</el-button></template></el-dialog>

    <el-dialog v-model="regDlg" :title="reg.id ? '编辑工具登记' : '注册新工具'" width="600px"><div class="tool-contract-note"><strong>登记信息与运行契约分开管理</strong><span>当前 Agent 的真实参数 schema 由服务端 ToolCenter 固定；这里的参数 Schema 用于注册表展示和人工核对。</span></div><el-form label-width="100px"><el-form-item label="工具码"><el-input v-model="reg.tool_code" placeholder="如 knowledge_retrieve" /></el-form-item><el-form-item label="显示名称"><el-input v-model="reg.name" placeholder="例如：医学知识检索" /></el-form-item><el-form-item label="能力描述"><el-input v-model="reg.description" placeholder="这段描述会进入工具注册表和模型能力清单" /></el-form-item><el-form-item label="展示参数 Schema"><el-input v-model="reg.param_schema" type="textarea" :rows="6" placeholder='[{"name":"query","type":"string","required":true,"desc":"检索问句"}]' /></el-form-item><el-form-item label="排序"><el-input-number v-model="reg.sort" :min="0" /></el-form-item><el-form-item label="Agent 开放"><el-switch v-model="reg.enabled" :active-value="1" :inactive-value="0" /></el-form-item></el-form><template #footer><el-button @click="regDlg=false">取消</el-button><el-button type="primary" @click="saveReg">保存登记</el-button></template></el-dialog>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'

const tools = ref([]); const loading = ref(false); const loadError = ref(''); const lastLoadedAt = ref(''); const dialog = ref(false); const regDlg = ref(false); const cur = ref(null); const args = ref('{}'); const result = ref(''); const testError = ref(''); const testStatus = ref('idle'); const testing = ref(false); const testDuration = ref(null); const filterQuery = ref(''); const statusFilter = ref('all')
const reg = reactive({ id: null, tool_code: '', name: '', description: '', param_schema: '[]', enabled: 1, sort: 70 })
const filters = [{ value: 'all', label: '全部' }, { value: 'enabled', label: 'Agent 可调用' }, { value: 'disabled', label: '已停用' }]
const enabledCount = computed(() => tools.value.filter(isEnabled).length); const disabledCount = computed(() => tools.value.length - enabledCount.value)
const filteredTools = computed(() => { const q = filterQuery.value.trim().toLowerCase(); return tools.value.filter(tool => { const statusMatch = statusFilter.value === 'all' || (statusFilter.value === 'enabled' ? isEnabled(tool) : !isEnabled(tool)); const textMatch = !q || `${tool.tool_code || ''} ${tool.name || ''} ${tool.description || ''}`.toLowerCase().includes(q); return statusMatch && textMatch }) })
function isEnabled(tool) { return !!tool && Number(tool.enabled) === 1 }
function schemaFields(tool) { try { const fields = JSON.parse(tool?.param_schema || '[]'); return Array.isArray(fields) ? fields.filter(field => field && field.name) : [] } catch (_) { return [] } }
function requiredFields(tool) { return schemaFields(tool).filter(field => field.required).length }
function clearFilters() { filterQuery.value = ''; statusFilter.value = 'all' }
function formatLoadedAt(date = new Date()) { return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
async function load() { loading.value = true; loadError.value = ''; lastLoadedAt.value = ''; tools.value = []; try { tools.value = await api.get('/admin/tools') || []; lastLoadedAt.value = formatLoadedAt() } catch (e) { loadError.value = e.response?.data?.msg || e.message || '工具注册表加载失败'; ElMessage.error(loadError.value) } finally { loading.value = false } }
async function toggle(tool) { try { await api.post('/admin/tools/toggle', { id: tool.id }); ElMessage.success(`${tool.tool_code} 已${isEnabled(tool) ? '停用' : '开放 Agent 调用'}`); await load() } catch (e) { ElMessage.error(e.response?.data?.msg || e.message || '工具状态更新失败') } }
function openTest(tool) { cur.value = tool; args.value = '{}'; result.value = ''; testError.value = ''; testStatus.value = 'idle'; testing.value = false; testDuration.value = null; dialog.value = true }
async function runTest() { if (!cur.value) return; testError.value = ''; result.value = ''; testStatus.value = 'running'; testing.value = true; const started = performance.now(); try { let parsed = {}; try { parsed = JSON.parse(args.value || '{}') } catch (_) { testError.value = '参数不是合法 JSON。'; testStatus.value = 'failed'; return } if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') { testError.value = '工具参数必须是 JSON 对象。'; testStatus.value = 'failed'; return }; const response = await api.post('/admin/tools/test', { code: cur.value.tool_code }, parsed); result.value = typeof response.result === 'string' ? response.result : JSON.stringify(response.result, null, 2); testStatus.value = /"error"\s*:/.test(result.value) ? 'failed' : 'success' } catch (e) { testError.value = e.response?.data?.msg || e.message || '人工测试失败'; testStatus.value = 'failed'; ElMessage.error(testError.value) } finally { testDuration.value = Math.round(performance.now() - started); testing.value = false } }
function openReg(tool) { Object.assign(reg, tool ? { id: tool.id, tool_code: tool.tool_code, name: tool.name, description: tool.description, param_schema: tool.param_schema || '[]', enabled: Number(tool.enabled) === 1 ? 1 : 0, sort: tool.sort } : { id: null, tool_code: '', name: '', description: '', param_schema: '[]', enabled: 1, sort: 70 }); regDlg.value = true }
async function saveReg() { if (!reg.tool_code.trim() || !reg.name.trim() || !reg.description.trim()) { ElMessage.warning('工具码、显示名称和能力描述不能为空'); return }; try { const schema = JSON.parse(reg.param_schema || '[]'); if (!Array.isArray(schema)) throw new Error('参数 Schema 必须是 JSON 数组'); } catch (e) { ElMessage.error(e.message || '参数 Schema 不是合法 JSON'); return }; try { await api.post('/admin/tools/save', null, { ...reg, tool_code: reg.tool_code.trim(), name: reg.name.trim(), description: reg.description.trim() }); ElMessage.success('工具登记已保存'); regDlg.value = false; await load() } catch (e) { ElMessage.error(e.response?.data?.msg || e.message || '工具保存失败') } }
async function del(tool) { try { await ElMessageBox.confirm(`确认删除工具「${tool.name || tool.tool_code}」？删除后 Agent 不再看到它，历史调用日志仍保留。`, '删除工具登记', { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' }); await api.post('/admin/tools/delete', { id: tool.id }); ElMessage.success('工具登记已删除'); await load() } catch (e) { if (e !== 'cancel' && e !== 'close') ElMessage.error(e.response?.data?.msg || e.message || '工具删除失败') } }
onMounted(load)
</script>
