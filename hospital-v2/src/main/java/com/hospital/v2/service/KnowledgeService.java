package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.config.EmbeddingGateway;
import com.hospital.v2.config.HospitalProps;
import com.hospital.v2.dao.Db;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * 医学知识库混合 RAG： 1) 内存向量快照热缓存（避免每次请求全表解析 JSON 数组）； 2) 文档自动语义分块切片（400 字窗口 + 50 字重叠）； 3) 向量余弦 +
 * 医学关键词匹配度 RRF 混合检索。
 */
@Service
public class KnowledgeService {
    /** 知识正文字符上限，与前端「文件 ≤10MB、正文 ≤20 万字」提示保持一致。 */
    public static final int MAX_CONTENT_CHARS = 200_000;

    private static final int MAX_RETRIEVE_TOP_K = 20;
    private static final int CHUNK_SIZE = 400;
    private static final int CHUNK_OVERLAP = 50;

    private final Db db;
    private final EmbeddingGateway embed;
    private final HospitalProps props;
    private volatile List<CachedSegment> indexCache;

    private record CachedSegment(
            long id,
            long baseId,
            Map<String, Object> metadata,
            float[] vector,
            String contentLower) {}

    public KnowledgeService(Db db, EmbeddingGateway embed, HospitalProps props) {
        this.db = db;
        this.embed = embed;
        this.props = props;
    }

    public void invalidateCache() {
        this.indexCache = null;
    }

    public List<Map<String, Object>> listBases() {
        return db.query("SELECT * FROM knowledge_base ORDER BY id", Map.of());
    }

