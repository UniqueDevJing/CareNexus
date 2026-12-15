package com.hospital.v2.service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.function.LongPredicate;

/**
 * 进程内 HNSW 近似最近邻索引（余弦距离，零外部依赖）。
 *
 * <p>替代全量余弦扫描：查询复杂度约 O(log N · efSearch)。支持增量 add / 墓碑 remove 与带过滤的检索
 * （过滤只作用于结果集，图遍历仍可经过被过滤节点，避免子集断连）。 节点层级由 id 确定性哈希决定，启动重建结果可复现。全部方法同步，适配低频写入、高频读取的知识库场景。
 */
final class HnswVectorIndex {

    record Hit(long id, double score) {}

    private static final int M = 16;
    private static final int M_MAX_0 = 32;
    private static final int EF_CONSTRUCTION = 200;
    private static final int EF_SEARCH = 64;
    private static final double LEVEL_MULTIPLIER = 1.0 / Math.log(M);

    private static final class Node {
        float[] vector;
        final int level;
        final List<List<Long>> neighbors = new ArrayList<>();
        boolean deleted;

        Node(float[] vector, int level) {
            this.vector = vector;
            this.level = level;
            for (int i = 0; i <= level; i++) neighbors.add(new ArrayList<>());
        }
    }

    private final Map<Long, Node> nodes = new HashMap<>();
    private long entryPoint = -1;
    private int maxLevel = -1;
    private int liveCount = 0;

    synchronized int size() {
        return liveCount;
    }

    synchronized void add(long id, float[] rawVector) {
        if (rawVector == null || rawVector.length == 0) return;
        float[] vector = normalize(rawVector);
        Node existing = nodes.get(id);
        if (existing != null) {
            if (existing.deleted) liveCount++;
            existing.vector = vector;
            existing.deleted = false;
            return;
        }
        Node node = new Node(vector, levelFor(id));
        nodes.put(id, node);
        liveCount++;
        if (entryPoint == -1) {
            entryPoint = id;
            maxLevel = node.level;
            return;
        }
        long current = entryPoint;
        for (int layer = maxLevel; layer > node.level; layer--) {
            current = greedyClosest(vector, current, layer);
        }
        for (int layer = Math.min(node.level, maxLevel); layer >= 0; layer--) {
            List<Hit> candidates =
                    searchLayer(vector, List.of(current), EF_CONSTRUCTION, layer, null);
            int limit = layer == 0 ? M_MAX_0 : M;
            List<Long> selected = new ArrayList<>();
            for (Hit hit : candidates) {
                if (hit.id() != id && selected.size() < limit) selected.add(hit.id());
            }
            node.neighbors.get(layer).addAll(selected);
            for (long neighborId : selected) {
                Node neighbor = nodes.get(neighborId);
                if (neighbor == null || layer > neighbor.level) continue;
                List<Long> links = neighbor.neighbors.get(layer);
                if (!links.contains(id)) links.add(id);
                prune(neighbor, layer, limit);
            }
            if (!candidates.isEmpty()) current = candidates.get(0).id();
        }
        if (node.level > maxLevel) {
            entryPoint = id;
            maxLevel = node.level;
        }
    }

    /** 墓碑删除：节点保留在图中供遍历，结果集排除。 */
    synchronized void remove(long id) {
        Node node = nodes.get(id);
        if (node != null && !node.deleted) {
            node.deleted = true;
            liveCount--;
        }
    }

    synchronized List<Hit> search(float[] rawQuery, int limit, LongPredicate filter) {
        if (rawQuery == null || rawQuery.length == 0 || limit <= 0 || entryPoint == -1) {
            return List.of();
        }
        float[] query = normalize(rawQuery);
        long current = entryPoint;
        for (int layer = maxLevel; layer > 0; layer--) {
            current = greedyClosest(query, current, layer);
        }
        int ef = Math.max(EF_SEARCH, limit * 4);
        List<Hit> hits = searchLayer(query, List.of(current), ef, 0, filter);
        return hits.size() <= limit ? hits : new ArrayList<>(hits.subList(0, limit));
    }

