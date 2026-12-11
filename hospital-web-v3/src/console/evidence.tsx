import { useId, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  CircleSlash,
  ClipboardCheck,
  FileWarning,
  ShieldAlert,
  Stethoscope,
  Waypoints,
  X
} from 'lucide-react'
import type { EvidenceStep, EvidenceView, ViewScope } from '../app/evidence/types'
import { AgentBadge, ConfidenceDots, Disclosure, Key, Pill, Ribbon, confTierOf, type ConfTier } from './primitives'
import { jsonHint, msLabel, prettyJson, text } from './format'

/* ============================================================================
   证据层 —— 「证据即界面」
   与旧 components/evidence/* 无关：不再有独立证据栏，每条 Agent 结论自己带证据，
   展开即 L2（血缘 / 步骤 / 引用），收起即 L1（一句话 + 置信档）。
   ========================================================================== */

/** 单条声明的容器。L1 永远在，L2 按需展开——渐进披露。 */
export function ClaimBlock({
  provenance = 'agent',
  tone,
  icon,
  title,
  badges,
  text: body,
  foot,
  deep,
  deepLabel,
  defaultOpen
}: {
  provenance?: 'agent' | 'human' | 'system'
  tone?: 'critical' | 'caution'
  icon?: ReactNode
  title: ReactNode
  badges?: ReactNode
  text?: ReactNode
  foot?: ReactNode
  deep?: ReactNode
  deepLabel?: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen))
  const id = useId()
  const hasDeep = Boolean(deep)

  return (
    <div className="cx-claim" data-provenance={provenance} data-tone={tone}>
      <div className="cx-claim-head">
        <span className="cx-claim-marker" aria-hidden="true">{icon ?? <Waypoints />}</span>
        <div className="cx-claim-main">
          <div className="cx-claim-title">
            {title}
            {provenance === 'agent' ? <AgentBadge /> : null}
            {badges}
          </div>
          {body ? <div className="cx-claim-text">{body}</div> : null}
        </div>
      </div>
      {hasDeep ? (
        <div className="cx-claim-foot">
          <Disclosure open={open} onClick={() => setOpen(v => !v)}>
            {open ? (deepLabel ? `${deepLabel} · 收起` : '收起') : (deepLabel ?? '展开证据')}
          </Disclosure>
          {foot}
        </div>
      ) : foot ? (
        <div className="cx-claim-foot">{foot}</div>
      ) : null}
      {hasDeep && open ? (
        <div className="cx-claim-deep" id={id}>
          {deep}
        </div>
      ) : null}
    </div>
  )
}

/** 数据血缘：这条结论从哪里来、怎么被解读、支撑了什么。 */
export function LineageChain({
  input,
  reading,
  support
}: {
  input?: ReactNode
  reading?: ReactNode
  support?: ReactNode
}) {
  const nodes: Array<{ tag: string; body: ReactNode }> = []
  if (input) nodes.push({ tag: '输入', body: input })
  if (reading) nodes.push({ tag: '解读', body: reading })
  if (support) nodes.push({ tag: '支撑', body: support })
  if (!nodes.length) return null
  return (
    <div className="cx-lineage" style={{ marginBottom: 'var(--s5)' }}>
      {nodes.map((node, i) => (
        <div className="cx-lineage-node" key={node.tag}>
          <div className="cx-lineage-tag">
            {i + 1} · {node.tag}
          </div>
          <div className="cx-lineage-text">{node.body}</div>
        </div>
      ))}
    </div>
  )
}

