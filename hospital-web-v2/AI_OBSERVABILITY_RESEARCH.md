# AI 运行观测页研究与设计依据

## 本轮目标

把 `/admin/usage` 从“指标陈列”调整为可定位问题的运行观测页。范围严格限制在现有接口返回的 `summary` 和 `byCase`，不虚构时间序列、SLO、告警记录或模型质量评分。

## 调研结论

1. Google SRE 的四个核心监控信号是流量、延迟、错误和饱和度；在现有接口中，流量对应 `total`，错误由 `total - success` 得出，延迟对应 `avg_ms`。当前接口没有容量/饱和度字段，因此页面不伪造该指标。
2. NIST AI RMF 要求部署后的 AI 持续通过测试或监测确认有效性和可靠性，并在系统无法自行纠错时保留人工介入路径。因此页面文案明确“定位信号”与“临床结论”的边界，不展示未经验证的综合健康分。
3. GOV.UK 服务监控指南建议同时关注用户相关指标、技术指标和安全指标，并让指标能够帮助团队发现问题、告警和容量风险。本轮将指标解释为“下一步行动”，而不是装饰性图表。
4. OpenTelemetry 的错误记录建议在指标中保持成功与失败的统一操作维度，便于推导吞吐和错误率。本轮保留按场景展示成功率，并从总调用和成功调用计算失败调用。

## 落地决策

- 桌面端使用五个指标：总调用、成功率、失败调用、平均响应、Token 消耗；移动端自动收敛为两列，避免窄屏遮挡。
- 场景调用从纵向柱状结构改为水平条形结构，标签与数值同一行，便于扫描和长中文场景名换行。
- 场景可靠性仅显示成功率、延迟和 Token；低于现有页面采用的 95% 定位阈值时标记为“需关注”，不将其包装成医疗质量结论。
- 空数据、接口返回 `{}`、非数组 `byCase` 都显示可解释空态，不触发 `map` 或 `slice` 类型错误。
- “接口数据已接入”只表示请求成功；“统计窗口由接口返回”明确当前前端没有自行假造时间范围。

## 参考资料

- [Google SRE: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)
- [NIST AI RMF 1.0](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=936225)
- [NIST AI RMF Playbook: Measure](https://airc.nist.gov/airmf-resources/playbook/measure/)
- [GOV.UK: Monitoring the status of your service](https://www.gov.uk/service-manual/technology/monitoring-the-status-of-your-service)
- [OpenTelemetry: Recording errors](https://opentelemetry.io/docs/specs/semconv/general/recording-errors/)