    private long greedyClosest(float[] query, long start, int layer) {
        long best = start;
        double bestDist = distance(query, nodes.get(best).vector);
        boolean improved = true;
        while (improved) {
            improved = false;
            Node node = nodes.get(best);
            if (node == null || layer > node.level) break;
            for (long neighborId : node.neighbors.get(layer)) {
                Node neighbor = nodes.get(neighborId);
                if (neighbor == null) continue;
                double dist = distance(query, neighbor.vector);
                if (dist < bestDist) {
                    bestDist = dist;
                    best = neighborId;
                    improved = true;
                }
            }
        }
        return best;
    }

    /** 单层束搜索。filter 为 null 时全部节点可入选（建图）；否则仅未删除且通过 filter 的节点进入结果， 但遍历扩展不受 filter 限制。结果按相似度降序。 */
    private List<Hit> searchLayer(
            float[] query, List<Long> entries, int ef, int layer, LongPredicate filter) {
        Set<Long> visited = new HashSet<>();
        // 待扩展：距离升序；结果集：距离降序（堆顶为最差），容量 ef。
        PriorityQueue<Hit> frontier =
                new PriorityQueue<>(Comparator.comparingDouble(h -> 1.0 - h.score()));
        PriorityQueue<Hit> results = new PriorityQueue<>(Comparator.comparingDouble(Hit::score));
        for (long entry : entries) {
            Node node = nodes.get(entry);
            if (node == null || !visited.add(entry)) continue;
            double score = dot(query, node.vector);
            frontier.add(new Hit(entry, score));
            if (eligible(entry, node, filter)) results.add(new Hit(entry, score));
        }
        while (!frontier.isEmpty()) {
            Hit current = frontier.poll();
            if (results.size() >= ef && current.score() < results.peek().score()) break;
            Node node = nodes.get(current.id());
            if (node == null || layer > node.level) continue;
            for (long neighborId : node.neighbors.get(layer)) {
                if (!visited.add(neighborId)) continue;
                Node neighbor = nodes.get(neighborId);
                if (neighbor == null) continue;
                double score = dot(query, neighbor.vector);
                boolean promising = results.size() < ef || score > results.peek().score();
                if (!promising && filter == null) continue;
                frontier.add(new Hit(neighborId, score));
                if (eligible(neighborId, neighbor, filter)) {
                    results.add(new Hit(neighborId, score));
                    if (results.size() > ef) results.poll();
                }
            }
        }
        List<Hit> out = new ArrayList<>(results);
        out.sort(Comparator.comparingDouble(Hit::score).reversed());
        return out;
    }

    private boolean eligible(long id, Node node, LongPredicate filter) {
        if (filter == null) return true;
        return !node.deleted && filter.test(id);
    }

    private void prune(Node node, int layer, int limit) {
        List<Long> links = node.neighbors.get(layer);
        if (links.size() <= limit) return;
        links.sort(
                Comparator.comparingDouble(
                        id -> {
                            Node other = nodes.get(id);
                            return other == null
                                    ? Double.MAX_VALUE
                                    : distance(node.vector, other.vector);
                        }));
        links.subList(limit, links.size()).clear();
    }

    private int levelFor(long id) {
        long h = id + 0x9E3779B97F4A7C15L;
        h = (h ^ (h >>> 30)) * 0xBF58476D1CE4E5B9L;
        h = (h ^ (h >>> 27)) * 0x94D049BB133111EBL;
        h ^= h >>> 31;
        double uniform = ((h >>> 11) + 1.0) / (1L << 53);
        return Math.min(16, (int) (-Math.log(uniform) * LEVEL_MULTIPLIER));
    }

    private static float[] normalize(float[] raw) {
        double norm = 0;
        for (float v : raw) norm += (double) v * v;
        norm = Math.sqrt(norm);
        float[] out = new float[raw.length];
        if (norm == 0) return out;
        for (int i = 0; i < raw.length; i++) out[i] = (float) (raw[i] / norm);
        return out;
    }

    private static double dot(float[] a, float[] b) {
        double sum = 0;
        int n = Math.min(a.length, b.length);
        for (int i = 0; i < n; i++) sum += (double) a[i] * b[i];
        return sum;
    }

    private static double distance(float[] a, float[] b) {
        return 1.0 - dot(a, b);
    }
}
