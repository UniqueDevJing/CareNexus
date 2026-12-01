<template>
  <section class="workspace knowledge-workspace knowledge-studio" aria-label="医学知识库工作区">
    <section class="knowledge-governance">
      <div>
        <span class="eyebrow">Evidence ledger · 证据账本</span>
        <h2>医学知识工作室</h2>
        <p>让每一段进入 Agent 上下文的内容，都能回到来源、审核状态和检索命中。</p>
      </div>
      <div class="knowledge-governance-status"><i></i><span>{{ bases.length ? `${verifiedDocs} 份资料已完成来源核验` : '等待接入知识库' }}</span><small>{{ bases.length ? '未核验资料不会进入默认临床检索' : '先初始化知识库，再开始登记可信来源' }}</small></div>
    </section>

    <WorkspaceDataContext
      title="医学证据账本"
      :detail="lastLoadedAt ? `本页同步于 ${lastLoadedAt} · 未核验资料不会进入默认临床检索` : '尚未完成首次同步 · 未核验资料不会进入默认临床检索'"
      :status-text="loading ? '正在同步知识库' : loadError ? '同步异常，请重新加载' : '来源：知识库接口 · 可回到来源核验'"
      :state="loading ? 'loading' : loadError ? 'error' : 'ready'"
      aria-label="医学知识库数据上下文"
    />
    <section class="knowledge-metrics" aria-label="知识库概览">
      <div><span>知识库</span><strong>{{ bases.length }}</strong><small>当前接口返回</small></div><div><span>文档总数</span><strong>{{ docs.length }}</strong><small>{{ currentBase?.name || '尚未选择资料库' }}</small></div><div><span>待审核</span><strong>{{ pendingDocs }}</strong><small>需要来源或临床复核</small></div><div><span>可检索</span><strong>{{ verifiedDocs }}</strong><small>来源已核验 / 医生已审核</small></div>
    </section>

    <section class="knowledge-process" aria-label="知识进入检索的流程">
      <div class="knowledge-process-step"><b>01</b><span><strong>登记来源</strong><small>机构、链接、版本</small></span></div><i>→</i><div class="knowledge-process-step"><b>02</b><span><strong>完成审核</strong><small>管理员与医生确认</small></span></div><i>→</i><div class="knowledge-process-step"><b>03</b><span><strong>生成向量</strong><small>片段准备好检索</small></span></div><i>→</i><div class="knowledge-process-step"><b>04</b><span><strong>验证召回</strong><small>检查真实上下文</small></span></div>
    </section>

    <div v-if="loading" class="surface module-state" role="status">正在同步知识库…</div>
    <div v-else-if="loadError" class="surface module-state module-state--error" role="alert"><strong>知识库暂时无法加载</strong><span>{{ loadError }}</span><button class="text-button" type="button" @click="loadBases">重新加载</button></div>
    <section v-else-if="!bases.length" class="surface knowledge-empty"><span class="knowledge-empty-mark">∅</span><div><span class="eyebrow">Knowledge base · 未初始化</span><h3>还没有可管理的知识库</h3><p>当前后端返回 0 个知识库，因此上传、审核和检索入口暂不可用。先初始化一个知识库后，这里会自动承接完整证据流程。</p><button class="secondary-button" type="button" @click="loadBases">重新检查</button></div></section>

    <section v-else class="knowledge-layout">
      <aside class="surface knowledge-library">
        <header class="knowledge-panel-head"><div><span class="eyebrow">Source library · 资料库</span><h3>资料库</h3></div><strong>{{ docs.length }}</strong></header>
        <label class="knowledge-select-label">当前知识库<el-select v-model="baseId" placeholder="选择知识库" style="width:100%" @change="loadDocs"><el-option v-for="b in bases" :key="b.id" :label="b.name" :value="b.id" /></el-select></label>
        <div class="knowledge-base-note"><strong>{{ currentBase?.name || '未选择' }}</strong><span>{{ currentBase?.description || '按业务域组织可追溯的医学资料。' }}</span><small>{{ pendingDocs ? `${pendingDocs} 份资料等待审核` : '当前资料库没有待审核文档' }}</small></div>
        <div class="document-list" aria-label="知识文档列表"><article v-for="d in docs" :key="d.id" class="knowledge-doc" :class="{ selected: selectedDoc?.id === d.id }" tabindex="0" @click="selectDoc(d)" @keydown.enter="selectDoc(d)"><span class="doc-icon">DOC</span><div><b>{{ d.title }}</b><small>{{ sourceLabel(d) }} · {{ versionLabel(d) }}</small><small>#{{ d.id }} · {{ reviewLabel(d.review_status) }}</small></div><i :class="statusClass(d.review_status)"></i></article><div v-if="!docs.length" class="empty-inline">当前资料库尚无文档</div></div>
      </aside>

      <main class="knowledge-main">
        <article class="surface knowledge-ingest"><header class="knowledge-panel-head"><div><span class="eyebrow">Ingest · 内容入库</span><h3>添加一份可追溯资料</h3><p>新内容默认进入待审核状态，完成来源登记后才会参与临床检索。</p></div><span class="knowledge-boundary">默认不进入临床检索</span></header><div class="ingest-fields"><label>文档标题<el-input v-model="newTitle" placeholder="例如：成人哮喘诊疗指南" /></label><label>结构化内容<el-input v-model="newContent" type="textarea" :rows="7" placeholder="粘贴可信医学资料，系统会生成可检索片段…" /></label></div><div class="ingest-actions"><el-upload :show-file-list="false" accept=".txt,.md" :auto-upload="false" :on-change="onFilePick" :disabled="!baseId"><button class="secondary-button" type="button" :disabled="!baseId">选择 TXT / MD 文件</button></el-upload><span v-if="pickFile" class="picked-file">{{ pickFile.name }} · {{ (pickFile.size / 1024).toFixed(1) }} KB</span><button v-if="pickFile" class="secondary-button" type="button" :disabled="uploading" @click="doUpload">{{ uploading ? '处理中…' : '上传并向量化' }}</button><button class="primary-button" type="button" :disabled="!baseId || savingDoc" @click="addDoc">{{ savingDoc ? '保存中…' : '保存到知识库' }}</button></div></article>

        <article v-if="selectedDoc" class="surface knowledge-review"><header class="knowledge-panel-head"><div><span class="eyebrow">Provenance review · 来源核验</span><h3>{{ selectedDoc.title }}</h3><p>#{{ selectedDoc.id }} · {{ sourceLabel(selectedDoc) }} · {{ versionLabel(selectedDoc) }}</p></div><span :class="['knowledge-status', statusClass(selectedDoc.review_status)]"><i></i>{{ reviewLabel(selectedDoc.review_status) }}</span></header><div class="knowledge-review-grid"><label>来源机构<el-input v-model="sourceForm.sourceOrganization" placeholder="例如：国家卫生健康委员会" /></label><label>来源链接<el-input v-model="sourceForm.sourceUrl" placeholder="https://…" /></label><label>来源版本<el-input v-model="sourceForm.sourceVersion" placeholder="例如：2024 修订版" /></label><label>DOI（可选）<el-input v-model="sourceForm.sourceDoi" placeholder="10.…" /></label></div><label class="knowledge-review-note">审核说明<el-input v-model="sourceForm.note" type="textarea" :rows="2" placeholder="记录核验依据或临床审核备注" /></label><div class="knowledge-review-actions"><span>完成来源机构与链接登记后，才能升级为可检索证据。</span><div><button class="secondary-button" type="button" :disabled="reviewing" @click="reviewDoc('SOURCE_VERIFIED')">{{ reviewing ? '保存中…' : '登记来源并核验' }}</button><button class="primary-button" type="button" :disabled="reviewing" @click="reviewDoc('CLINICIAN_APPROVED')">提交医生审核</button><button v-if="selectedDoc.review_status !== 'RETIRED'" class="text-button" type="button" :disabled="reviewing" @click="reviewDoc('RETIRED')">撤回文档</button></div></div></article>

        <article class="surface retrieval-lab"><header class="knowledge-panel-head"><div><span class="eyebrow">Retrieval check · 检索验证</span><h3>验证 Agent 将看到什么</h3><p>只展示已完成来源核验或医生审核的片段，并保留原始来源提示。</p></div><span class="knowledge-boundary">Top K = 4 · {{ currentBase?.name || '当前资料库' }}</span></header><div class="retrieval-search"><input v-model="q" aria-label="临床检索问题" placeholder="输入真实临床问题，例如：哮喘急性发作如何处理？" @keyup.enter="retrieve"><button class="primary-button" type="button" :disabled="searching" @click="retrieve">{{ searching ? '检索中…' : '执行检索' }}</button></div><div class="retrieval-results"><article v-for="(s, i) in hits" :key="`${s.doc_id || 'hit'}-${i}`" class="evidence-result"><header><span>结果 {{ String(i + 1).padStart(2, '0') }}</span><b>{{ s.score }} 相似度</b></header><p>{{ s.content }}</p><div class="evidence-meta"><strong>{{ s.source_title || '未命名来源' }}</strong><span>{{ s.source_organization || '来源机构未登记' }} · {{ s.source_version || '版本未登记' }} · {{ reviewLabel(s.review_status) }}</span><a v-if="s.source_url" :href="s.source_url" target="_blank" rel="noreferrer">查看来源 ↗</a><span v-if="s.source_doi">DOI: {{ s.source_doi }}</span><span v-if="s.section_ref">章节：{{ s.section_ref }}</span></div><small class="evidence-notice">{{ s.source_notice }}</small><span class="score-bar"><i :style="{ width: `${Math.min(Number(s.score) * 100, 100)}%` }"></i></span></article><div v-if="searched && !hits.length" class="empty-state"><span>⌕</span><b>没有找到可用证据</b><p>换一种问法，或先完成文档的来源核验。</p></div><div v-if="!searched" class="retrieval-placeholder">输入问题后，这里会展示实际进入 Agent 上下文的知识片段。</div></div></article>
      </main>
    </section>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'

