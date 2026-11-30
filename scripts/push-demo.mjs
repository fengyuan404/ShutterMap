#!/usr/bin/env node
/**
 * 把本地机位推送到演示实例（DEVELOPMENT.md §7.18 种子策展流程）。
 *
 * 用法（在项目根目录）：
 *   node scripts/push-demo.mjs --target https://shuttermap.formyshot.icu --tag demo --dry-run
 *   node scripts/push-demo.mjs --target https://shuttermap.formyshot.icu --tag demo
 *
 * 行为：
 * - 从本地 data/shuttermap.db 选出未删除且带指定标签的机位/区域（含探索机位）；
 * - 通过公开 API 逐个创建，并上传该机位的全部样张（优先原图，服务端重新压缩），恢复封面与说明；
 * - 导入时去掉筛选标签本身（demo），避免演示站卡片上出现“demo”标签；
 * - 目标实例 /api/config 必须 demoMode=true，否则拒绝写入（防止误推真实实例；--force 可覆盖）。
 *
 * 说明：时间戳由服务端生成（导入时刻）；重复运行会产生重复机位（一次性导入，快照前执行）。
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const argv = process.argv.slice(2);
function flag(name) {
  return argv.includes(`--${name}`);
}
function opt(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

const target = (opt('target', '') || '').replace(/\/+$/, '');
const tag = opt('tag', 'demo');
const dbPath = path.resolve(opt('db', 'data/shuttermap.db'));
const mediaDir = path.resolve(opt('media', 'data/media'));
const dryRun = flag('dry-run');
const skipPhotos = flag('skip-photos');
const force = flag('force');
const limit = Number(opt('limit', '0')) || 0;

if (!target) {
  console.error('缺少 --target，例如 --target https://shuttermap.formyshot.icu');
  process.exit(2);
}
if (!fs.existsSync(dbPath)) {
  console.error(`找不到本地数据库：${dbPath}`);
  process.exit(2);
}

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

async function request(pathname, init = {}) {
  const res = await fetch(target + pathname, { ...init, signal: AbortSignal.timeout(180000) });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${pathname}：${JSON.stringify(body).slice(0, 300)}`);
  }
  return body;
}

function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function pickPhotoFile(row) {
  const candidates = [];
  if (row.file_original) candidates.push(path.join(mediaDir, 'originals', row.file_original));
  if (row.file_web) candidates.push(path.join(mediaDir, 'web', row.file_web));
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function main() {
  console.log(`目标：${target}`);
  console.log(`筛选标签：${tag}${dryRun ? '（dry-run，不写入）' : ''}`);

  // 安全闸：只在演示实例上写入
  const cfg = await request('/api/config');
  console.log(`目标 demoMode = ${cfg.demoMode}`);
  if (!cfg.demoMode && !force) {
    console.error('目标不是演示实例（demoMode=false），已拒绝。确需写入请加 --force。');
    process.exit(2);
  }

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  const rows = db
    .prepare('SELECT * FROM spots WHERE deleted_at IS NULL ORDER BY created_at ASC')
    .all()
    .filter((row) => parseJson(row.tags, []).includes(tag));
  const selected = limit > 0 ? rows.slice(0, limit) : rows;

  if (selected.length === 0) {
    console.log(`本地没有带「${tag}」标签的机位。请先在表单标签里加上它。`);
    db.close();
    return;
  }
  console.log(`选中 ${selected.length} 个机位/区域\n`);

  const photoStmt = db.prepare(
    'SELECT * FROM photos WHERE spot_id = ? ORDER BY created_at ASC, id ASC',
  );
  const failures = [];
  let spotOk = 0;
  let photoOk = 0;

  for (const row of selected) {
    const tags = parseJson(row.tags, []).filter((t) => t !== tag).slice(0, 20);
    const directions = parseJson(row.directions_deg, []).filter((d) => Number.isInteger(d));
    const payload = {
      name: row.name,
      lat: row.lat,
      lng: row.lng,
      directionsDeg: directions,
      fovLengthM: row.fov_length_m ?? null,
      visitStatus: row.visit_status || 'unvisited',
      kind: row.kind || 'spot',
      isExplore: row.is_explore === 1,
      focalMin: row.focal_min,
      focalMax: row.focal_max,
      tags,
      notes: row.notes || '',
    };
    const photos = photoStmt.all(row.id);
    const label = `${row.name || '（未命名）'} [${row.kind || 'spot'}]`;

    if (dryRun) {
      console.log(`· ${label}：朝向 ${directions.join('/') || '无'}，${photos.length} 张样张`);
      continue;
    }

    try {
      const created = await request('/api/spots', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      photoOk += 0;
      const photoMap = new Map();

      if (!skipPhotos) {
        for (const photo of photos) {
          const file = pickPhotoFile(photo);
          if (!file) {
            console.warn(`  ! 跳过缺失文件：${photo.file_web}`);
            continue;
          }
          const buf = await fs.promises.readFile(file);
          const form = new FormData();
          form.append(
            'files[]',
            new Blob([buf], { type: MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' }),
            path.basename(file),
          );
          const uploaded = await request(`/api/spots/${created.id}/photos`, {
            method: 'POST',
            body: form,
          });
          const newPhoto = uploaded[0];
          if (!newPhoto) continue;
          photoMap.set(photo.id, newPhoto.id);
          photoOk++;
          if (photo.caption) {
            await request(`/api/photos/${newPhoto.id}`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ caption: photo.caption }),
            });
          }
        }
      }

      const coverId = row.cover_photo_id ? photoMap.get(row.cover_photo_id) : null;
      if (coverId) {
        await request(`/api/photos/${coverId}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ isCover: true }),
        });
      }

      spotOk++;
      console.log(`✓ ${label}：创建成功，${photoMap.size} 张样张`);
    } catch (err) {
      failures.push({ spot: label, error: String(err.message || err) });
      console.error(`✗ ${label}：${err.message || err}`);
    }
  }

  db.close();
  console.log(`\n完成：机位 ${spotOk}/${selected.length}，样张 ${photoOk} 张`);
  if (failures.length) {
    console.error(`失败 ${failures.length} 个：`);
    for (const f of failures) console.error(`- ${f.spot}：${f.error}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});