    public List<Map<String, Object>> listDocs(Long baseId) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("base_id", baseId);
        return db.query("SELECT * FROM knowledge_doc WHERE base_id=:base_id ORDER BY id", p);
    }

    public Map<String, Object> reviewDoc(
            long docId, String reviewStatus, String note, String reviewer) {
        return reviewDoc(docId, reviewStatus, note, reviewer, Map.of());
    }

    public Map<String, Object> reviewDoc(
            long docId,
            String reviewStatus,
            String note,
            String reviewer,
            Map<String, Object> source) {
        com.hospital.v2.common.InputValidation.maxLength("审核备注", note, 512);
        if (source != null) {
            com.hospital.v2.common.InputValidation.maxLength(
                    "来源机构", source.get("sourceOrganization"), 128);
            com.hospital.v2.common.InputValidation.maxLength("来源链接", source.get("sourceUrl"), 768);
            com.hospital.v2.common.InputValidation.maxLength(
                    "来源版本", source.get("sourceVersion"), 64);
            com.hospital.v2.common.InputValidation.maxLength(
                    "来源 DOI", source.get("sourceDoi"), 128);
        }
        Set<String> allowed =
                Set.of("PENDING_REVIEW", "SOURCE_VERIFIED", "CLINICIAN_APPROVED", "RETIRED");
        if (!allowed.contains(reviewStatus)) throw new BizException("不支持的知识审核状态");
        source = source == null ? Map.of() : source;
        Map<String, Object> doc =
                db.queryOne(
                        "SELECT id, review_status, source_url, source_organization, uploaded_by FROM knowledge_doc WHERE id=:id",
                        Map.of("id", docId));
        if (doc == null) throw new BizException("知识文档不存在");
        String current = String.valueOf(doc.get("review_status"));
        String uploader =
                doc.get("uploaded_by") == null ? "" : String.valueOf(doc.get("uploaded_by"));
        boolean approving =
                "SOURCE_VERIFIED".equals(reviewStatus) || "CLINICIAN_APPROVED".equals(reviewStatus);
        // 上传/审核分离：上传者不能审核自己上传的文档（种子文档 uploaded_by 为空，不受影响）。
        if (approving && !uploader.isBlank() && uploader.equals(reviewer)) {
            throw new BizException(403, "上传者不能审核自己上传的知识文档");
        }
        Map<String, Object> sourceFields = new LinkedHashMap<>();
        putIfPresent(sourceFields, "source_organization", source.get("sourceOrganization"));
        putIfPresent(sourceFields, "source_url", source.get("sourceUrl"));
        putIfPresent(sourceFields, "source_version", source.get("sourceVersion"));
        putIfPresent(sourceFields, "source_doi", source.get("sourceDoi"));
        // 来源登记与审核通过分离：同请求自填来源不得直接通过，须先登记（PENDING_REVIEW）再审核。
        if (approving && !sourceFields.isEmpty()) {
            throw new BizException("来源须先登记再审核，不能在审核通过的同一请求中自填来源");
        }
        // 状态迁移限制：终态 RETIRED 不可再改；PENDING 同态仅允许登记来源。
        boolean sourceRegistration =
                "PENDING_REVIEW".equals(current)
                        && "PENDING_REVIEW".equals(reviewStatus)
                        && !sourceFields.isEmpty();
        if (!sourceRegistration && !transitionAllowed(current, reviewStatus)) {
            throw new BizException("知识文档状态不允许从 " + current + " 变更为 " + reviewStatus);
        }
        if (!sourceFields.isEmpty()) {
            sourceFields.putIfAbsent("source_organization", null);
            sourceFields.putIfAbsent("source_url", null);
            sourceFields.putIfAbsent("source_version", null);
            sourceFields.putIfAbsent("source_doi", null);
            sourceFields.put("id", docId);
            db.update(
                    "UPDATE knowledge_doc SET source_organization=COALESCE(:source_organization, source_organization), "
                            + "source_url=COALESCE(:source_url, source_url), source_version=COALESCE(:source_version, source_version), "
                            + "source_doi=COALESCE(:source_doi, source_doi) WHERE id=:id",
                    sourceFields);
            doc =
                    db.queryOne(
                            "SELECT id, review_status, source_url, source_organization, uploaded_by FROM knowledge_doc WHERE id=:id",
                            Map.of("id", docId));
        }
        if (approving
                && (doc.get("source_url") == null
                        || String.valueOf(doc.get("source_url")).isBlank()
                        || doc.get("source_organization") == null
                        || String.valueOf(doc.get("source_organization")).isBlank())) {
            throw new BizException("来源核验前必须登记权威来源机构和链接");
        }
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("id", docId);
        p.put("status", reviewStatus);
        p.put("note", note == null ? "" : note.trim());
        p.put("reviewer", reviewer == null ? "admin" : reviewer);
        // 临床审核通过后权威等级脱离 UNVERIFIED，方可进入检索；其余状态不改等级。
        String authoritySql =
                "CLINICIAN_APPROVED".equals(reviewStatus)
                        ? ", authority_level=CASE WHEN authority_level='UNVERIFIED' THEN 'REVIEWED_SOURCE' ELSE authority_level END"
                        : "";
        db.update(
                "UPDATE knowledge_doc SET review_status=:status, review_note=:note, reviewed_by=:reviewer, "
                        + "reviewed_at=CURRENT_TIMESTAMP"
                        + authoritySql
                        + " WHERE id=:id",
                p);
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        p.get("reviewer"),
                        "action",
                        "KNOWLEDGE_REVIEW",
                        "target",
                        "knowledge_doc:" + docId,
                        "detail",
                        current + " -> " + reviewStatus));
        invalidateCache();
        return db.queryOne("SELECT * FROM knowledge_doc WHERE id=:id", Map.of("id", docId));
    }

    private boolean transitionAllowed(String current, String next) {
        return switch (current) {
            case "PENDING_REVIEW" ->
                    Set.of("SOURCE_VERIFIED", "CLINICIAN_APPROVED", "RETIRED").contains(next);
            case "SOURCE_VERIFIED" ->
                    Set.of("CLINICIAN_APPROVED", "RETIRED", "PENDING_REVIEW").contains(next);
            case "CLINICIAN_APPROVED" -> "RETIRED".equals(next);
            default -> false;
        };
    }

    private void putIfPresent(Map<String, Object> target, String key, Object value) {
        if (value == null) return;
        String text = String.valueOf(value).trim();
        if (!text.isBlank()) target.put(key, text);
    }

    /** 新增文档并按语义段落自动切片（400 字/块，重叠 50 字）后向量化入库。 */
    public long addDoc(long baseId, String title, String content) {
        return addDoc(baseId, title, content, null);
    }

    public long addDoc(long baseId, String title, String content, String uploadedBy) {
        // 标题与列宽对齐；正文上限防止单文档切片/向量化放大。
        // 口径与前端提示一致：上传文件 ≤10MB 且提取正文 ≤20 万字，超限明确报错不截断。
        com.hospital.v2.common.InputValidation.maxLength("知识文档标题", title, 128);
        com.hospital.v2.common.InputValidation.maxLength("知识文档正文", content, MAX_CONTENT_CHARS);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("base_id", baseId);
        d.put("title", title);
        d.put("uploaded_by", uploadedBy);
        long docId =
                db.insert(
                        "INSERT INTO knowledge_doc (base_id, title, source_type, status, authority_level, review_status, uploaded_by) "
                                + "VALUES (:base_id,:title,'UPLOAD','READY','UNVERIFIED','PENDING_REVIEW',:uploaded_by)",
                        d);
        List<String> chunks = splitChunks(content);
        for (int i = 0; i < chunks.size(); i++) {
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("doc_id", docId);
            s.put("base_id", baseId);
            s.put("content", chunks.get(i));
            s.put("section_ref", "片段 " + (i + 1) + "/" + chunks.size());
            s.put("safety_note", "未完成来源和临床审核，不进入默认临床检索。仅供管理员审阅。");
            long segId =
                    db.insert(
                            "INSERT INTO knowledge_segment (doc_id, base_id, content, section_ref, vector_status, safety_note) "
                                    + "VALUES (:doc_id,:base_id,:content,:section_ref,'PENDING',:safety_note)",
                            s);
            embedSegment(segId, chunks.get(i));
        }
        invalidateCache();
        return docId;
    }

    List<String> splitChunks(String content) {
        if (content == null || content.isBlank()) return List.of("");
        String normalized = content.trim();
        if (normalized.length() <= CHUNK_SIZE) return List.of(normalized);
        List<String> chunks = new ArrayList<>();
        int start = 0;
        while (start < normalized.length()) {
            int end = Math.min(normalized.length(), start + CHUNK_SIZE);
            chunks.add(normalized.substring(start, end));
            if (end >= normalized.length()) break;
            start = Math.max(start + 1, end - CHUNK_OVERLAP);
        }
        return chunks;
    }

    private void embedSegment(long segId, String content) {
        float[] v = embed.embed(content);
        Map<String, Object> u = new LinkedHashMap<>();
        u.put("emb", EmbeddingGateway.toJson(v));
        u.put("id", segId);
        db.update(
                "UPDATE knowledge_segment SET embedding=:emb, vector_status='READY' WHERE id=:id",
                u);
    }

    public void embedPending() {
        List<Map<String, Object>> pending =
                db.query(
                        "SELECT id, content FROM knowledge_segment WHERE vector_status='PENDING'",
                        Map.of());
        if (pending.isEmpty()) return;
        for (Map<String, Object> row : pending) {
            embedSegment(((Number) row.get("id")).longValue(), (String) row.get("content"));
        }
        invalidateCache();
    }

    private List<CachedSegment> loadOrGetCache() {
        List<CachedSegment> current = this.indexCache;
        if (current != null) return current;
        synchronized (this) {
            if (this.indexCache != null) return this.indexCache;
            String sql =
                    "SELECT s.id, s.doc_id, s.base_id, s.content, s.embedding, s.section_ref, s.page_ref, "
                            + "s.citation_key, s.safety_note, d.title source_title, d.source_type, d.authority_level, "
                            + "d.source_organization, d.source_url, d.source_doi, d.source_version, d.source_published_at, "
                            + "d.jurisdiction, d.population, d.evidence_grade, d.review_status, d.review_note, d.license_note "
                            + "FROM knowledge_segment s JOIN knowledge_doc d ON d.id=s.doc_id "
                            + "WHERE s.vector_status='READY' AND d.status='READY' "
                            + "AND d.review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                            + "AND d.authority_level <> 'UNVERIFIED'";
            List<Map<String, Object>> rows = db.query(sql, Map.of());
            List<CachedSegment> built = new ArrayList<>(rows.size());
            for (Map<String, Object> r : rows) {
                float[] vec = EmbeddingGateway.fromJson((String) r.get("embedding"));
                Map<String, Object> meta = new LinkedHashMap<>(r);
                meta.remove("embedding");
                long id = ((Number) r.get("id")).longValue();
                long baseId = ((Number) r.get("base_id")).longValue();
                String lower =
                        String.valueOf(r.getOrDefault("content", "")).toLowerCase()
                                + " "
                                + String.valueOf(r.getOrDefault("source_title", "")).toLowerCase();
                built.add(new CachedSegment(id, baseId, meta, vec, lower));
            }
            this.indexCache = List.copyOf(built);
            return this.indexCache;
        }
    }

    /** 混合检索：热缓存向量余弦相似度 + 医学词元精确匹配度 RRF 融合。 */
    public List<Map<String, Object>> retrieve(String query, Long baseId, int topK) {
        List<CachedSegment> all = loadOrGetCache();
        List<CachedSegment> cands =
                baseId == null ? all : all.stream().filter(s -> s.baseId() == baseId).toList();
        if (cands.isEmpty()) return List.of();

        float[] q = embed.embedOrNull(query == null ? "" : query);
        int requestedK = topK <= 0 ? props.getRag().getTopK() : topK;
        int k = Math.min(Math.max(requestedK, 1), Math.min(MAX_RETRIEVE_TOP_K, cands.size()));

        List<String> terms = extractTerms(query);
        record Scored(CachedSegment seg, double vecSim, double kwScore) {}
        List<Scored> scored = new ArrayList<>(cands.size());
        for (CachedSegment c : cands) {
            double sim = q == null ? 0.0 : EmbeddingGateway.cosine(q, c.vector());
            double kw = keywordScore(c.contentLower(), terms);
            scored.add(new Scored(c, sim, kw));
        }

        // RRF 融合：仅当向量可用时纳入向量排名，否则纯关键词检索兜底
        Map<Long, Double> rrf = new HashMap<>();
        if (q != null) {
            List<Scored> byVec = new ArrayList<>(scored);
            byVec.sort((a, b) -> Double.compare(b.vecSim(), a.vecSim()));
            for (int i = 0; i < byVec.size(); i++) {
                rrf.merge(byVec.get(i).seg().id(), 1.0 / (60.0 + i + 1), Double::sum);
            }
        }
        List<Scored> byKw = new ArrayList<>(scored);
        byKw.sort((a, b) -> Double.compare(b.kwScore(), a.kwScore()));
        for (int i = 0; i < byKw.size(); i++) {
            if (byKw.get(i).kwScore() > 0) {
                rrf.merge(byKw.get(i).seg().id(), 1.0 / (60.0 + i + 1), Double::sum);
            }
        }

        scored.sort(
                Comparator.comparingDouble((Scored s) -> rrf.getOrDefault(s.seg().id(), 0.0))
                        .thenComparingDouble(Scored::vecSim)
                        .reversed());

        List<Map<String, Object>> out = new ArrayList<>();
        double th = props.getRag().getScoreThreshold();
        for (Scored s : scored) {
            if (out.size() >= k) break;
            if (s.vecSim() >= th || s.kwScore() > 0) {
                Map<String, Object> item = new LinkedHashMap<>(s.seg().metadata());
                item.put("score", Math.round(s.vecSim() * 1000.0) / 1000.0);
                item.put("clinical_use", "DECISION_SUPPORT_ONLY");
                item.put("source_notice", "来源摘要不能替代医生诊断、检查或处方；遇到危险信号应立即线下就医。");
                out.add(item);
            }
        }
        return out;
    }

    private List<String> extractTerms(String query) {
        if (query == null || query.isBlank()) return List.of();
        String clean = query.toLowerCase().replaceAll("[^\\p{IsHan}a-z0-9]", " ").trim();
        List<String> terms = new ArrayList<>();
        for (String token : clean.split("\\s+")) {
            if (token.isBlank()) continue;
            terms.add(token);
            if (token.length() > 2 && token.matches("[\\p{IsHan}]+")) {
                for (int i = 0; i <= token.length() - 2; i++) {
                    terms.add(token.substring(i, i + 2));
                }
            }
        }
        return terms;
    }

    private double keywordScore(String lowerText, List<String> terms) {
        if (terms.isEmpty()) return 0.0;
        int hits = 0;
        for (String t : terms) {
            if (lowerText.contains(t)) hits++;
        }
        return (double) hits / terms.size();
    }
}
