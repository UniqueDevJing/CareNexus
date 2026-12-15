package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.config.EmbeddingGateway;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** HNSW 索引：召回率、过滤、墓碑删除与增量更新。 */
class HnswVectorIndexTest {

    private float[] randomVector(Random random, int dim) {
        float[] v = new float[dim];
        for (int i = 0; i < dim; i++) v[i] = (float) random.nextGaussian();
        return v;
    }

    @Test
    void recallAgainstBruteForce() {
        Random random = new Random(42);
        int dim = 32;
        int n = 2000;
        HnswVectorIndex index = new HnswVectorIndex();
        List<float[]> vectors = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            float[] v = randomVector(random, dim);
            vectors.add(v);
            index.add(i + 1L, v);
        }
        assertEquals(n, index.size());

        double totalRecall = 0;
        int queries = 20;
        for (int q = 0; q < queries; q++) {
            float[] query = randomVector(random, dim);
            Set<Long> brute = new HashSet<>();
            List<Integer> order = new ArrayList<>();
            for (int i = 0; i < n; i++) order.add(i);
            order.sort(
                    Comparator.comparingDouble(
                                    (Integer i) -> EmbeddingGateway.cosine(query, vectors.get(i)))
                            .reversed());
            for (int i = 0; i < 10; i++) brute.add(order.get(i) + 1L);
            List<HnswVectorIndex.Hit> hits = index.search(query, 10, id -> true);
            assertEquals(10, hits.size());
            long found = hits.stream().filter(h -> brute.contains(h.id())).count();
            totalRecall += found / 10.0;
        }
        assertTrue(
                totalRecall / queries >= 0.8,
                "HNSW top10 平均召回应 >= 0.8，实际 " + totalRecall / queries);
    }

    @Test
    void filterAndTombstoneRemove() {
        HnswVectorIndex index = new HnswVectorIndex();
        Random random = new Random(7);
        for (int i = 0; i < 500; i++) index.add(i + 1L, randomVector(random, 16));
        float[] query = randomVector(random, 16);

        List<HnswVectorIndex.Hit> evenOnly = index.search(query, 10, id -> id % 2 == 0);
        assertFalse(evenOnly.isEmpty());
        assertTrue(evenOnly.stream().allMatch(h -> h.id() % 2 == 0));

        long topId = index.search(query, 1, id -> true).get(0).id();
        index.remove(topId);
        assertEquals(499, index.size());
        assertTrue(index.search(query, 10, id -> true).stream().noneMatch(h -> h.id() == topId));

        // 增量重新加入（向量更新）后恢复可见。
        index.add(topId, query);
        assertEquals(500, index.size());
        assertEquals(topId, index.search(query, 1, id -> true).get(0).id());
    }

    @Test
    void emptyAndInvalidInput() {
        HnswVectorIndex index = new HnswVectorIndex();
        assertTrue(index.search(new float[] {1, 0}, 5, id -> true).isEmpty());
        index.add(1L, new float[0]);
        assertEquals(0, index.size());
        index.add(1L, new float[] {1, 0});
        assertTrue(index.search(null, 5, id -> true).isEmpty());
        assertEquals(1, index.search(new float[] {1, 0}, 5, id -> true).size());
    }
}
