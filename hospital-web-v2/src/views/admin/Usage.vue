<template>
  <section class="workspace usage-workspace precision-calm-usage" aria-label="AI 观测工作区">
    <section class="page-intro usage-hero"><div><span class="eyebrow">运行观测 · AI observability</span><h2>把每一次模型调用变成可追踪信号</h2><p>同时查看流量、错误、延迟和成本，先定位异常场景，再决定是否需要人工介入或优化模型。</p></div><div class="usage-status"><span class="live-badge"><i></i> 接口数据已接入</span><small>统计窗口由接口返回</small></div></section>
    <WorkspaceDataContext
      title="AI 观测统计窗口"
      :detail="lastLoadedAt ? `本页同步于 ${lastLoadedAt} · 统计窗口由后端接口决定` : '尚未完成首次同步 · 统计窗口由后端接口决定'"
      :status-text="loading ? '正在同步观测数据' : loadError ? '同步异常，请重新加载' : '来源：观测接口 · 仅用于运行定位'"
      :state="loading ? 'loading' : loadError ? 'error' : 'ready'"
      aria-label="AI 观测数据上下文"
    />
    <div v-if="loading" class="surface module-state" role="status">正在同步观测数据…</div><div v-else-if="loadError" class="surface module-state module-state--error" role="alert"><span>{{ loadError }}</span><button class="text-button" type="button" @click="load">重新加载</button></div>
    <section class="metric-grid metric-grid--five" aria-label="核心观测指标"><article class="metric-tile"><span>总调用 <em>Traffic</em></span><strong>{{ sum.total }}</strong><small>当前统计窗口内的请求量</small></article><article class="metric-tile"><span>成功率 <em>Reliability</em></span><strong>{{ successRate }}<em>%</em></strong><small>{{ sum.success }} 次调用完成</small></article><article :class="['metric-tile', { 'metric-tile--alert': failedCount > 0 }]" aria-live="polite"><span>失败调用 <em>Errors</em></span><strong>{{ failedCount }}</strong><small>{{ failedCount ? '需要按场景继续定位' : '当前没有失败调用' }}</small></article><article class="metric-tile"><span>平均响应 <em>Latency</em></span><strong>{{ sum.avg_ms }}<em>ms</em></strong><small>模型端到端耗时</small></article><article class="metric-tile"><span>Token 消耗 <em>Cost</em></span><strong>{{ sum.tokens }}</strong><small>本地降级模式计为 0</small></article></section>
    <section class="usage-grid"><article class="surface usage-panel usage-workload"><header class="panel-head"><div><span class="eyebrow">调用量 · Workload</span><h3>场景调用分布</h3><p class="panel-note">先从流量最大的场景开始排查，避免平均值掩盖局部问题。</p></div></header><div class="usage-bars"><div v-for="c in byCase" :key="c.use_case" class="usage-bar-row"><div class="usage-bar-label"><b>{{ c.use_case }}</b><span>{{ c.total }} 次 · {{ caseShare(c) }}%</span></div><div class="usage-bar-track" role="img" :aria-label="`${c.use_case} 调用量 ${c.total} 次`"><i :style="{ width: `${barWidth(c)}%` }"></i></div></div><div v-if="!byCase.length" class="empty-inline">暂无调用数据，接入真实调用后将按场景显示。</div></div></article><article class="surface usage-panel reliability-list"><header class="panel-head"><div><span class="eyebrow">可靠性 · Reliability</span><h3>场景运行状态</h3><p class="panel-note">成功率只作为定位信号，临床结论仍需由医护人员确认。</p></div></header><div v-for="c in byCase" :key="c.use_case" class="reliability-row"><span :class="['health-dot', Number(rate(c)) >= 95 ? 'healthy' : 'warning']" aria-hidden="true"></span><div><b>{{ c.use_case }}</b><small>{{ rate(c) }}% 成功率 · {{ c.avg_ms }}ms · {{ c.tokens }} tokens</small></div><strong :class="{ 'reliability-warning': Number(rate(c)) < 95 }">{{ rate(c) }}%</strong></div><div v-if="!byCase.length" class="empty-inline">暂无场景可靠性数据。</div></article></section>
    <section class="surface usage-reading-note"><span class="usage-reading-mark" aria-hidden="true">↗</span><div><b>阅读顺序</b><p>先看失败调用，再按场景对照成功率和延迟；Token 只用于成本与容量判断，不代表医疗效果。</p></div><div class="usage-legend"><span><i class="legend-dot legend-dot--traffic"></i>流量</span><span><i class="legend-dot legend-dot--risk"></i>需关注</span><span><i class="legend-dot legend-dot--latency"></i>延迟</span></div></section>
  </section>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue'
import { api } from '../../api'
const sum = ref({ total: 0, success: 0, avg_ms: 0, tokens: 0 })
const byCase = ref([])
const loading = ref(false)
const loadError = ref('')
const lastLoadedAt = ref('')
function rate(c) { return c.total ? ((c.success / c.total) * 100).toFixed(1) : '0.0' }
const failedCount = computed(() => Math.max(Number(sum.value.total || 0) - Number(sum.value.success || 0), 0))
const successRate = computed(() => rate(sum.value))
function caseShare(c) { const total = Number(sum.value.total || 0); return total ? ((Number(c.total || 0) / total) * 100).toFixed(1) : '0.0' }
function barWidth(c) { const max = Math.max(...byCase.value.map(x => x.total), 1); return Math.max((c.total / max) * 100, 4) }
function normalizeSummary(value) { const source = value && typeof value === 'object' ? value : {}; return { total: Number(source.total || 0), success: Number(source.success || 0), avg_ms: Number(source.avg_ms || 0), tokens: Number(source.tokens || 0) } }
function normalizeCases(value) { return Array.isArray(value) ? value.filter(Boolean).map(item => ({ ...item, total: Number(item.total || 0), success: Number(item.success || 0), avg_ms: Number(item.avg_ms || 0), tokens: Number(item.tokens || 0), use_case: item.use_case || '未命名场景' })) : [] }
function formatLoadedAt(date = new Date()) { return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
async function load() { loading.value = true; loadError.value = ''; lastLoadedAt.value = ''; byCase.value = []; try { const r = await api.get('/admin/usage'); sum.value = normalizeSummary(r?.summary); byCase.value = normalizeCases(r?.byCase); lastLoadedAt.value = formatLoadedAt() } catch (e) { loadError.value = e.response?.data?.msg || e.message || '观测数据加载失败' } finally { loading.value = false } }
onMounted(load)
</script>
