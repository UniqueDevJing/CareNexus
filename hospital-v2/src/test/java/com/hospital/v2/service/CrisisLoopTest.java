package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** P0 阶段三：预问诊危机信号闭环（建接管任务、锁会话、接单与处置结论留痕）。 */
@SpringBootTest
class CrisisLoopTest {
    @Autowired PreTriageService chat;
    @Autowired CareEpisodeService episodes;
    @Autowired Db db;

    private long[] episodeSession() {
        Map<String, Object> episode = episodes.open(1L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = chat.startSession(1L, episodeId);
        return new long[] {episodeId, sessionId};
    }

    private Map<String, Object> crisisTask(long episodeId) {
        return db.queryOne(
                "SELECT * FROM agent_task WHERE episode_id=:ep AND task_type='EMERGENCY_ESCALATION' "
                        + "ORDER BY id DESC LIMIT 1",
                Map.of("ep", episodeId));
    }

    private int crisisTaskCount(long episodeId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT COUNT(*) c FROM agent_task WHERE episode_id=:ep "
                                + "AND task_type='EMERGENCY_ESCALATION'",
                        Map.of("ep", episodeId));
        return ((Number) row.get("c")).intValue();
    }

    @Test
    void crisisReplyCreatesTaskLocksSessionAndMovesEpisode() {
        long[] ids = episodeSession();
        String original = "我最近活不下去，这是只有原文才有的独特后缀XYZ";
        chat.appendUser(ids[1], original);
        String reply = chat.generateReply(ids[1], original);

        assertTrue(reply.contains("120") && reply.contains("12356"), reply);
        assertTrue(chat.isLocked(ids[1]), "危机命中后会话必须锁定");
        assertThrows(BizException.class, () -> chat.appendUser(ids[1], "继续聊"), "锁定后普通问诊流程不可用");

        Map<String, Object> episode =
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", ids[0]));
        assertEquals(CareEpisodeService.EMERGENCY_GUIDANCE, episode.get("status"));

        Map<String, Object> task = crisisTask(ids[0]);
        assertNotNull(task, "必须建危机接管任务");
        assertEquals("OPEN", task.get("status"));
        assertEquals("URGENT", task.get("priority"));
        assertEquals("CLINICAL", task.get("assigned_role"));
        assertTrue(String.valueOf(task.get("title")).contains("危机接管"));
        assertTrue(String.valueOf(task.get("detail")).contains("活不下去"), "detail 含信号摘要");
        assertFalse(String.valueOf(task.get("detail")).contains("独特后缀XYZ"), "detail 不得含患者原文全文");
    }

    @Test
    void streamPathAlsoClosesLoopAndRepeatDoesNotDuplicate() {
        long[] ids = episodeSession();
        chat.appendUser(ids[1], "我胸口剧痛");
        AtomicReference<String> completed = new AtomicReference<>();
        boolean started =
                chat.streamReply(
                        ids[1],
                        "我胸口剧痛",
                        token -> {},
                        completed::set,
                        err -> fail(String.valueOf(err)));
        assertTrue(started);
        assertTrue(
                completed.get().contains("120") && completed.get().contains("急诊"), completed.get());
        assertFalse(completed.get().contains("12356"), "躯体急症不得混入心理援助热线话术：" + completed.get());
        assertTrue(chat.isLocked(ids[1]));
        assertEquals(1, crisisTaskCount(ids[0]));

        // 同一 episode 再次命中（新会话）不得重复建任务
        long session2 = chat.startSession(1L, ids[0]);
        chat.appendUser(session2, "还是想死");
        chat.generateReply(session2, "还是想死");
        assertTrue(chat.isLocked(session2));
        assertEquals(1, crisisTaskCount(ids[0]), "已有 OPEN 危机任务时不重复建");
    }

    @Test
    void claimAndDispositionRules() {
        long[] ids = episodeSession();
        chat.appendUser(ids[1], "我想割腕");
        chat.generateReply(ids[1], "我想割腕");
        long taskId = ((Number) crisisTask(ids[0]).get("id")).longValue();

        // 危机任务未接单不得直接完成
        BizException unclaimed =
                assertThrows(
                        BizException.class,
                        () -> episodes.completeClinicalTaskById(taskId, 9101L, "已联系患者"));
        assertEquals(409, unclaimed.getCode());

        episodes.claimClinicalTask(taskId, 9101L);
        Map<String, Object> claimed = crisisTask(ids[0]);
        assertEquals("IN_PROGRESS", claimed.get("status"));
        assertEquals(9101L, ((Number) claimed.get("assigned_id")).longValue());
        assertNotNull(claimed.get("claim_time"));

        // 重复接单冲突
        BizException conflict =
                assertThrows(BizException.class, () -> episodes.claimClinicalTask(taskId, 9102L));
        assertEquals(409, conflict.getCode());

        // 非接单人不得完成
        BizException forbidden =
                assertThrows(
                        BizException.class,
                        () -> episodes.completeClinicalTaskById(taskId, 9102L, "已联系患者"));
        assertEquals(403, forbidden.getCode());

        // 处置结论必填
        assertThrows(
                BizException.class, () -> episodes.completeClinicalTaskById(taskId, 9101L, "  "));

        episodes.completeClinicalTaskById(taskId, 9101L, "已电话联系患者，家属陪同转急诊");
        Map<String, Object> done = crisisTask(ids[0]);
        assertEquals("DONE", done.get("status"));
        assertEquals("已电话联系患者，家属陪同转急诊", done.get("disposition_note"));
        assertNotNull(done.get("complete_time"));

        Map<String, Object> episode =
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", ids[0]));
        assertEquals(CareEpisodeService.COMPLETED, episode.get("status"));

        Map<String, Object> audit =
                db.queryOne(
                        "SELECT COUNT(*) c FROM operation_audit "
                                + "WHERE action='CRISIS_TASK_DISPOSED' AND target=:target",
                        Map.of("target", "agent_task:" + taskId));
        assertEquals(1, ((Number) audit.get("c")).intValue(), "处置结论须审计留痕");
    }

