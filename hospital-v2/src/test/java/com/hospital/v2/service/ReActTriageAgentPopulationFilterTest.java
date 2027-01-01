package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ReActTriageAgentPopulationFilterTest {

    @Test
    void adultComplaintFiltersOutPediatricGuidelines() {
        List<Map<String, Object>> candidates =
                List.of(
                        Map.of("title", "中国儿童社区获得性肺炎诊疗规范", "score", 0.641),
                        Map.of("title", "中国成人社区获得性肺炎诊断和治疗指南", "score", 0.636),
                        Map.of("title", "儿童发热与呼吸道感染", "score", 0.604),
                        Map.of("title", "急性上呼吸道感染基层诊疗指南", "score", 0.58));

        List<Map<String, Object>> filtered =
                ReActTriageAgent.filterCitationsByPopulation(
                        candidates, Map.of("age", 30, "gender", "男"), "咳嗽咳痰三天", 3);

        assertEquals(2, filtered.size());
        assertTrue(filtered.stream().noneMatch(m -> String.valueOf(m.get("title")).contains("儿童")));
        assertEquals("中国成人社区获得性肺炎诊断和治疗指南", filtered.get(0).get("title"));
    }

    @Test
    void pediatricPatientKeepsPediatricGuidelines() {
        List<Map<String, Object>> candidates =
                List.of(
                        Map.of("title", "中国儿童社区获得性肺炎诊疗规范", "score", 0.641),
                        Map.of("title", "中国成人社区获得性肺炎诊断和治疗指南", "score", 0.636));

        List<Map<String, Object>> filtered =
                ReActTriageAgent.filterCitationsByPopulation(
                        candidates, Map.of("age", 6, "gender", "女"), "发热咳嗽两天", 3);

        assertEquals(2, filtered.size());
        assertEquals("中国儿童社区获得性肺炎诊疗规范", filtered.get(0).get("title"));
    }

    @Test
    void malePatientFiltersOutObgynGuidelines() {
        List<Map<String, Object>> candidates =
                List.of(
                        Map.of("title", "妊娠期高血压疾病诊治指南", "score", 0.72),
                        Map.of("title", "中国高血压防治指南", "score", 0.68));

        List<Map<String, Object>> filtered =
                ReActTriageAgent.filterCitationsByPopulation(
                        candidates, Map.of("age", 42, "gender", "男"), "头晕血压高", 3);

        assertEquals(1, filtered.size());
        assertEquals("中国高血压防治指南", filtered.get(0).get("title"));
    }

    @Test
    void structuredPopulationFieldFiltersWhenTitleIsNeutral() {
        List<Map<String, Object>> candidates =
                List.of(
                        Map.of(
                                "title", "社区获得性肺炎基层诊疗规范",
                                "population", "0-14 岁发热咳嗽伴肺部感染证据的患儿",
                                "score", 0.66),
                        Map.of(
                                "title", "成人社区获得性肺炎诊疗指南",
                                "population", "成人发热咳嗽伴肺部浸润影患者",
                                "score", 0.63),
                        Map.of(
                                "title", "高血压合并妊娠管理专家共识",
                                "population", "育龄期妊娠女性",
                                "score", 0.61),
                        Map.of(
                                "title", "成人高血压防治指南",
                                "population", "成人高血压患者",
                                "score", 0.60));

        List<Map<String, Object>> filtered =
                ReActTriageAgent.filterCitationsByPopulation(
                        candidates, Map.of("age", 40, "gender", "男"), "咳嗽三天", 3);

        assertEquals(2, filtered.size());
        assertEquals("成人社区获得性肺炎诊疗指南", filtered.get(0).get("title"));
        assertEquals("成人高血压防治指南", filtered.get(1).get("title"));
    }

    @Test
    void mixedAdultAndPediatricPopulationIsNotTreatedAsPediatricOnly() {
        List<Map<String, Object>> candidates =
                List.of(
                        Map.of(
                                "title", "脓毒症与脓毒性休克救治指南",
                                "population", "疑似感染伴器官功能障碍的成人与儿童患者",
                                "score", 0.7));

        List<Map<String, Object>> filtered =
                ReActTriageAgent.filterCitationsByPopulation(
                        candidates, Map.of("age", 52, "gender", "女"), "发热伴意识模糊", 3);

        assertEquals(1, filtered.size(), "同时覆盖成人与儿童的指南不得被成人患者剔除");
    }
}
