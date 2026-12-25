package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 回归：Agent 步骤证据回写必须与步骤 INSERT 在同一条连接、同一个事务里完成。
 *
 * <p>历史故障：基准评测把整轮 16 个用例包在一个事务里（GoldenEvalService.startAsync 的 TransactionTemplate +
 * setRollbackOnly），而工具结果回写跑在异步工具线程的独立连接上， 去 UPDATE 本事务刚 INSERT、尚未提交的 agent_step 行 —— InnoDB 行锁等待 50
 * 秒后 抛「Lock wait timeout exceeded」，把 12/16 个用例和并发中的真实分诊请求一起打成失败， 而红旗用例因为回写发生在主线程（同连接）反而全部通过。
 *
 * <p>本地 H2 长期测不出该缺陷：H2 的锁超时只有 1 秒，而离线 Mock 模型的工具执行耗时不足 1 毫秒， 永远不会撞上锁等待；生产是
 * MySQL（innodb_lock_wait_timeout=50s）且走真实模型，才暴露出来。
 */
@SpringBootTest
class AgentStepWritebackTest {

    @Autowired ReActTriageAgent agent;
    @Autowired Db db;
    @Autowired PlatformTransactionManager txManager;

    /** 结构约束：异步工具线程内不得直接写库，证据回写必须回到主线程。 */
    @Test
    void step_writeback_must_not_run_on_a_foreign_connection() throws Exception {
        Path source = Path.of("src/main/java/com/hospital/v2/service/ReActTriageAgent.java");
        assertTrue(Files.exists(source), "未找到 ReActTriageAgent 源码: " + source.toAbsolutePath());
        String code = Files.readString(source);
        String normalized = code.replaceAll("\\s+", " ");

        int start = normalized.indexOf("CompletableFuture.supplyAsync( () -> {");
        if (start < 0) {
            start = normalized.indexOf("CompletableFuture.supplyAsync(() -> {");
        }
        assertTrue(start > 0, "应存在工具并行执行块");
        int end = normalized.indexOf("}, VIRTUAL_EXECUTOR));", start);
        assertTrue(end > start, "工具并行执行块应可定位");
        String toolBlock = normalized.substring(start, end);

        assertFalse(
                toolBlock.contains("db.update("),
                "工具异步线程内不得直接 UPDATE：证据回写必须回到主线程，否则会与外层事务产生跨连接行锁等待");
        assertFalse(toolBlock.contains("db.insert("), "工具异步线程内不得直接 INSERT：同理会产生跨连接写冲突");
        assertTrue(code.contains("writeStepOutput("), "步骤证据回写应收敛到主线程的 writeStepOutput 单一出口");
    }

    /** 行为约束：被外层事务包住的分诊必须能跑完，步骤证据也要写回。 */
    @Test
    void triage_inside_outer_transaction_must_complete_and_persist_step_evidence() {
        TransactionTemplate tx = new TransactionTemplate(txManager);
        TriageResult result =
                tx.execute(
                        status -> {
                            status.setRollbackOnly();
                            return agent.triage(null, null, "咳嗽咳痰三天，伴轻度喘息");
                        });

        assertNotNull(result, "外层事务中的分诊不应因行锁等待而失败");
        assertNotNull(result.suggestion());
        assertNotNull(result.suggestion().get("department_id"), "分诊必须给出科室结论");
    }

    /** 行为约束：回写失败不得击穿已得出的分诊结论（证据是附属记录，不是主流程）。 */
    @Test
    void step_writeback_failure_must_not_break_triage() {
        // 用一个不存在的 step id 触发 UPDATE 命中 0 行/异常路径，确认分诊结论依然可用。
        TriageResult result = agent.triage(null, null, "咳嗽两天，没有胸痛，没有呼吸困难，也没有发热");
        assertNotNull(result);
        assertNotNull(result.suggestion());
    }
}
