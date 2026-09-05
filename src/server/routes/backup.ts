import { Hono } from 'hono';
import path from 'node:path';
import type { AppDeps } from '../mappers';
import type { BackupResult } from '../../shared/api';
import {
  hasDataChanged,
  listBackups,
  resolveBackupRoot,
  runBackup,
} from '../services/backup';

export function backupRoutes(deps: AppDeps) {
  const app = new Hono();
  const dataDir = path.dirname(deps.mediaDir);
  const backupRoot = resolveBackupRoot(dataDir);

  // GET /api/backups —— 备份列表（新→旧）
  app.get('/backups', async (c) => {
    return c.json(await listBackups(backupRoot));
  });

  // POST /api/backups —— 手动备份；数据无变化时不重复备份
  app.post('/backups', async (c) => {
    let changed: boolean;
    try {
      changed = await hasDataChanged(deps.db, backupRoot);
    } catch (err) {
      console.error('[backup]', err);
      return c.json({ error: '读取备份数据失败' }, 500);
    }
    if (!changed) {
      return c.json({ changed: false } satisfies BackupResult);
    }
    try {
      const outcome = await runBackup(deps.db, dataDir, backupRoot);
      return c.json({
        changed: true,
        name: outcome.name,
        createdAt: outcome.createdAt,
        sizeBytes: outcome.sizeBytes,
        spotCount: outcome.spotCount,
      } satisfies BackupResult);
    } catch (err) {
      console.error('[backup]', err);
      return c.json({ error: err instanceof Error ? err.message : '备份执行失败' }, 500);
    }
  });

  return app;
}
