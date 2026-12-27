# Changelog

本项目的显著变更都记录在此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)（**只在发布节点升级**，不是每次 git 提交都升版本；规则见 `docs/adr/0003-development-workflow-and-versioning.md`）。

## [Unreleased]

### Added

- 多用户改造 Phase 0 地基：新增 ADR 文档（账号与隔离、本地备份/回收站/图片、开发工作流与版本、Phase 1 契约与迁移）
- 版本化数据库迁移框架：`schema_migrations` 表 + 基线迁移 version 1 + `runMigrations`（事务、幂等、失败回滚、防降级）+ 迁移测试
- 初始 `CHANGELOG.md` 与发布/版本规范

### Changed

- `src/server/db.ts` 的增量 ALTER 升级收编为版本化迁移基线，行为与既有 schema 保持一致
- `docs/DEVELOPMENT.md` / `docs/DEPLOYMENT.md` 标注 Phase 1 多用户改造目标与替代关系（演示模式下线、本地备份、服务端不存备份）
- 补充 Phase 3（账号与安全运营完善）与 Phase 4（公开上线与规模化准备）的后续阶段规划（`AGENTS.md` §4、`docs/DEVELOPMENT.md` §11.13）

## [0.1.0] - 2026-12-21

### Added

- 摄影机位管理 MVP（M0–M4）：地图、机位 CRUD、样张/EXIF、筛选、移动端与 PWA
- V2 迭代：网页备份、回收站、天地图底图/搜索、缩放聚合、太阳方位/黄金时刻、FOV 锥、区域标记、探索机位、高德导出、卫星影像源、可观测性（Prometheus + Grafana）
- 公开演示实例（`SHUTTERMAP_DEMO`）与香港 VPS 公网部署（Docker Compose + Caddy 自动 HTTPS）
- GitHub Actions CI（typecheck + test + build）

> 更早的历史明细见 `docs/DEVELOPMENT.md` 与本地维护的 `AGENTS.md`。
