package com.hospital.v2.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 列表分页统一口径：page 从 1 起，size 默认 50、上限 100；响应 {rows,total,page,size} 与既有 /admin/patients 一致。 */
public final class Pagination {
    public static final int DEFAULT_SIZE = 50;
    public static final int MAX_SIZE = 100;

    private Pagination() {}

    public record Page(int page, int size) {
        public int limit() { return size; }
        public int offset() { return (page - 1) * size; }
        public Map<String, Object> params() {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("limit", size);
            p.put("offset", offset());
            return p;
        }
    }

    /** 任一参数缺省时按默认分页；调用方用 requested() 判断是否返回分页信封以兼容旧数组调用。 */
    public static Page of(Integer page, Integer size) {
        int safePage = page == null ? 1 : Math.max(1, page);
        int safeSize = size == null ? DEFAULT_SIZE : Math.min(MAX_SIZE, Math.max(1, size));
        return new Page(safePage, safeSize);
    }

    public static boolean requested(Integer page, Integer size) {
        return page != null || size != null;
    }

    public static Map<String, Object> envelope(List<Map<String, Object>> rows, long total, Page page) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rows", rows);
        out.put("total", total);
        out.put("page", page.page());
        out.put("size", page.size());
        return out;
    }

    public static long total(Map<String, Object> countRow) {
        if (countRow == null) return 0;
        Object value = countRow.values().stream().findFirst().orElse(0);
        return value instanceof Number n ? n.longValue() : 0;
    }
}
