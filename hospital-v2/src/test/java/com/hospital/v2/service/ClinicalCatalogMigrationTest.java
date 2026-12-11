package com.hospital.v2.service;

import com.hospital.v2.dao.Db;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 权威临床目录的回归约束。
 *
 * 治理台上的「危急红旗规则 / 症状标签 / 知识库文档」三个数字必须来自后端，
 * 而且必须真的可用：
 *   · 红旗规则要覆盖经典致命场景，且每条都有可触发的关键词与处置建议；
 *   · 症状标签要覆盖到每个科室，不允许出现「空科室」标签；
 *   · 知识文档要挂到已存在的知识库下，并带来源与审核状态；
 *   · 进入 RAG 的文档必须真的有检索片段，否则「有文档但检索不到」等于没有。
 *
 * <p>使用独立内存库：默认 H2 库被多个测试类共享，其他类留下的数据
 * （例如管理员上传的待核验草稿）会让这里的「全库断言」随执行顺序漂移。
 */
@SpringBootTest(properties =
        "spring.datasource.url=jdbc:h2:mem:clinical_catalog;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class ClinicalCatalogMigrationTest {
    @Autowired Db db;

    private long count(String sql) {
        return ((Number) db.queryOne(sql, Map.of()).get("c")).longValue();
    }

    @Test
    void red_flag_rules_cover_life_threatening_scenarios_with_actionable_advice() {
        List<Map<String, Object>> rules = db.query(
                "SELECT id, name, keywords, level, advice FROM red_flag_rule ORDER BY id", Map.of());
        assertTrue(rules.size() >= 18, "危急红旗规则不足 18 条，实际 " + rules.size());

        for (Map<String, Object> rule : rules) {
            assertNotNull(rule.get("name"));
            assertFalse(String.valueOf(rule.get("keywords")).isBlank(), rule.get("name") + " 缺少触发关键词");
            assertFalse(String.valueOf(rule.get("advice")).isBlank(), rule.get("name") + " 缺少处置建议");
            assertTrue(asInt(rule.get("level")) >= 1 && asInt(rule.get("level")) <= 3,
                    rule.get("name") + " 的 level 必须是 1/2/3");
        }

        // 经典致命场景必须显式建模，不能只靠泛化的「胸痛/意识障碍」覆盖
        for (String required : List.of("蛛网膜下腔出血", "重症中暑（热射病）", "感染性休克", "急性闭角型青光眼",
                "孕期出血腹痛", "自伤或自杀风险", "重大外伤", "严重中毒")) {
            assertTrue(rules.stream().anyMatch(r -> required.equals(r.get("name"))),
                    "缺少危急红旗规则：" + required);
        }
    }

    @Test
    void symptom_tags_cover_every_department_and_never_point_to_nowhere() {
        long tagCount = count("SELECT COUNT(*) c FROM symptom_tag");
        assertTrue(tagCount >= 80, "症状标签不足 80 个，实际 " + tagCount);

        long orphan = count("SELECT COUNT(*) c FROM symptom_tag s LEFT JOIN department d ON d.id=s.department_id "
                + "WHERE s.department_id IS NOT NULL AND d.id IS NULL");
        assertEquals(0L, orphan, "存在指向不存在科室的症状标签");

        // 每个科室都至少有症状标签，避免治理台上出现「空科室」
        long emptyDepartments = count("SELECT COUNT(*) c FROM department d WHERE NOT EXISTS ("
                + "SELECT 1 FROM symptom_tag s WHERE s.department_id=d.id)");
        assertEquals(0L, emptyDepartments, "存在没有任何症状标签的科室");
    }

    @Test
    void knowledge_documents_are_attached_to_real_bases_and_retrievable() {
        long baseCount = count("SELECT COUNT(*) c FROM knowledge_base");
        assertTrue(baseCount >= 8, "知识库分类不足 8 个，实际 " + baseCount);

        long docCount = count("SELECT COUNT(*) c FROM knowledge_doc");
        assertTrue(docCount >= 30, "知识文档不足 30 篇，实际 " + docCount);

        long orphan = count("SELECT COUNT(*) c FROM knowledge_doc d LEFT JOIN knowledge_base b ON b.id=d.base_id "
                + "WHERE b.id IS NULL");
        assertEquals(0L, orphan, "存在挂到不存在知识库的文档");

        // 只有进入临床检索的循证文档才必须有来源机构与链接。
        // 管理员上传但尚未核验的草稿（review_status=PENDING_REVIEW）本来就没有来源，
        // 它被挡在检索之外是设计要求，不能算作「缺来源的循证文档」。
        long noSource = count("SELECT COUNT(*) c FROM knowledge_doc "
                + "WHERE review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                + "AND (source_organization IS NULL OR source_organization='' "
                + "OR source_url IS NULL OR source_url='')");
        assertEquals(0L, noSource, "存在进入临床检索但没有来源机构与来源链接的循证文档");

        // 进入 RAG 的文档必须真的有片段，否则治理台上的篇数是虚的
        long searchable = count("SELECT COUNT(*) c FROM knowledge_doc d WHERE d.status='READY' "
                + "AND d.review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                + "AND NOT EXISTS (SELECT 1 FROM knowledge_segment s WHERE s.doc_id=d.id)");
        assertEquals(0L, searchable, "存在已审核但没有任何检索片段的知识文档");
    }

    @Test
    void department_maps_are_normalized_to_one_weight_scale() {
        long orphan = count("SELECT COUNT(*) c FROM symptom_department_map m "
                + "LEFT JOIN department d ON d.id=m.department_id WHERE d.id IS NULL");
        assertEquals(0L, orphan, "存在指向不存在科室的症状映射");

        // 权重口径必须统一（60~100），不能一部分是 2/3 另一部分是 60~100
        long offScale = count("SELECT COUNT(*) c FROM symptom_department_map WHERE weight<60 OR weight>100");
        assertEquals(0L, offScale, "症状映射权重口径不统一");
    }

    @Test
    void triage_suggestions_always_carry_an_urgency_level() {
        long missing = count("SELECT COUNT(*) c FROM triage_suggestion "
                + "WHERE urgency_level IS NULL OR urgency_level=''");
        assertEquals(0L, missing, "存在没有紧急度的分诊建议");
    }

    private int asInt(Object value) {
        return value instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(value));
    }
}
