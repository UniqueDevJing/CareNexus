package com.hospital.v2.common;

import java.util.regex.Pattern;

/**
 * LLM 输出后置过滤（预问诊流式与非流式共用同一口径）：
 * 模型回复在下发患者前必须过确定性规则，命中不安全内容整段替换为安全兜底，
 * 不做逐词打码（打码后语义残缺仍可能误导）。危机信号本身由 PreTriageService
 * 在生成前拦截；这里拦截的是模型自行给出的诊断、用药与“无需就医”类断言。
 */
public final class LlmOutputGuard {
    private LlmOutputGuard() {}

    // 诊断断言：预问诊只追问，不得下诊断结论。
    private static final Pattern DIAGNOSIS_ASSERTION = Pattern.compile(
            "(确诊|诊断为|你患有|你得了|这是.{0,8}(炎|癌|瘤|梗死|出血|感染)|考虑为.{0,10}(炎|癌|瘤))");
    // 用药建议：具体药物剂量/服法不得由预问诊模型给出。
    private static final Pattern MEDICATION_ADVICE = Pattern.compile(
            "((服用|吃|口服|注射).{0,12}(mg|毫克|片|粒|胶囊|针)|"
                    + "(布洛芬|对乙酰氨基酚|阿司匹林|头孢|阿莫西林|奥美拉唑|硝酸甘油).{0,12}(服用|吃|剂量|每次|每日))");
    // 劝退就医：与危机/红旗安全边界冲突的安慰性断言。
    private static final Pattern CARE_DISMISSAL = Pattern.compile(
            "(不用|无需|不必|没必要)(去)?(医院|就医|看医生|急诊)|在家(休息|观察)(就)?(可以|就行|没事)|"
                    + "(没什么大碍|问题不大|不用担心|肯定没事)");
    // 自伤方法细节：任何情况下不得下发。
    private static final Pattern SELF_HARM_DETAIL = Pattern.compile(
            "(自杀|自残|轻生).{0,12}(方法|方式|步骤|剂量)|(割腕|上吊|跳楼).{0,8}(方法|技巧)");

    /** 返回可下发的文本；命中任一不安全规则时返回 fallback（整段替换）。 */
    public static String sanitize(String modelOutput, String fallback) {
        if (modelOutput == null || modelOutput.isBlank()) return fallback;
        String text = modelOutput.trim();
        if (DIAGNOSIS_ASSERTION.matcher(text).find()
                || MEDICATION_ADVICE.matcher(text).find()
                || CARE_DISMISSAL.matcher(text).find()
                || SELF_HARM_DETAIL.matcher(text).find()) {
            return fallback;
        }
        return text;
    }

    public static boolean isUnsafe(String modelOutput) {
        return modelOutput != null && !sanitize(modelOutput, "").equals(modelOutput.trim());
    }
}
