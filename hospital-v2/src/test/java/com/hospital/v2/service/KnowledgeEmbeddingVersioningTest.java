package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.*;

import com.hospital.v2.config.EmbeddingGateway;
import com.hospital.v2.config.HospitalProps;
import com.hospital.v2.dao.Db;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class KnowledgeEmbeddingVersioningTest {

    @Test
    @SuppressWarnings("unchecked")
    void embedPendingReEmbedsMismatchedModelAndPersistsModelAndDim() {
        Db db = mock(Db.class);
        EmbeddingGateway embed = mock(EmbeddingGateway.class);
        HospitalProps props = new HospitalProps();

        when(embed.activeModelName()).thenReturn("text-embedding-v3");
        when(embed.activeDim()).thenReturn(4);
        when(embed.embedOrNull("胸痛急救指南")).thenReturn(new float[] {0.1f, 0.2f, 0.3f, 0.4f});
        when(db.query(contains("embedding_model"), anyMap()))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "id",
                                        10L,
                                        "doc_id",
                                        2L,
                                        "content",
                                        "胸痛急救指南",
                                        "embedding_model",
                                        "local-hash-64",
                                        "embedding_dim",
                                        64)));
        when(db.query(contains("WHERE s.vector_status='READY'"), anyMap())).thenReturn(List.of());

        KnowledgeService service = new KnowledgeService(db, embed, props);
        service.embedPending();

        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(db).update(contains("embedding_model=:model, embedding_dim=:dim"), captor.capture());
        Map<String, Object> params = captor.getValue();
        assertEquals("text-embedding-v3", params.get("model"));
        assertEquals(4, params.get("dim"));
        assertEquals(10L, params.get("id"));
    }

    @Test
    void embedPendingSkipsOverwriteWhenRemoteEmbedReturnsNull() {
        Db db = mock(Db.class);
        EmbeddingGateway embed = mock(EmbeddingGateway.class);
        HospitalProps props = new HospitalProps();

        when(embed.activeModelName()).thenReturn("text-embedding-v3");
        when(embed.activeDim()).thenReturn(4);
        when(embed.embedOrNull(anyString())).thenReturn(null);
        when(db.query(contains("embedding_model"), anyMap()))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "id",
                                        11L,
                                        "doc_id",
                                        2L,
                                        "content",
                                        "急性卒中识别",
                                        "embedding_model",
                                        "text-embedding-v3",
                                        "embedding_dim",
                                        4)));
        when(db.query(contains("WHERE s.vector_status='READY'"), anyMap())).thenReturn(List.of());

        KnowledgeService service = new KnowledgeService(db, embed, props);
        service.embedPending();

        verify(db, never()).update(contains("UPDATE knowledge_segment"), anyMap());
    }

    @Test
    void retrieveExposesRrfScoreVecSimAndKwScore() {
        Db db = mock(Db.class);
        EmbeddingGateway embed = mock(EmbeddingGateway.class);
        HospitalProps props = new HospitalProps();

        when(embed.embedOrNull(anyString())).thenReturn(new float[] {1f, 0f});
        when(db.query(contains("WHERE s.vector_status='READY'"), anyMap()))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "id",
                                        1L,
                                        "doc_id",
                                        1L,
                                        "base_id",
                                        1L,
                                        "content",
                                        "持续胸痛伴冷汗需立即急诊排查",
                                        "embedding",
                                        "[1.0,0.0]",
                                        "title",
                                        "胸痛分诊指南")));

        KnowledgeService service = new KnowledgeService(db, embed, props);
        List<Map<String, Object>> hits = service.retrieve("胸痛", null, 3);

        assertEquals(1, hits.size());
        Map<String, Object> first = hits.get(0);
        assertEquals(1.0, first.get("score"));
        assertEquals(1.0, first.get("vecSim"));
        assertNotNull(first.get("kwScore"));
        assertNotNull(first.get("rrfScore"));
        assertTrue(((Number) first.get("rrfScore")).doubleValue() > 0.0);
    }
}
