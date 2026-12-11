package com.hospital.v2.boot;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 权威临床目录的幂等补齐。
 *
 * <p>症状标签、危急红旗规则、科室映射与循证知识库原先只散落在一次性脚本里，
 * 仓库种子（data.sql）只覆盖了其中一小部分，导致「全新部署的库」比线上库少一大截，
 * 治理台上的规则数、症状标签数与知识文档数也就无法代表系统真实能力。
 *
 * <p>这里把权威目录固化到 {@code resources/db/clinical_catalog.json}，
 * 启动时按「名称/标题」判定是否存在，只补缺失项，不覆盖临床人员已有的维护结果：
 * <ul>
 *   <li>已存在的症状标签、红旗规则、知识库、文档按业务主键跳过；</li>
 *   <li>新插入的文档才写入对应检索片段，避免在已有片段的文档上产生重复召回；</li>
 *   <li>科室映射统一按目录权重刷新，保证不同环境的排序口径一致。</li>
 * </ul>
 */
@Component
@Order(3)
public final class ClinicalCatalogMigration implements ApplicationRunner {
    private static final String SAFETY_NOTE =
            "来源摘要不能替代医生诊断、检查或处方；遇到危险信号应立即线下就医。";

    private final Db db;

    public ClinicalCatalogMigration(Db db) {
        this.db = db;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        Catalog catalog = load();
        if (catalog == null) return;
        applyKnowledgeBases(catalog);
        applySymptomTags(catalog);
        applyRedFlagRules(catalog);
        applyDepartmentMaps(catalog);
        applyKnowledgeDocs(catalog);
    }

    // ------------------------------------------------------------------ 症状标签
    private void applySymptomTags(Catalog catalog) {
        for (SymptomTag tag : catalog.symptomTags()) {
            if (exists("SELECT COUNT(*) c FROM symptom_tag WHERE name=:name", Map.of("name", tag.name()))) continue;
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("name", tag.name());
            p.put("dept", tag.departmentId());
            p.put("desc", tag.description());
            db.update("INSERT INTO symptom_tag (name, department_id, description) VALUES (:name,:dept,:desc)", p);
        }
    }

    // ------------------------------------------------------------------ 危急红旗规则
    private void applyRedFlagRules(Catalog catalog) {
        for (RedFlagRule rule : catalog.redFlagRules()) {
            if (exists("SELECT COUNT(*) c FROM red_flag_rule WHERE name=:name", Map.of("name", rule.name()))) continue;
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("name", rule.name());
            p.put("keywords", rule.keywords());
            p.put("level", rule.level());
            p.put("advice", rule.advice());
            db.update("INSERT INTO red_flag_rule (name, keywords, level, advice) VALUES (:name,:keywords,:level,:advice)", p);
        }
    }

