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
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 医学知识库混合 RAG： 1) 进程内 HNSW 向量索引 + 关键词倒排索引（启动重建、文档变更增量更新， 不再每次全量扫描）； 2) 文档自动语义分块切片（400 字窗口 + 50
 * 字重叠）； 3) 向量近邻 + 医学关键词匹配度 RRF 混合检索，向量不可用时纯关键词回退。 仅 SOURCE_VERIFIED/CLINICIAN_APPROVED 且
 * authority_level 非 UNVERIFIED 的片段进入索引。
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

    /** 小规模语料直接精确扫描，保证召回；超过后走 HNSW 近似检索。 */
    private static final int EXACT_SCAN_LIMIT = 256;

    private final HospitalProps props;
    private volatile IndexState indexState;

    private record CachedSegment(
            long id,
            long docId,
            long baseId,
            Map<String, Object> metadata,
            float[] vector,
            String embeddingModel,
            String contentLower,
            Set<String> terms) {}

    /** 可增量维护的索引状态：片段表 + HNSW 向量索引 + 关键词倒排。 */
    private static final class IndexState {
        final Map<Long, CachedSegment> segments = new ConcurrentHashMap<>();
        final HnswVectorIndex vectors = new HnswVectorIndex();
        final Map<String, Set<Long>> keywordIndex = new ConcurrentHashMap<>();
    }

    public KnowledgeService(Db db, EmbeddingGateway embed, HospitalProps props) {
        this.db = db;
        this.embed = embed;
        this.props = props;
    }

    public void invalidateCache() {
        this.indexState = null;
    }

    /** 启动/全量重建索引（H2/MySQL 同一 SQL，仅加载可进入临床检索的片段）。 */
    public synchronized void rebuildIndex() {
        IndexState built = new IndexState();
        for (Map<String, Object> row : db.query(eligibleSql(null), Map.of())) {
            addToIndex(built, toSegment(row));
        }
        this.indexState = built;
        int mismatch = vectorSpaceMismatchCount();
        if (mismatch > 0) {
            log.warn(
                    "{} knowledge segments carry a stale embedding_model (active={}); "
                            + "they are excluded from vector ranking until re-embedded",
                    mismatch,
                    embed.activeModelName());
        }
    }

    /** 片段向量是否与当前生效模型处于同一向量空间；模型缺失或不一致一律视为不可用。 */
    private static boolean vectorUsable(CachedSegment seg, String activeModel) {
        return seg.vector() != null
                && seg.vector().length > 0
                && seg.embeddingModel() != null
                && seg.embeddingModel().equals(activeModel);
    }

    /** 当前索引中向量模型与生效模型不一致的片段数，供健康检查与运维告警使用。 */
    public int vectorSpaceMismatchCount() {
        IndexState state = ensureIndex();
        String activeModel = embed.activeModelName();
        int mismatch = 0;
        for (CachedSegment seg : state.segments.values()) {
            if (!vectorUsable(seg, activeModel)) mismatch++;
        }
        return mismatch;
    }

    private IndexState ensureIndex() {
        IndexState current = this.indexState;
        if (current != null) return current;
        synchronized (this) {
            if (this.indexState == null) rebuildIndex();
            return this.indexState;
        }
    }

    private static String eligibleSql(String docFilter) {
        return "SELECT s.id, s.doc_id, s.base_id, s.content, s.embedding, s.embedding_model, s.section_ref, s.page_ref, "
                + "s.citation_key, s.safety_note, d.title source_title, d.source_type, d.authority_level, "
                + "d.source_organization, d.source_url, d.source_doi, d.source_version, d.source_published_at, "
                + "d.jurisdiction, d.population, d.evidence_grade, d.review_status, d.review_note, d.license_note "
                + "FROM knowledge_segment s JOIN knowledge_doc d ON d.id=s.doc_id "
                + "WHERE s.vector_status='READY' AND d.status='READY' "
                + "AND d.review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                + "AND d.authority_level <> 'UNVERIFIED'"
                + (docFilter == null ? "" : " AND s.doc_id=:doc_id");
    }

    private CachedSegment toSegment(Map<String, Object> row) {
        float[] vec = EmbeddingGateway.fromJson((String) row.get("embedding"));
        Map<String, Object> meta = new LinkedHashMap<>(row);
        meta.remove("embedding");
        String lower =
                String.valueOf(row.getOrDefault("content", "")).toLowerCase()
                        + " "
                        + String.valueOf(row.getOrDefault("source_title", "")).toLowerCase();
        return new CachedSegment(
                ((Number) row.get("id")).longValue(),
                ((Number) row.get("doc_id")).longValue(),
                ((Number) row.get("base_id")).longValue(),
                meta,
                vec,
                row.get("embedding_model") == null
                        ? null
                        : String.valueOf(row.get("embedding_model")),
                lower,
                Set.copyOf(extractTerms(lower)));
    }

    private void addToIndex(IndexState state, CachedSegment segment) {
        removeFromIndex(state, segment.id());
        state.segments.put(segment.id(), segment);
        state.vectors.add(segment.id(), segment.vector());
        for (String term : segment.terms()) {
            state.keywordIndex
                    .computeIfAbsent(term, t -> ConcurrentHashMap.newKeySet())
                    .add(segment.id());
        }
    }

    private void removeFromIndex(IndexState state, long segmentId) {
        CachedSegment old = state.segments.remove(segmentId);
        if (old == null) return;
        state.vectors.remove(segmentId);
        for (String term : old.terms()) {
            Set<Long> ids = state.keywordIndex.get(term);
            if (ids != null) ids.remove(segmentId);
        }
    }

    /**
     * 文档级增量更新：先移除该文档旧片段，再按当前审核状态重新判定是否入索引 （退回/退休/UNVERIFIED 自然落出）。索引尚未构建时不触发全量加载，
     * 留待启动重建或首次检索。事务内变更延迟到提交后执行，回滚不污染索引。
     */
    void refreshDocIndex(long docId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(
                    new TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            refreshDocIndexNow(docId);
                        }
                    });
            return;
        }
        refreshDocIndexNow(docId);
    }

    private void refreshDocIndexNow(long docId) {
        IndexState state = this.indexState;
        if (state == null) return;
        synchronized (state) {
            List<Long> stale =
                    state.segments.values().stream()
                            .filter(seg -> seg.docId() == docId)
                            .map(CachedSegment::id)
                            .toList();
            stale.forEach(id -> removeFromIndex(state, id));
            for (Map<String, Object> row : db.query(eligibleSql("doc"), Map.of("doc_id", docId))) {
                addToIndex(state, toSegment(row));
            }
        }
    }

    /** 当前索引片段数（测试与运维观测）。 */
    int indexedSegmentCount() {
        IndexState state = this.indexState;
        return state == null ? 0 : state.segments.size();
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
        refreshDocIndex(docId);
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
        refreshDocIndex(docId);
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

    private static final org.slf4j.Logger log =
            org.slf4j.LoggerFactory.getLogger(KnowledgeService.class);

    private void embedSegment(long segId, String content) {
        float[] v = embed.embedOrNull(content);
        if (v == null || v.length == 0) {
            log.warn("skip embedding segment {}: embedding gateway returned null/empty", segId);
            return;
        }
        Map<String, Object> u = new LinkedHashMap<>();
        u.put("emb", EmbeddingGateway.toJson(v));
        u.put("model", embed.activeModelName());
        u.put("dim", v.length);
        u.put("id", segId);
        db.update(
                "UPDATE knowledge_segment SET embedding=:emb, embedding_model=:model, embedding_dim=:dim, vector_status='READY' WHERE id=:id",
                u);
    }

    public void embedPending() {
        String model = embed.activeModelName();
        int dim = embed.activeDim();
        List<Map<String, Object>> pending =
                db.query(
                        "SELECT id, doc_id, content, embedding_model, embedding_dim FROM knowledge_segment "
                                + "WHERE vector_status='PENDING' "
                                + "OR embedding_model IS NULL OR embedding_model <> :model "
                                + "OR embedding_dim IS NULL OR embedding_dim <> :dim",
                        Map.of("model", model, "dim", dim));
        if (pending.isEmpty()) return;
        long staleCount =
                pending.stream()
                        .filter(
                                row ->
                                        row.get("embedding_model") != null
                                                && !model.equals(
                                                        String.valueOf(row.get("embedding_model"))))
                        .count();
        if (staleCount > 0) {
            log.info(
                    "detected {} knowledge segments with mismatched embedding_model, re-embedding to {} (dim={})",
                    staleCount,
                    model,
                    dim);
        }
        Set<Long> docIds = new java.util.HashSet<>();
        for (Map<String, Object> row : pending) {
            embedSegment(((Number) row.get("id")).longValue(), (String) row.get("content"));
            docIds.add(((Number) row.get("doc_id")).longValue());
        }
        docIds.forEach(this::refreshDocIndex);
    }

    /**
     * 混合检索：HNSW 向量近邻候选 + 倒排关键词候选，候选集内精确打分后 RRF 融合。 小语料精确扫描保召回；向量不可用（远程 embedding 失败）时纯关键词回退。
     *
     * <p>向量空间版本门禁：只有 {@code embedding_model} 与当前生效模型一致的片段参与余弦计算，避免"旧模型向量 ×
     * 新模型查询向量"混算。模型不匹配的片段仍可被关键词命中，但向量分记 0，且不会进入向量排名。
     */
    public List<Map<String, Object>> retrieve(String query, Long baseId, int topK) {
        IndexState state = ensureIndex();
        if (state.segments.isEmpty()) return List.of();

        float[] q = embed.embedOrNull(query == null ? "" : query);
        String activeModel = embed.activeModelName();
        int requestedK = topK <= 0 ? props.getRag().getTopK() : topK;
        int k = Math.min(Math.max(requestedK, 1), MAX_RETRIEVE_TOP_K);
        List<String> terms = extractTerms(query);
        int candidateLimit = Math.max(k * 8, 64);

        // 向量候选：小语料全量精确，大语料 HNSW 近邻（baseId 过滤只作用于结果集）。
        List<HnswVectorIndex.Hit> vectorHits = List.of();
        if (q != null) {
            if (state.segments.size() <= EXACT_SCAN_LIMIT) {
                vectorHits =
                        state.segments.values().stream()
                                .filter(seg -> baseId == null || seg.baseId() == baseId)
                                .filter(seg -> vectorUsable(seg, activeModel))
                                .map(
                                        seg ->
                                                new HnswVectorIndex.Hit(
                                                        seg.id(),
                                                        EmbeddingGateway.cosine(q, seg.vector())))
                                .sorted(
                                        Comparator.comparingDouble(HnswVectorIndex.Hit::score)
                                                .reversed())
                                .limit(candidateLimit)
                                .toList();
            } else {
                vectorHits =
                        state.vectors.search(
                                q,
                                candidateLimit,
                                id -> {
                                    CachedSegment seg = state.segments.get(id);
                                    return seg != null
                                            && (baseId == null || seg.baseId() == baseId)
                                            && vectorUsable(seg, activeModel);
                                });
            }
        }

        // 关键词候选：倒排索引取并集，不再扫描全部片段正文。
        Set<Long> keywordIds = new java.util.HashSet<>();
        for (String term : terms) {
            Set<Long> ids = state.keywordIndex.get(term);
            if (ids != null) keywordIds.addAll(ids);
        }

        record Scored(CachedSegment seg, double vecSim, double kwScore) {}
        Map<Long, Scored> scoredById = new HashMap<>();
        for (HnswVectorIndex.Hit hit : vectorHits) {
            CachedSegment seg = state.segments.get(hit.id());
            if (seg != null) {
                scoredById.put(
                        seg.id(),
                        new Scored(seg, hit.score(), keywordScore(seg.contentLower(), terms)));
            }
        }
        for (Long id : keywordIds) {
            if (scoredById.containsKey(id)) continue;
            CachedSegment seg = state.segments.get(id);
            if (seg == null || (baseId != null && seg.baseId() != baseId)) continue;
            double sim =
                    (q == null || !vectorUsable(seg, activeModel))
                            ? 0.0
                            : EmbeddingGateway.cosine(q, seg.vector());
            scoredById.put(id, new Scored(seg, sim, keywordScore(seg.contentLower(), terms)));
        }
        if (scoredById.isEmpty()) return List.of();
        List<Scored> scored = new ArrayList<>(scoredById.values());

        // RRF 融合：向量排名与关键词排名（仅 kw>0）各贡献一份。
        Map<Long, Double> rrf = new HashMap<>();
        if (q != null) {
            Set<Long> vectorIds = new java.util.HashSet<>();
            vectorHits.forEach(h -> vectorIds.add(h.id()));
            List<Scored> byVec =
                    scored.stream()
                            .filter(sc -> vectorIds.contains(sc.seg().id()))
                            .sorted(Comparator.comparingDouble(Scored::vecSim).reversed())
                            .toList();
            for (int i = 0; i < byVec.size(); i++) {
                rrf.merge(byVec.get(i).seg().id(), 1.0 / (60.0 + i + 1), Double::sum);
            }
        }
        List<Scored> byKw =
                scored.stream()
                        .filter(sc -> sc.kwScore() > 0)
                        .sorted(Comparator.comparingDouble(Scored::kwScore).reversed())
                        .toList();
        for (int i = 0; i < byKw.size(); i++) {
            rrf.merge(byKw.get(i).seg().id(), 1.0 / (60.0 + i + 1), Double::sum);
        }

        scored.sort(
                Comparator.comparingDouble((Scored sc) -> rrf.getOrDefault(sc.seg().id(), 0.0))
                        .thenComparingDouble(Scored::vecSim)
                        .reversed());

        List<Map<String, Object>> out = new ArrayList<>();
        double th = props.getRag().getScoreThreshold();
        for (Scored sc : scored) {
            if (out.size() >= k) break;
            if (sc.vecSim() >= th || sc.kwScore() > 0) {
                Map<String, Object> item = new LinkedHashMap<>(sc.seg().metadata());
                double vecRounded = Math.round(sc.vecSim() * 1000.0) / 1000.0;
                double kwRounded = Math.round(sc.kwScore() * 1000.0) / 1000.0;
                double rrfRounded =
                        Math.round(rrf.getOrDefault(sc.seg().id(), 0.0) * 1_000_000.0)
                                / 1_000_000.0;
                item.put("score", vecRounded);
                item.put("vecSim", vecRounded);
                item.put("kwScore", kwRounded);
                item.put("rrfScore", rrfRounded);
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
