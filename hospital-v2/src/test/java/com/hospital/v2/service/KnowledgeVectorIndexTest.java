package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.hospital.v2.config.EmbeddingGateway;
import com.hospital.v2.config.HospitalProps;
import com.hospital.v2.dao.Db;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

/** 知识索引：启动重建、文档增量更新/落出、向量不可用时关键词回退。 */
class KnowledgeVectorIndexTest {

    private Map<String, Object> segment(long id, long docId, String content, String embedding) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("doc_id", docId);
        row.put("base_id", 1L);
        row.put("content", content);
        row.put("embedding", embedding);
        row.put("embedding_model", "test-model");
        row.put("source_title", "指南" + docId);
        return row;
    }

    @Test
    void rebuildIncrementalAndKeywordFallback() {
        Db db = mock(Db.class);
        EmbeddingGateway embed = mock(EmbeddingGateway.class);
        AtomicReference<List<Map<String, Object>>> docRows = new AtomicReference<>(List.of());
        when(db.query(anyString(), anyMap()))
                .thenAnswer(
                        inv -> {
                            String sql = inv.getArgument(0);
                            if (sql.contains("s.doc_id=:doc_id")) return docRows.get();
                            return List.of(segment(1, 1, "哮喘急性发作呼气峰流速评估", "[1,0,0]"));
                        });
        // 向量不可用：纯关键词回退仍应命中。
        when(embed.embedOrNull(anyString())).thenReturn(null);
        when(embed.activeModelName()).thenReturn("test-model");
        KnowledgeService knowledge = new KnowledgeService(db, embed, new HospitalProps());

        knowledge.rebuildIndex();
        assertEquals(1, knowledge.indexedSegmentCount());
        List<Map<String, Object>> hits = knowledge.retrieve("呼气峰流速", 1L, 3);
        assertEquals(1, hits.size());
        assertEquals(1L, ((Number) hits.get(0).get("id")).longValue());

        // 增量加入新文档片段（审核通过后 refreshDocIndex 的等效路径）。
        docRows.set(List.of(segment(2, 2, "糖尿病酮症酸中毒补液原则", "[0,1,0]")));
        knowledge.refreshDocIndex(2L);
        assertEquals(2, knowledge.indexedSegmentCount());
        assertEquals(
                2L, ((Number) knowledge.retrieve("酮症酸中毒", 1L, 3).get(0).get("id")).longValue());

        // 文档退回/退休/UNVERIFIED：eligible 查询返回空，片段落出索引。
        docRows.set(List.of());
        knowledge.refreshDocIndex(2L);
        assertEquals(1, knowledge.indexedSegmentCount());
        assertTrue(knowledge.retrieve("酮症酸中毒", 1L, 3).isEmpty());
    }

    @Test
    void vectorRetrievalRanksNearestFirst() {
        Db db = mock(Db.class);
        EmbeddingGateway embed = mock(EmbeddingGateway.class);
        when(db.query(anyString(), anyMap()))
                .thenReturn(
                        List.of(
                                segment(1, 1, "无关内容甲", "[0,1,0]"),
                                segment(2, 2, "无关内容乙", "[1,0,0]")));
        when(embed.embedOrNull(anyString())).thenReturn(new float[] {1, 0, 0});
        when(embed.activeModelName()).thenReturn("test-model");
        KnowledgeService knowledge = new KnowledgeService(db, embed, new HospitalProps());
        knowledge.rebuildIndex();
        List<Map<String, Object>> hits = knowledge.retrieve("查询", null, 2);
        assertFalse(hits.isEmpty());
        assertEquals(2L, ((Number) hits.get(0).get("id")).longValue());
    }
}
