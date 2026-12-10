# CI v3 门禁补丁

工作区是稀疏 clone，不含 `.github/workflows/ci.yml`。将下面 `frontend` job 的 steps 合并到远端仓库的 `.github/workflows/ci.yml` 后提交，即可让本次重制的门禁生效。

```yaml
  frontend:
    name: React frontend build
    runs-on: ubuntu-24.04
    defaults:
      run:
        working-directory: hospital-web-v3
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: maven
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
          cache-dependency-path: hospital-web-v3/package-lock.json
      - run: npm ci
      - run: npm run guard        # token guard：新架构零硬编码色
      - run: npm run test:domain  # 13 条领域自检 + 7 条数据契约
      - run: npm run build        # tsc -b && vite build
      - run: npx playwright install --with-deps chromium
      - run: npm run test:e2e
      - run: |
          test -s dist/index.html
          grep -q 'src="/CareNexus/assets/' dist/index.html
```

## 门禁说明

- `npm run guard` — 扫描 `src/ui`、`src/domain`、`src/features`、`src/tokens`，禁止 `bg-[#xxx]` 与 `#RRGGBB`；旧 `pages/`、`components/` 属于迁移区，只统计不失败。
- `npm run test:domain` — 领域自检 13 条 + 数据契约 7 条（缺失值不伪装、`createTime` 不冒充 `updatedAt`、四维缺一即整体为空等）。
- 旧的 `evidence-accessibility.spec.ts` 里 `expect(typeof html).toBe('string')` 是恒真断言，已被 `evidence-accessibility-v3.spec.ts` 替换；可在 CI 中只跑 v3 版本，或同时保留但删除旧文件里的恒真断言。
