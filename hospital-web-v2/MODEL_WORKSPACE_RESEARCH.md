# 模型配置工作区研究与设计依据

## 本轮目标

把 `/admin/aiconfig` 从“模型参数编辑器”升级为运行时治理工作区，让管理员能快速判断模型用途、启用状态、服务端凭据状态和连通性结果，同时不把密钥管理带进浏览器。

## 调研结论

1. OpenAI 官方生产指南要求把 API Key 放在服务端环境变量或密钥管理服务中，不能暴露到浏览器或代码库；因此前端不新增 API Key 输入框，也不回显任何凭据。
2. OpenAI 官方 API 参考建议生产环境记录请求 ID、固定可控的模型版本并运行评估；因此配置页把“用途、模型名、接口地址、优先级、连通测试”作为显式运行信息，而不是只显示一个模型名称。
3. LiteLLM 的生产配置同时提供文件、Admin UI、Management API 和 Terraform，并把凭据与模型注册分开；本项目沿用同样的职责边界：页面维护元数据，服务端环境变量提供秘密。
4. NIST 生成式 AI 风险框架强调第三方模型的透明性、持续监测和维护；因此卡片区分“运行中 / 未启用”和“已配置凭据 / 未检测到凭据”，连通测试展示服务端探针、结果和耗时。

## 落地决策

- 增加运行治理说明，明确热更新范围和密钥边界。
- 增加运行资源、CHAT、EMBEDDING、已启用四项概览，先让管理员看到配置全貌。
- 模型卡片显示用途、Provider、模型名、Base URL、能力标签、优先级和凭据状态。
- 服务端返回空对象、空值或非数组时展示明确空态，不让工作区看起来像加载失败。
- 保存前校验名称、Provider、HTTP(S) Base URL 和模型名；错误放在弹窗内，不依赖瞬时 Toast。
- 连通测试标记 pending / success / failure，并明确测试通过后端发起，避免误导管理员认为浏览器持有密钥。

## 参考资料

- [OpenAI: Best Practices for API Key Safety](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safet)
- [OpenAI: Production Best Practices](https://developers.openai.com/api/docs/guides/production-best-practices)
- [OpenAI API Reference](https://developers.openai.com/api/reference/overview)
- [LiteLLM: Configuration](https://docs.litellm.ai/docs/proxy/configuration/overview)
- [NIST: Generative AI Profile](https://nvlpubs.nist.gov/nistpubs/AI/NIST.AI.600-1.pdf)