/** L2 内的四维置信明细：每一维都要说清「查了没有」，不是给个总分。 */
export function ConfidenceMatrix({ view }: { view: EvidenceView }) {
  const dims: Array<{ key: string; label: string; ok: boolean; note: string }> = [
    { key: 'redFlag', label: '红旗', ok: view.confidence.redFlag, note: '危险信号是否经过规则核验' },
    { key: 'tool', label: '工具', ok: view.confidence.tool, note: '确定性工具是否真实执行成功' },
    { key: 'knowledge', label: '知识', ok: view.confidence.knowledge, note: '院内知识库是否命中并带来源' },
    { key: 'slot', label: '号源', ok: view.confidence.slot, note: '号源是否已锁定可预约' }
  ]
  return (
    <div>
      <div className="cx-deep-block-title">四维置信</div>
      <div className="cx-steps">
        {dims.map(dim => (
          <div className="cx-step" key={dim.key} style={{ gridTemplateColumns: '16px minmax(0,1fr) auto' }}>
            <span style={{ color: dim.ok ? 'var(--verified)' : 'var(--ink-faint)', display: 'flex' }}>
              {dim.ok ? <Check style={{ width: 12, height: 12 }} aria-hidden="true" /> : <X style={{ width: 12, height: 12 }} aria-hidden="true" />}
            </span>
            <span className="cx-step-title">
              <span className="strong">{dim.label}</span>
              <span className="faint"> · {dim.note}</span>
            </span>
            {/* 已核验/未核验靠文字本身区分，不再加色块：这一列同时有图标与文案，
                再加颜色就是三处重复表达同一件事，反而让人多看两眼。 */}
            <span className="cx-step-cost">{dim.ok ? '已核验' : '未核验'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** L2 内的步骤表。detail 为空时明确渲染「本层不可见」，而不是留白。 */
export function StepRows({ steps, showDetail }: { steps: EvidenceStep[]; showDetail: boolean }) {
  if (!steps.length) return null
  return (
    <div>
      <div className="cx-deep-block-title">执行步骤 · {steps.length} 步</div>
      <div className="cx-steps">
        {steps.map(step => (
          <div className="cx-step" key={step.id} data-failed={step.status === 'FAILED' ? 'true' : undefined}>
            <span className="cx-step-idx">{String(step.index).padStart(2, '0')}</span>
            <span className="cx-step-title">
              <span className="strong">{step.title}</span>
              {step.citation ? <span className="faint"> · {step.citation.organization || '院内知识库'}</span> : null}
              {step.status !== 'DONE' ? <span className="ink-critical"> · 未通过</span> : null}
            </span>
            <span className="cx-step-cost">{msLabel(step.costMs) ?? '—'}</span>
          </div>
        ))}
      </div>
      {showDetail ? (
        <StepDetailList steps={steps} />
      ) : (
        <div className="cx-help" style={{ marginTop: 'var(--s4)' }}>
          原始入参/出参仅对临床与运营角色开放。
        </div>
      )}
    </div>
  )
}

function StepDetailList({ steps }: { steps: EvidenceStep[] }) {
  const withDetail = steps.filter(s => text(s.detail))
  if (!withDetail.length) return null
  return (
    <div style={{ marginTop: 'var(--s5)' }}>
      <div className="cx-deep-block-title">原始快照</div>
      {withDetail.map(step => (
        <details key={step.id} style={{ marginBottom: 'var(--s3)' }}>
          <summary
            className="cx-help"
            style={{ cursor: 'pointer', color: 'var(--ink-tertiary)', padding: '2px 0', listStyle: 'none' }}
          >
            步 {String(step.index).padStart(2, '0')} · {step.title} · 查看 JSON
          </summary>
          <pre
            className="t-num"
            style={{
              margin: 'var(--s3) 0 0',
              padding: 'var(--s4)',
              background: 'var(--surface-inset)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--r-sm)',
              fontSize: 'var(--fs-micro)',
              lineHeight: 1.6,
              overflowX: 'auto',
              color: 'var(--ink-secondary)'
            }}
          >
            {prettyJson(step.detail)}
          </pre>
        </details>
      ))}
    </div>
  )
}

export function CitationCard({ step }: { step: EvidenceStep }) {
  if (!step.citation) return null
  const { title, organization, score, excerpt } = step.citation
  return (
    <div className="cx-cite">
      <div className="cx-cite-title">{title || '未命名来源'}</div>
      {excerpt ? <div>{excerpt}</div> : null}
      <div className="cx-cite-org">
        {organization ? <Pill tone="info" noDot variant="outline">{organization}</Pill> : null}
        {score > 0 ? <span className="t-num">相关度 {score.toFixed(2)}</span> : null}
      </div>
    </div>
  )
}

/* --------------------------------------------------------- 步骤 → 声明 */

const STEP_ICON: Record<string, ReactNode> = {
  红旗核验: <ShieldAlert />,
  循证检索: <BookOpen />,
  科室查询: <Stethoscope />,
  医生查询: <Stethoscope />,
  号源核验: <CalendarClock />,
  确定性核验: <ClipboardCheck />
}

const STEP_READING: Record<string, string> = {
  红旗核验: '按院内危险信号规则逐条比对患者事实，命中即升级紧迫度。',
  循证检索: '在院内审核过的知识库里检索，命中片段附带来源与相关度。',
  科室查询: '按症状归一结果匹配院内开诊科室，只取当日有号源的科室。',
  医生查询: '在目标科室下取当日出诊医生，不作为推荐依据。',
  号源核验: '核验号源是否真实可约，未锁定则不能给出「可挂号」结论。',
  确定性核验: '执行一次确定性校验，不做模型推断。'
}

export type ScopeFlags = { showDetail: boolean; showCitation: boolean }

/**
 * 把一次 run 的步骤渲染成「一条一条的声明」，每条都能就地展开。
 * 关键：没有结论就是没有结论——空步骤列表渲染 NO_EVIDENCE 提示，不渲染空壳。
 */
export function RunClaims({
  view,
  scope,
  filter
}: {
  view: EvidenceView
  scope: ViewScope
  filter?: (step: EvidenceStep) => boolean
}) {
  const flags: ScopeFlags = {
    showDetail: scope !== 'PATIENT',
    showCitation: true
  }
  const steps = filter ? view.steps.filter(filter) : view.steps
  if (!steps.length) {
    return (
      <div className="cx-ribbon" data-kind="NO_EVIDENCE">
        <span className="cx-ribbon-icon" aria-hidden="true"><CircleSlash /></span>
        <div>
          <div className="cx-ribbon-title">没有可展示的执行步骤</div>
          <div>本次运行没有留下可核验的步骤记录，不能据此认为「检查通过」。</div>
        </div>
      </div>
    )
  }

  return (
    <>
      {steps.map(step => {
        const failed = step.status === 'FAILED'
        return (
          <ClaimBlock
            key={step.id}
            tone={failed ? 'critical' : undefined}
            icon={failed ? <FileWarning /> : STEP_ICON[step.title] ?? <ClipboardCheck />}
            title={step.title}
            badges={
              <>
                <Pill tone={failed ? 'critical' : 'verified'} variant="outline">
                  {failed ? '未通过' : '已核验'}
                </Pill>
                {msLabel(step.costMs) ? <span className="t-num faint">{msLabel(step.costMs)}</span> : null}
              </>
            }
            text={step.summary}
            deepLabel="为什么"
            deep={
              <>
                <LineageChain
                  input={step.citation ? `知识库命中 ${step.citation.title || '相关条目'}` : `第 ${step.index} 步工具调用`}
                  reading={STEP_READING[step.title] ?? '执行了一次确定性核验。'}
                  support={failed ? '未通过，不能作为结论依据' : '已通过，可作为结论依据'}
                />
                <div className="cx-deep-grid">
                  <StepRows steps={[step]} showDetail={flags.showDetail} />
                  {step.citation && flags.showCitation ? (
                    <div>
                      <div className="cx-deep-block-title">知识来源</div>
                      <CitationCard step={step} />
                    </div>
                  ) : null}
                </div>
              </>
            }
          />
        )
      })}
    </>
  )
}

/** 结论条：建议科室 + 置信档 + 一票否决（canRegister）。 */
export function ConclusionClaim({ view, onAsk }: { view: EvidenceView; onAsk?: () => void }) {
  const tier: ConfTier = confTierOf(view.confidence)
  const blocked = view.failure.kind !== 'OK'
  const source = view.steps.find(s => s.citation)

  return (
    <ClaimBlock
      tone={blocked ? 'caution' : undefined}
      icon={<Waypoints />}
      title={view.departmentName ? `建议就诊 ${view.departmentName}` : '未给出建议科室'}
      badges={
        <>
          <ConfidenceDots tier={tier} />
          {view.canRegister ? (
            <Pill tone="verified" variant="outline">号源已锁定</Pill>
          ) : (
            <Pill tone="caution" variant="outline">号源未锁定</Pill>
          )}
        </>
      }
      text={view.nextAction || (view.departmentName ? undefined : '本次运行没有产出科室建议，请按院内流程人工分诊。')}
      // 说「条声明」而不是「步」：这里打开的是由步骤派生出的可核验声明，
      // 而 agent_run.steps 是另一张表的计数，两者可能不一致（比如步骤明细未写入）。
      deepLabel={`为什么 · ${view.steps.length} 条声明`}
      deep={
        <>
          <LineageChain
            input={source?.citation ? `院内知识库 · ${source.citation.organization || '来源未标注'}` : '患者事实与红旗规则'}
            reading={view.nextAction || '按症状与红旗比对结果给出科室'}
            support={view.canRegister ? '号源已锁定，可给出可预约结论' : '号源未锁定，只能给出建议科室'}
          />
          <div className="cx-deep-grid">
            <ConfidenceMatrix view={view} />
            <StepRows steps={view.steps} showDetail />
          </div>
          {onAsk ? (
            <div style={{ marginTop: 'var(--s5)', display: 'flex', gap: 'var(--s3)', alignItems: 'center' }}>
              <Key>?</Key>
              <span className="cx-help">对这条结论有疑问，可以让 Agent 重新核验</span>
            </div>
          ) : null}
        </>
      }
      foot={<span className="cx-help">run #{view.runId}</span>}
    />
  )
}

/** 失败态总入口：把 FailureState 翻成人类能判断的横幅。 */
export function FailureNotice({ view }: { view: EvidenceView }) {
  const f = view.failure
  if (f.kind === 'OK') return null
  if (f.kind === 'DEGRADED') return <Ribbon kind="DEGRADED">{f.reason}</Ribbon>
  if (f.kind === 'NO_EVIDENCE') {
    return (
      <Ribbon kind="NO_EVIDENCE">
        缺少 {f.missing.length ? f.missing.join('、') : '关键'} 证据，无法确认。
      </Ribbon>
    )
  }
  if (f.kind === 'TIMEOUT') {
    return <Ribbon kind="TIMEOUT">工具 {f.toolCode} 在限定时间内没有返回。</Ribbon>
  }
  return <Ribbon kind="STALE">上次运行于 {f.lastRunAt}，之后信息已变更。</Ribbon>
}

export { ArrowRight }