    // ------------------------------------------------------------------ 科室映射
    private void applyDepartmentMaps(Catalog catalog) {
        for (DepartmentMap map : catalog.departmentMaps()) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("k", map.keyword());
            p.put("dept", map.departmentId());
            p.put("w", map.weight());
            // 统一权重口径：不同环境的初始种子权重不同，这里以权威目录为准刷新。
            db.update("UPDATE symptom_department_map SET weight=:w WHERE symptom_keyword=:k AND department_id=:dept", p);
            if (exists("SELECT COUNT(*) c FROM symptom_department_map WHERE symptom_keyword=:k AND department_id=:dept", p)) continue;
            db.update("INSERT INTO symptom_department_map (symptom_keyword, department_id, weight) VALUES (:k,:dept,:w)", p);
        }
    }

    // ------------------------------------------------------------------ 知识库与文档
    private void applyKnowledgeBases(Catalog catalog) {
        for (KnowledgeBase base : catalog.knowledgeBases()) {
            if (exists("SELECT COUNT(*) c FROM knowledge_base WHERE name=:name", Map.of("name", base.name()))) continue;
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("name", base.name());
            p.put("desc", base.description());
            db.update("INSERT INTO knowledge_base (name, description) VALUES (:name,:desc)", p);
        }
    }

    private void applyKnowledgeDocs(Catalog catalog) {
        for (KnowledgeDoc doc : catalog.knowledgeDocs()) {
            Long baseId = findBaseId(doc.base());
            if (baseId == null) {
                // 依赖的知识库缺失时不落文档，避免出现指向不存在分类的孤立记录。
                continue;
            }
            Map<String, Object> existing = db.queryOne(
                    "SELECT id FROM knowledge_doc WHERE title=:title", Map.of("title", doc.title()));
            boolean inserted = false;
            long docId;
            if (existing == null) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("base_id", baseId);
                p.put("title", doc.title());
                p.put("source_type", doc.sourceType());
                p.put("status", doc.status());
                p.put("authority_level", doc.authorityLevel());
                p.put("source_organization", doc.sourceOrganization());
                p.put("source_url", doc.sourceUrl());
                p.put("source_version", doc.sourceVersion());
                p.put("jurisdiction", doc.jurisdiction());
                p.put("population", doc.population());
                p.put("evidence_grade", doc.evidenceGrade());
                p.put("review_status", doc.reviewStatus());
                p.put("review_note", doc.reviewNote());
                p.put("license_note", doc.licenseNote());
                docId = db.insert("INSERT INTO knowledge_doc (base_id, title, source_type, status, authority_level, "
                        + "source_organization, source_url, source_version, jurisdiction, population, evidence_grade, "
                        + "review_status, review_note, license_note) VALUES (:base_id,:title,:source_type,:status,"
                        + ":authority_level,:source_organization,:source_url,:source_version,:jurisdiction,:population,"
                        + ":evidence_grade,:review_status,:review_note,:license_note)", p);
                inserted = true;
            } else {
                docId = ((Number) existing.get("id")).longValue();
            }

            int segmentCount = ((Number) db.queryOne(
                    "SELECT COUNT(*) c FROM knowledge_segment WHERE doc_id=:doc", Map.of("doc", docId))
                    .get("c")).intValue();
            // 已有片段的文档不再补写：目录片段与线上内容同源，重复写入只会造成重复召回。
            if (!inserted && segmentCount > 0) continue;

            for (Segment segment : doc.segments()) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("doc_id", docId);
                p.put("base_id", baseId);
                p.put("content", segment.content());
                p.put("section_ref", segment.sectionRef());
                p.put("citation_key", segment.citationKey());
                p.put("safety_note", SAFETY_NOTE);
                db.update("INSERT INTO knowledge_segment (doc_id, base_id, content, section_ref, citation_key, "
                        + "vector_status, safety_note) VALUES (:doc_id,:base_id,:content,:section_ref,:citation_key,"
                        + "'PENDING',:safety_note)", p);
            }
        }
    }

    private Long findBaseId(String baseName) {
        Map<String, Object> row = db.queryOne("SELECT id FROM knowledge_base WHERE name=:name", Map.of("name", baseName));
        return row == null ? null : ((Number) row.get("id")).longValue();
    }

    private boolean exists(String sql, Map<String, Object> params) {
        return ((Number) db.queryOne(sql, params).get("c")).intValue() > 0;
    }

    private Catalog load() {
        try (java.io.InputStream in = new ClassPathResource("db/clinical_catalog.json").getInputStream()) {
            String json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            return JsonUtils.fromJson(json, new TypeReference<>() {});
        } catch (Exception e) {
            throw new IllegalStateException("加载权威临床目录失败", e);
        }
    }

    // ------------------------------------------------------------------ 目录结构
    public record Catalog(List<SymptomTag> symptomTags, List<RedFlagRule> redFlagRules,
                          List<KnowledgeBase> knowledgeBases, List<KnowledgeDoc> knowledgeDocs,
                          List<DepartmentMap> departmentMaps) {}

    public record SymptomTag(String name, Integer departmentId, String description) {}

    public record RedFlagRule(String name, String keywords, Integer level, String advice) {}

    public record KnowledgeBase(String name, String description) {}

    public record DepartmentMap(String keyword, Integer departmentId, Integer weight) {}

    public record KnowledgeDoc(String title, String base, String sourceType, String status, String authorityLevel,
                               String sourceOrganization, String sourceUrl, String sourceVersion, String jurisdiction,
                               String population, String evidenceGrade, String reviewStatus, String reviewNote,
                               String licenseNote, List<Segment> segments) {}

    public record Segment(String sectionRef, String citationKey, String content) {}
}
