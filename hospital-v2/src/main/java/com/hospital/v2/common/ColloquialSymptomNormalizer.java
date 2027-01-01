package com.hospital.v2.common;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 口语症状与临床标准词共享归一化器。 红旗拦截（ReActTriageAgent）与科室/知识检索（ToolCenter）共用此词典，
 * 避免“患者说了胸口疼/喘不上气，但红旗词表只认胸痛/呼吸困难”导致的漏检。 所有匹配均通过 NegationAwareMatcher 校验否定作用域，防止“没有胸口疼”误触发急诊。
 */
public final class ColloquialSymptomNormalizer {

    private static final Map<String, List<String>> COLLOQUIAL_MAP = new LinkedHashMap<>();

    static {
        // 心血管 / 胸痛红旗口语
        COLLOQUIAL_MAP.put("胸口疼", List.of("胸痛"));
        COLLOQUIAL_MAP.put("胸口痛", List.of("胸痛"));
        COLLOQUIAL_MAP.put("心口疼", List.of("胸痛", "心前区痛"));
        COLLOQUIAL_MAP.put("心口痛", List.of("胸痛", "心前区痛"));
        COLLOQUIAL_MAP.put("胸前区疼", List.of("胸痛", "压榨感"));
        COLLOQUIAL_MAP.put("胸口闷痛", List.of("胸痛", "胸闷"));
        COLLOQUIAL_MAP.put("快喘不上气", List.of("呼吸困难"));
        COLLOQUIAL_MAP.put("喘不上气", List.of("呼吸困难", "喘息"));
        COLLOQUIAL_MAP.put("喘不过气", List.of("呼吸困难", "喘息"));
        COLLOQUIAL_MAP.put("透不过气", List.of("呼吸困难"));
        COLLOQUIAL_MAP.put("气不够用", List.of("呼吸困难", "气促"));
        COLLOQUIAL_MAP.put("憋气", List.of("呼吸困难"));
        COLLOQUIAL_MAP.put("气短", List.of("气促", "呼吸困难"));
        // 神经 / 意识红旗口语
        COLLOQUIAL_MAP.put("晕过去", List.of("意识障碍", "晕厥"));
        COLLOQUIAL_MAP.put("晕倒", List.of("意识障碍", "晕厥"));
        COLLOQUIAL_MAP.put("昏倒", List.of("意识障碍", "晕厥"));
        COLLOQUIAL_MAP.put("不省人事", List.of("意识障碍", "昏迷"));
        COLLOQUIAL_MAP.put("叫不醒", List.of("意识障碍", "昏迷"));
        COLLOQUIAL_MAP.put("失去意识", List.of("意识障碍"));
        COLLOQUIAL_MAP.put("说不出话", List.of("失语", "言语不清"));
        COLLOQUIAL_MAP.put("口齿不清", List.of("失语", "言语不清"));
        COLLOQUIAL_MAP.put("口角歪斜", List.of("面瘫", "偏瘫"));
        COLLOQUIAL_MAP.put("半边身子麻", List.of("偏瘫", "肢体无力"));
        COLLOQUIAL_MAP.put("半身麻木", List.of("偏瘫", "肢体无力"));
        COLLOQUIAL_MAP.put("一侧无力", List.of("偏瘫", "肢体无力"));
        COLLOQUIAL_MAP.put("抽风", List.of("抽搐"));
        // 出血 / 消化 / 急腹症口语
        COLLOQUIAL_MAP.put("吐血", List.of("呕血", "出血"));
        COLLOQUIAL_MAP.put("咳血", List.of("咯血", "出血"));
        COLLOQUIAL_MAP.put("拉黑便", List.of("黑便", "消化道出血"));
        COLLOQUIAL_MAP.put("解黑便", List.of("黑便", "消化道出血"));
        COLLOQUIAL_MAP.put("大便发黑", List.of("黑便"));
        COLLOQUIAL_MAP.put("柏油便", List.of("黑便"));
        COLLOQUIAL_MAP.put("见红", List.of("出血"));
        COLLOQUIAL_MAP.put("肚子剧痛", List.of("剧烈腹痛", "腹痛"));
        COLLOQUIAL_MAP.put("腹部剧痛", List.of("剧烈腹痛", "腹痛"));
        COLLOQUIAL_MAP.put("肚子疼", List.of("腹痛"));
        // 常见门诊口语
        COLLOQUIAL_MAP.put("嗓子", List.of("咽喉痛", "咽痛"));
        COLLOQUIAL_MAP.put("喉咙", List.of("咽喉痛", "咽痛"));
        COLLOQUIAL_MAP.put("咽痒", List.of("咽喉痛", "干咳"));
        COLLOQUIAL_MAP.put("吞咽痛", List.of("咽喉痛"));
        COLLOQUIAL_MAP.put("皮下肿物", List.of("肿物", "普外科"));
        COLLOQUIAL_MAP.put("脂肪瘤", List.of("肿物", "普外科"));
        // 肛裂/肛周疼痛属于常见肛肠门诊问题，不能扩展成"便血"红旗：
        // "大便后滴鲜血、怀疑痔疮肛裂"是典型良性表现，若映射为消化道大出血会误触发急诊危机流程。
        COLLOQUIAL_MAP.put("肛裂", List.of("痔疮"));
        COLLOQUIAL_MAP.put("肛周疼痛", List.of("痔疮"));
        COLLOQUIAL_MAP.put("拉稀", List.of("腹泻"));
        COLLOQUIAL_MAP.put("拉肚子", List.of("腹泻"));
        COLLOQUIAL_MAP.put("胃疼", List.of("腹痛", "反酸"));
        COLLOQUIAL_MAP.put("胃痛", List.of("腹痛", "反酸"));
        COLLOQUIAL_MAP.put("胃胀", List.of("腹痛", "反酸"));
        COLLOQUIAL_MAP.put("心慌", List.of("心悸"));
        COLLOQUIAL_MAP.put("心跳快", List.of("心悸"));
        COLLOQUIAL_MAP.put("起疹子", List.of("皮疹", "荨麻疹"));
        COLLOQUIAL_MAP.put("皮肤痒", List.of("皮疹", "湿疹"));
        COLLOQUIAL_MAP.put("红眼", List.of("眼痛"));
        COLLOQUIAL_MAP.put("看不清", List.of("视力模糊"));
        COLLOQUIAL_MAP.put("发烧", List.of("发热"));
        COLLOQUIAL_MAP.put("头疼", List.of("头痛"));
    }

