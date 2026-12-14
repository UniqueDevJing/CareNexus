package com.hospital.v2.common;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaginationTest {

    @Test
    void defaultsAndCaps() {
        assertEquals(1, Pagination.of(null, null).page());
        assertEquals(50, Pagination.of(null, null).size());
        assertEquals(100, Pagination.of(0, 10000).size());
        assertEquals(1, Pagination.of(-3, 0).page());
        assertEquals(1, Pagination.of(1, 0).size());
        assertEquals(100, Pagination.of(3, 50).offset());
    }

    @Test
    void requestedDetectsLegacyCalls() {
        assertFalse(Pagination.requested(null, null));
        assertTrue(Pagination.requested(1, null));
        assertTrue(Pagination.requested(null, 20));
    }

    @Test
    void envelopeShapeMatchesExistingPatientsEndpoint() {
        Map<String, Object> out = Pagination.envelope(List.of(Map.of("id", 1)), 51, Pagination.of(2, 50));
        assertEquals(51L, out.get("total"));
        assertEquals(2, out.get("page"));
        assertEquals(50, out.get("size"));
        assertEquals(1, ((List<?>) out.get("rows")).size());
        assertEquals(7L, Pagination.total(Map.of("c", 7)));
        assertEquals(0L, Pagination.total(null));
    }
}