const bases = ref([]); const baseId = ref(null); const docs = ref([]); const newTitle = ref(''); const newContent = ref(''); const q = ref(''); const hits = ref([]); const searched = ref(false); const searching = ref(false); const pickFile = ref(null); const uploading = ref(false); const savingDoc = ref(false); const selectedDoc = ref(null); const reviewing = ref(false); const loading = ref(false); const loadError = ref(''); const lastLoadedAt = ref('')
const sourceForm = reactive({ sourceOrganization: '', sourceUrl: '', sourceVersion: '', sourceDoi: '', note: '' })
const currentBase = computed(() => bases.value.find(base => base.id === baseId.value)); const pendingDocs = computed(() => docs.value.filter(doc => doc.review_status === 'PENDING_REVIEW').length); const verifiedDocs = computed(() => docs.value.filter(doc => ['SOURCE_VERIFIED', 'CLINICIAN_APPROVED'].includes(doc.review_status)).length)
function sourceLabel(doc) { return doc.source_organization || '来源待登记' }
function versionLabel(doc) { return doc.source_version || '版本待登记' }
function reviewLabel(status) { return { SOURCE_VERIFIED: '来源已核验', CLINICIAN_APPROVED: '医生已审核', PENDING_REVIEW: '待审核', RETIRED: '已撤回' }[status] || '状态待确认' }
function statusClass(status) { return status === 'CLINICIAN_APPROVED' ? 'approved' : status === 'SOURCE_VERIFIED' ? 'verified' : status === 'RETIRED' ? 'retired' : 'pending' }
function onFilePick(file) { pickFile.value = file.raw }
function selectDoc(doc) { selectedDoc.value = doc; sourceForm.sourceOrganization = doc.source_organization || ''; sourceForm.sourceUrl = doc.source_url || ''; sourceForm.sourceVersion = doc.source_version || ''; sourceForm.sourceDoi = doc.source_doi || ''; sourceForm.note = doc.review_note || '' }
async function reviewDoc(reviewStatus) { if (!selectedDoc.value) return; reviewing.value = true; try { await api.post('/admin/knowledge/review', null, { docId: selectedDoc.value.id, reviewStatus, ...sourceForm }); ElMessage.success(reviewStatus === 'RETIRED' ? '文档已撤回' : '来源与审核状态已更新'); await loadDocs(); const fresh = docs.value.find(doc => doc.id === selectedDoc.value.id); if (fresh) selectDoc(fresh) } catch (e) { ElMessage.error(e.response?.data?.msg || e.message || '审核状态更新失败') } finally { reviewing.value = false } }
async function doUpload() { if (!pickFile.value || !baseId.value) return; uploading.value = true; try { const fd = new FormData(); fd.append('file', pickFile.value); const response = await fetch(`/v2/api/admin/knowledge/upload?baseId=${baseId.value}`, { method: 'POST', body: fd, credentials: 'same-origin' }); const body = await response.json(); if (body.code !== 200) throw new Error(body.msg || '上传失败'); ElMessage.success('文件已解析、切片并向量化入库'); pickFile.value = null; await loadDocs() } catch (e) { ElMessage.error(e.message || '上传失败') } finally { uploading.value = false } }
function formatLoadedAt(date = new Date()) { return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
async function loadBases() { loading.value = true; loadError.value = ''; lastLoadedAt.value = ''; bases.value = []; docs.value = []; selectedDoc.value = null; try { bases.value = await api.get('/admin/knowledge/bases') || []; if (bases.value.length) { baseId.value = bases.value[0].id; await loadDocs() } else baseId.value = null; lastLoadedAt.value = formatLoadedAt() } catch (e) { loadError.value = e.response?.data?.msg || e.message || '知识库加载失败'; ElMessage.error(loadError.value) } finally { loading.value = false } }
async function loadDocs() { if (!baseId.value) return; try { loadError.value = ''; docs.value = await api.get('/admin/knowledge/docs', { baseId: baseId.value }) || []; selectedDoc.value = null; lastLoadedAt.value = formatLoadedAt() } catch (e) { docs.value = []; selectedDoc.value = null; loadError.value = e.response?.data?.msg || e.message || '文档加载失败'; ElMessage.error(loadError.value) } }
async function addDoc() { if (!baseId.value) { ElMessage.warning('请先选择知识库'); return }; if (!newTitle.value.trim() || !newContent.value.trim()) { ElMessage.warning('请填标题与内容'); return }; savingDoc.value = true; try { await api.post('/admin/knowledge/add', { baseId: baseId.value, title: newTitle.value.trim(), content: newContent.value.trim() }); ElMessage.success('已切片并向量化入库，等待来源审核'); newTitle.value = ''; newContent.value = ''; await loadDocs() } catch (e) { ElMessage.error(e.response?.data?.msg || e.message || '文档入库失败') } finally { savingDoc.value = false } }
async function retrieve() { if (!q.value.trim()) { ElMessage.warning('请先输入一个临床问题'); return }; searched.value = true; searching.value = true; hits.value = []; try { const result = await api.get('/admin/knowledge/retrieve', { q: q.value.trim(), baseId: baseId.value, topK: 4 }); hits.value = (result || []).map(item => ({ ...item, score: Number(item.score || 0).toFixed(3) })) } catch (e) { loadError.value = e.response?.data?.msg || e.message || '检索失败'; ElMessage.error(loadError.value) } finally { searching.value = false } }
onMounted(loadBases)
</script>