    private ColloquialSymptomNormalizer() {}

    /**
     * 判断文本是否肯定陈述了目标临床关键词（支持口语同义词扩展与否定感知）。 例如：complaint="胸口疼得厉害"，keyword="胸痛" -> true；
     * complaint="没有胸口疼"，keyword="胸痛" -> false。
     */
    public static boolean isPositiveWithSynonyms(String text, String standardKeyword) {
        if (text == null || standardKeyword == null || standardKeyword.isBlank()) return false;
        if (NegationAwareMatcher.isPositive(text, standardKeyword)) {
            return true;
        }
        for (Map.Entry<String, List<String>> entry : COLLOQUIAL_MAP.entrySet()) {
            if (entry.getValue().contains(standardKeyword)
                    && NegationAwareMatcher.isPositive(text, entry.getKey())) {
                return true;
            }
        }
        return false;
    }

    /** 提取文本中肯定出现的所有口语词对应的标准临床词集合（用于检索增强）。 */
    public static Set<String> expandPositiveTerms(String text) {
        Set<String> terms = new LinkedHashSet<>();
        if (text == null || text.isBlank()) return terms;
        for (Map.Entry<String, List<String>> entry : COLLOQUIAL_MAP.entrySet()) {
            if (NegationAwareMatcher.isPositive(text, entry.getKey())) {
                terms.addAll(entry.getValue());
            }
        }
        return terms;
    }

    public static Map<String, List<String>> dictionary() {
        return Map.copyOf(COLLOQUIAL_MAP);
    }
}
