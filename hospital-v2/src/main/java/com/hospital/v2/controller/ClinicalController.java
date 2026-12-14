package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.dto.WriteRequests;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.DashboardService;
import com.hospital.v2.service.KnowledgeService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

/** Clinical governance APIs: reviewed sources and rules, separated from platform operations. */
@RestController
@Validated
@RequestMapping("/api/clinical")
public class ClinicalController {
    private final Db db;
    private final KnowledgeService knowledge;
    private final DashboardService dashboard;

    public ClinicalController(Db db, KnowledgeService knowledge, DashboardService dashboard) {
        this.db = db;
        this.knowledge = knowledge;
        this.dashboard = dashboard;
    }

    @GetMapping("/rules")
    public Result<?> rules() {
        return Result.ok(
                Map.of(
                        "redFlags",
                        db.query("SELECT * FROM red_flag_rule ORDER BY level, id", Map.of()),
                        "symptoms",
                        db.query("SELECT * FROM symptom_tag ORDER BY id", Map.of()),
                        "maps",
                        db.query("SELECT * FROM symptom_department_map ORDER BY id", Map.of()),
                        // 映射表只存 department_id。治理台要显示「呼吸内科」而不是「科室 #1」，
                        // 所以把科室字典一并返回，免得前端自己拼一张 id→名称的假表。
                        "departments",
                        db.query("SELECT id, name FROM department ORDER BY id", Map.of())));
    }

    @GetMapping("/evidence")
    public Result<?> evidence() {
        return Result.ok(
                Map.of(
                        "bases",
                        knowledge.listBases(),
                        "documents",
                        db.query(
                                "SELECT id, base_id, title, source_type, authority_level, source_organization, source_url, "
                                        + "source_version, jurisdiction, population, evidence_grade, review_status, review_note, reviewed_by, reviewed_at, create_time "
                                        + "FROM knowledge_doc ORDER BY id DESC LIMIT 100",
                                Map.of())));
    }

    @PostMapping("/evidence/review")
    public Result<?> review(
            @Valid @RequestBody WriteRequests.KnowledgeReview body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long docId = body.docId();
        String status = body.reviewStatus() == null ? "PENDING_REVIEW" : body.reviewStatus();
        String reviewer =
                principal != null && principal.username() != null && !principal.username().isBlank()
                        ? principal.username()
                        : "clinical-lead";
        return Result.ok(
                knowledge.reviewDoc(
                        docId,
                        status,
                        body.note() == null ? "" : body.note(),
                        reviewer,
                        body.sourceBody()));
    }

    @GetMapping("/quality")
    public Result<?> quality() {
        return Result.ok(
                Map.of("overview", dashboard.overview(), "manualReview", dashboard.manualReview()));
    }

    /** 临床负责人 RAG 实时检索测试。 */
    @GetMapping("/evidence/retrieve")
    public Result<?> retrieve(
            @RequestParam @Size(max = 512, message = "检索词不能超过 512 个字符") String q,
            @RequestParam(required = false) @Positive(message = "知识库编号无效") Long baseId,
            @RequestParam(defaultValue = "4")
                    @Min(value = 1, message = "topK 须在 1~20 之间")
                    @Max(value = 20, message = "topK 须在 1~20 之间")
                    int topK) {
        return Result.ok(knowledge.retrieve(q, baseId, topK));
    }

    /** 临床负责人录入新循证指南摘要（默认待审核状态，审核通过后方可进入 RAG）。 */
    @PostMapping("/evidence/add")
    public Result<?> addDoc(
            @Valid @RequestBody WriteRequests.KnowledgeAdd body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long baseId = body.baseId() == null ? 1 : body.baseId();
        String title = body.title().trim();
        String content = body.content().trim();
        return Result.ok(
                Map.of(
                        "docId",
                        knowledge.addDoc(
                                baseId,
                                title,
                                content,
                                principal == null ? null : principal.username())));
    }

    /** 临床负责人上传 TXT/MD 指南文档。 */
    @PostMapping(value = "/evidence/upload", consumes = "multipart/form-data")
    public Result<?> uploadDoc(
            @RequestParam @Positive(message = "知识库编号无效") long baseId,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            @AuthenticationPrincipal AuthPrincipal principal)
            throws Exception {
        String name = file.getOriginalFilename() == null ? "doc.txt" : file.getOriginalFilename();
        String lower = name.toLowerCase(java.util.Locale.ROOT);
        if (!(lower.endsWith(".txt") || lower.endsWith(".md"))) {
            throw new com.hospital.v2.common.BizException("知识库上传仅支持 TXT 或 Markdown 文件");
        }
        if (file.getSize() > 10L * 1024 * 1024) {
            throw new com.hospital.v2.common.BizException("知识库文件不能超过 10 MB");
        }
        String text =
                new String(file.getBytes(), java.nio.charset.StandardCharsets.UTF_8)
                        .replaceAll("(?m)^#{1,6}\\s*", "")
                        .replaceAll("\\*+", "")
                        .replaceAll("`+", "");
        if (text.isBlank()) throw new com.hospital.v2.common.BizException("文件内容为空");
        return Result.ok(
                Map.of(
                        "docId",
                        knowledge.addDoc(
                                baseId,
                                name,
                                text,
                                principal == null ? null : principal.username()),
                        "chars",
                        text.length()));
    }
}
