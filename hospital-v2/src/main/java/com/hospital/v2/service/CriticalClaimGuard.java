package com.hospital.v2.service;

import java.util.List;

/**
 * 危急征象只能由确定性规则引擎裁决，模型不得自行断言。
 *
 * <p>真实模型模式下出现过这样的输出：患者只说「头痛两天，没有发热、呼吸困难、胸痛、意识异常」，
 * 规则引擎判定 red_flag=0、推荐神经内科，但模型把「头痛」和检索到的颅内疾病指南联系到一起，
 * 写出「存在蛛网膜下腔出血等危急征象风险，需优先急诊科评估」——既没有上下文依据，
 * 又和同一条建议里的推荐科室自相矛盾。
 *
 * <p>这里做两件事：
 * 1. 提示词层面：把规则引擎的判定结论喂给模型（见 ReActTriageAgent#systemPrompt）；
 * 2. 输出层面：规则没命中时，把模型理由里断言危急征象的句子整句去掉。
 *
 * <p>第 2 步是硬保险。模型不可控，指望提示词就够是不够的。
 */
public final class CriticalClaimGuard {

    /**
     * 断言危急征象的表述。注意用组合词而不是单独的「急诊」，
     * 以免把「如症状加重请及时就医」这类正常的免责提示一起删掉。
     */
    private static final List<String> CRITICAL_CLAIMS = List.of(
            "危急征象", "危重", "危及生命", "随时可能", "随时有生命危险",
            "蛛网膜下腔出血", "脑出血", "脑梗死", "主动脉夹层", "肺栓塞", "心肌梗死", "心梗",
            "休克", "昏迷", "意识障碍", "意识丧失", "窒息", "呼吸衰竭", "大出血", "濒死",
            "优先急诊", "立即急诊", "转急诊", "急诊科评估", "急诊评估", "急诊处理",
            "需急诊", "应立即到急诊", "立即转急诊", "绿色通道", "立即就医抢救");

    /**
     * 否定前缀。模型也会写「无危急征象」「未见胸痛」这类正确表述，
     * 它们的字面命中危险词，但语义恰恰相反，不能删。
     */
    private static final java.util.regex.Pattern NEGATION_BEFORE =
            java.util.regex.Pattern.compile("(无|没有|未|未见|不|否认|排除|不存在|无需|无明显)\\s*[^。；！？，]{0,6}$");

    private CriticalClaimGuard() {
    }

    /**
     * 判断一句里的危险词是「断言危急征象」还是「否认危急征象」。
     *
     * @param part 一句话
     * @return true 表示这句在断言危急征象（应当删除）
     */
    private static boolean assertsCritical(String part) {
        for (String claim : CRITICAL_CLAIMS) {
            int idx = part.indexOf(claim);
            if (idx < 0) continue;
            String before = part.substring(0, idx);
            if (NEGATION_BEFORE.matcher(before).find()) continue; // 否定式，保留
            return true;
        }
        return false;
    }

    /**
     * 给分诊 Agent 的系统提示补一段「危急征象判定结论」。
     *
     * <p>模型此前完全不知道规则引擎的判定结果，只看到「头痛」和 RAG 检索到的颅内疾病指南，
     * 于是自行推演出危急风险。结论必须显式喂给它：没命中就明确禁止在理由里断言危急征象。
     *
     * @param ruleName 命中的危急征象规则名；null 表示未命中任何规则
     */
    public static String promptDirective(String ruleName) {
        if (ruleName == null || ruleName.isBlank()) {
            return "【危急征象判定】系统已用确定性规则逐条核查患者主诉与档案，未命中任何危急征象规则。\n"
                    + "因此 reason 里禁止出现急诊、危急征象、蛛网膜下腔出血、脑出血、主动脉夹层、休克、昏迷等"
                    + "疾病风险或急诊建议；reason 只描述症状与所选科室的对应关系。\n"
                    + "如果你认为仍需人工把关，请把条件写进 alt_condition，而不是在 reason 里断言危急征象。\n";
        }
        return "【危急征象判定】系统已判定命中危急征象规则《" + ruleName
                + "》，必须立即转急诊科，不得推荐其它科室。\n";
    }

    /**
     * 规则命中红旗时原样返回——此时文案由规则引擎的 advice 决定，本就该讲急诊。
     *
     * @param reason   模型给出的理由（可能已拼接后缀）
     * @param redFlag  规则引擎是否判定命中危急征象
     * @param deptName 已核验的推荐科室名，用于兜底文案
     */
    public static String sanitize(String reason, boolean redFlag, String deptName) {
        if (redFlag || reason == null || reason.isBlank()) return reason;
        boolean asserted = CRITICAL_CLAIMS.stream().anyMatch(reason::contains);
        if (!asserted) return reason;
        StringBuilder kept = new StringBuilder();
        for (String part : reason.split("(?<=[，。；！？,;!?])")) {
            if (part.isBlank()) continue;
            if (!assertsCritical(part)) kept.append(part);
        }
        String cleaned = kept.toString().trim();
        if (cleaned.length() >= 8) return cleaned;
        String dept = deptName == null || deptName.isBlank() ? "对应专科门诊" : deptName;
        return "根据已核验的号源与科室信息，主诉所描述的症状建议至" + dept + "进一步评估。";
    }
}