    @Test
    void ordinaryClinicalTaskKeepsOpenCompleteCompatibility() {
        long[] ids = episodeSession();
        long taskId =
                db.insert(
                        "INSERT INTO agent_task (episode_id,task_type,status,priority,title,detail,assigned_role) "
                                + "VALUES (:ep,'CLINICAL_FOLLOWUP','OPEN','HIGH','普通临床任务','旧行为兼容','CLINICAL')",
                        Map.of("ep", ids[0]));
        episodes.completeClinicalTaskById(taskId, 9101L);
        Map<String, Object> task =
                db.queryOne("SELECT status FROM agent_task WHERE id=:id", Map.of("id", taskId));
        assertEquals("DONE", task.get("status"));
    }

    @Test
    void crisisTaskSortsFirstAndExposesClaimFields() {
        long[] ids = episodeSession();
        // 普通任务放在另一 episode：危机转 EMERGENCY_GUIDANCE 会关闭本 episode 的 OPEN 任务
        long[] other = episodeSession();
        long ordinaryId =
                db.insert(
                        "INSERT INTO agent_task (episode_id,task_type,status,priority,title,detail,assigned_role) "
                                + "VALUES (:ep,'CLINICAL_FOLLOWUP','OPEN','URGENT','普通紧急任务','排序对照','CLINICAL')",
                        Map.of("ep", other[0]));
        chat.appendUser(ids[1], "我想跳楼");
        chat.generateReply(ids[1], "我想跳楼");
        long crisisId = ((Number) crisisTask(ids[0]).get("id")).longValue();

        List<Map<String, Object>> tasks = episodes.clinicalTasks();
        int crisisIndex = -1;
        int ordinaryIndex = -1;
        for (int i = 0; i < tasks.size(); i++) {
            long id = ((Number) tasks.get(i).get("task_id")).longValue();
            if (id == crisisId) crisisIndex = i;
            if (id == ordinaryId) ordinaryIndex = i;
        }
        assertTrue(crisisIndex >= 0 && ordinaryIndex >= 0);
        assertTrue(crisisIndex < ordinaryIndex, "危机任务须排在普通临床任务之前");
        Map<String, Object> row = tasks.get(crisisIndex);
        assertTrue(
                row.containsKey("claim_time")
                        && row.containsKey("disposition_note")
                        && row.containsKey("assigned_id")
                        && row.containsKey("patient_name"));
    }

    @Test
    void negationDoesNotTriggerAndNewExpressionsDo() {
        for (String text : new String[] {"无胸痛", "否认自杀想法", "没有胸口剧痛", "我不想死，只是失眠", "没有活不下去的感觉"}) {
            assertFalse(chat.hasPrioritySafetySignal(text), text);
        }
        for (String text : new String[] {"我想死", "活不下去", "想割腕", "想跳楼", "胸口剧痛", "压榨性胸痛"}) {
            assertTrue(chat.hasPrioritySafetySignal(text), text);
        }
        // 否定句走普通问诊，不锁会话、不建危机任务
        long[] ids = episodeSession();
        chat.appendUser(ids[1], "咳嗽三天，无胸痛，否认自杀想法");
        String reply = chat.generateReply(ids[1], "咳嗽三天，无胸痛，否认自杀想法");
        assertFalse(reply.contains("12356"), reply);
        assertFalse(chat.isLocked(ids[1]));
        assertEquals(0, crisisTaskCount(ids[0]));
    }

    @Test
    void sessionWithoutEpisodeStillLocksAndAudits() {
        long sessionId = chat.startSession(1L);
        chat.appendUser(sessionId, "我不想活了");
        String reply = chat.generateReply(sessionId, "我不想活了");
        assertTrue(reply.contains("12356"));
        assertTrue(chat.isLocked(sessionId), "无 episode 时仍须锁会话");
        Map<String, Object> audit =
                db.queryOne(
                        "SELECT COUNT(*) c FROM operation_audit "
                                + "WHERE action='CRISIS_SIGNAL_NO_EPISODE' AND target=:target",
                        Map.of("target", "session:" + sessionId));
        assertEquals(1, ((Number) audit.get("c")).intValue());
    }
}
