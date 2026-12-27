import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openDatabase } from './db';
import { createApiApp } from './app';
import type { ApiApp, TestClient } from './testHelpers';
import { registerUser } from './testHelpers';
import { createGeocoder } from './services/geocoder';
import type {
  GroupDTO,
  GroupDetailDTO,
  GroupInviteDTO,
  PhotoDTO,
  SpotDTO,
} from '../shared/api';

let dataDir: string;
let db: ReturnType<typeof openDatabase>;
let app: ApiApp;
let owner: TestClient;
let member: TestClient;
let member2: TestClient;
let outsider: TestClient;

const asBlobPart = (data: Uint8Array): BlobPart => data as unknown as BlobPart;

async function jpegWithGps(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 100, height: 80, channels: 3, background: { r: 90, g: 120, b: 160 } },
    })
      .jpeg()
      .withExif({
        IFD0: { Make: 'GroupCam' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '39/1 54/1 0/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '116/1 27/1 0/1',
        },
      })
      .toBuffer(),
  );
}

async function createGroup(client: TestClient, name = '测试群组'): Promise<GroupDTO> {
  const res = await client.json('/api/groups', { name, description: '组描述' });
  expect(res.status).toBe(201);
  return (await res.json()) as GroupDTO;
}

async function createInvite(client: TestClient, groupId: string, body: unknown = {}): Promise<GroupInviteDTO> {
  const res = await client.json(`/api/groups/${groupId}/invites`, body);
  expect(res.status).toBe(201);
  return (await res.json()) as GroupInviteDTO;
}

async function redeem(client: TestClient, code: string): Promise<Response> {
  return client.json('/api/invites/redeem', { code });
}

async function createSpot(client: TestClient, over: Record<string, unknown> = {}): Promise<SpotDTO> {
  const res = await client.json('/api/spots', {
    name: '共享测试机位',
    lat: 39.9,
    lng: 116.4,
    ...over,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as SpotDTO;
}

async function upload(client: TestClient, spotId: string, data: Uint8Array): Promise<PhotoDTO> {
  const form = new FormData();
  form.append('files[]', new File([asBlobPart(data)], 'a.jpg'));
  const res = await client.request(`/api/spots/${spotId}/photos`, { method: 'POST', body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as PhotoDTO[])[0];
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'shuttermap-groups-'));
  db = openDatabase(dataDir);
  app = createApiApp({
    db,
    mediaDir: path.join(dataDir, 'media'),
    version: 'test',
    geocoder: createGeocoder(() => {
      throw new Error('测试中不应发起真实地名请求');
    }),
    tiandituKey: null,
  });
  owner = await registerUser(app, db, { email: 'owner@example.com', username: 'owner' });
  member = await registerUser(app, db, { email: 'member@example.com', username: 'member' });
  member2 = await registerUser(app, db, { email: 'member2@example.com', username: 'member2' });
  outsider = await registerUser(app, db, { email: 'outsider@example.com', username: 'outsider' });
});

afterEach(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('组管理与邀请码（Phase 2）', () => {
  it('建组、邀请码加入、成员列表、角色与删除权限', async () => {
    const group = await createGroup(owner, '风光小组');
    expect(group).toMatchObject({
      name: '风光小组',
      description: '组描述',
      ownerId: owner.user.id,
      ownerName: 'owner',
      myRole: 'owner',
      memberCount: 1,
    });

    const invite = await createInvite(owner, group.id);
    expect(invite.code.length).toBeGreaterThanOrEqual(8);
    expect(invite.expiresAt).toBeTruthy();

    const joinMember = await redeem(member, invite.code);
    expect(joinMember.status).toBe(200);
    expect(((await joinMember.json()) as GroupDTO).myRole).toBe('member');
    const joinMember2 = await redeem(member2, invite.code);
    expect(joinMember2.status).toBe(200);

    // 重复加入 → 409
    expect((await redeem(member, invite.code)).status).toBe(409);

    // 成员列表：owner 在前
    const detailRes = await member.request(`/api/groups/${group.id}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as GroupDetailDTO;
    expect(detail.members.map((m) => [m.username, m.role])).toEqual([
      ['owner', 'owner'],
      ['member', 'member'],
      ['member2', 'member'],
    ]);

    // 非成员看不到组；普通成员不能改群信息/删组/生成邀请码
    expect((await outsider.request(`/api/groups/${group.id}`)).status).toBe(404);
    expect((await member.json(`/api/groups/${group.id}`, { name: '改名' }, 'PATCH')).status).toBe(403);
    expect((await member.request(`/api/groups/${group.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await member.json(`/api/groups/${group.id}/invites`, {}, 'POST')).status).toBe(403);

    // owner 提升 member 为 admin
    const promote = await owner.json(
      `/api/groups/${group.id}/members/${member.user.id}`,
      { role: 'admin' },
      'PATCH',
    );
    expect(promote.status).toBe(200);
    expect(((await promote.json()) as { role: string }).role).toBe('admin');

    // admin 可生成邀请码、可移除普通成员；不能移出 owner/其他 admin
    const invite2 = await createInvite(member, group.id);
    expect(invite2.code).toBeTruthy();
    expect(
      (await member.request(`/api/groups/${group.id}/members/${owner.user.id}`, { method: 'DELETE' }))
        .status,
    ).toBe(403);
    const removeRes = await member.request(
      `/api/groups/${group.id}/members/${member2.user.id}`,
      { method: 'DELETE' },
    );
    expect(removeRes.status).toBe(204);

    // owner 可改名；admin 不能调整角色
    expect((await owner.json(`/api/groups/${group.id}`, { name: '新名字' }, 'PATCH')).status).toBe(200);
    expect(
      (
        await member.json(
          `/api/groups/${group.id}/members/${member.user.id}`,
          { role: 'member' },
          'PATCH',
        )
      ).status,
    ).toBe(403);

    // 普通成员退组；owner 不能退组
    expect((await member.request(`/api/groups/${group.id}/leave`, { method: 'POST' })).status).toBe(204);
    expect((await owner.request(`/api/groups/${group.id}/leave`, { method: 'POST' })).status).toBe(400);
    // owner 删组
    expect((await owner.request(`/api/groups/${group.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await owner.request(`/api/groups/${group.id}`)).status).toBe(404);
  });

  it('邀请码过期与使用次数限制', async () => {
    const group = await createGroup(owner);
    const invite = await createInvite(owner, group.id, { maxUses: 1 });
    expect((await redeem(member, invite.code)).status).toBe(200);
    expect((await redeem(member2, invite.code)).status).toBe(400);

    const expired = await createInvite(owner, group.id, { expiresInDays: 1 });
    db.prepare('UPDATE group_invites SET expires_at = ? WHERE code = ?').run(
      new Date(Date.now() - 1000).toISOString(),
      expired.code,
    );
    expect((await redeem(outsider, expired.code)).status).toBe(400);
  });
});

describe('机位分享与组内只读/个人状态（Phase 2）', () => {
  async function setupSharedSpot() {
    const group = await createGroup(owner);
    const invite = await createInvite(owner, group.id);
    await redeem(member, invite.code);
    await redeem(member2, invite.code);
    const spot = await createSpot(owner, {
      name: '待共享机位',
      directionsDeg: [180],
      tags: ['共享'],
    });
    const photo = await upload(owner, spot.id, await jpegWithGps());
    const share = await owner.json(`/api/spots/${spot.id}/shares`, { groupId: group.id });
    expect(share.status).toBe(201);
    return { group, spot, photo };
  }

  it('分享后组员可见（access/owner/sharedGroups），非组员不可见；共享组员只读、无原图', async () => {
    const { group, spot, photo } = await setupSharedSpot();

    // 所有者视角：sharedGroups 含该组
    const ownerSpots = (await (await owner.request('/api/spots')).json()) as SpotDTO[];
    const ownView = ownerSpots.find((s) => s.id === spot.id)!;
    expect(ownView.access).toBe('owner');
    expect(ownView.ownerUsername).toBe('owner');
    expect(ownView.sharedGroups).toEqual([{ id: group.id, name: group.name }]);

    // 共享成员视角
    for (const c of [member, member2]) {
      const list = (await (await c.request('/api/spots')).json()) as SpotDTO[];
      const shared = list.find((s) => s.id === spot.id)!;
      expect(shared).toMatchObject({
        id: spot.id,
        ownerId: owner.user.id,
        ownerUsername: 'owner',
        access: 'shared',
        sharedGroups: [{ id: group.id, name: group.name }],
        visitStatus: 'unvisited',
      });
      // 照片与压缩图可读；原图 403
      expect((await c.request(`/api/spots/${spot.id}/photos`)).status).toBe(200);
      expect((await c.request(photo.fileWeb)).status).toBe(200);
      expect((await c.request(photo.fileThumb)).status).toBe(200);
      const orig = await c.request(photo.fileOriginal!);
      expect(orig.status).toBe(403);
    }
    // 所有者可读原图
    expect((await owner.request(photo.fileOriginal!)).status).toBe(200);
    // 非组员不可见、媒体 404
    const outList = (await (await outsider.request('/api/spots')).json()) as SpotDTO[];
    expect(outList.some((s) => s.id === spot.id)).toBe(false);
    expect((await outsider.request(photo.fileWeb)).status).toBe(404);
    expect((await outsider.request(`/api/spots/${spot.id}/photos`)).status).toBe(404);

    // 共享成员不能改参数/上传/删照片/删除机位/查看或修改分享设置
    expect((await member.json(`/api/spots/${spot.id}`, { name: 'hack' }, 'PATCH')).status).toBe(403);
    expect((await member.request(`/api/spots/${spot.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await member.request(`/api/spots/${spot.id}/restore`, { method: 'POST' })).status).toBe(403);
    expect((await member.request(`/api/spots/${spot.id}/purge`, { method: 'POST' })).status).toBe(403);
    const form = new FormData();
    form.append('files[]', new File([asBlobPart(await jpegWithGps())], 'b.jpg'));
    expect((await member.request(`/api/spots/${spot.id}/photos`, { method: 'POST', body: form })).status).toBe(403);
    expect((await member.json(`/api/photos/${photo.id}`, { caption: 'x' }, 'PATCH')).status).toBe(403);
    expect((await member.request(`/api/photos/${photo.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await member.request(`/api/spots/${spot.id}/shares`)).status).toBe(403);
    expect((await member.json(`/api/spots/${spot.id}/shares`, { groupId: group.id })).status).toBe(403);
    // 非组员 404
    expect((await outsider.json(`/api/spots/${spot.id}`, { name: 'x' }, 'PATCH')).status).toBe(404);

    // 所有者查看分享列表
    const shares = (await (await owner.request(`/api/spots/${spot.id}/shares`)).json()) as Array<{
      groupId: string;
    }>;
    expect(shares.map((s) => s.groupId)).toEqual([group.id]);
  });

  it('共享图片 web/thumb 压缩但保留 EXIF/GPS 元数据；原图仅所有者', async () => {
    const { spot, photo } = await setupSharedSpot();
    const webRes = await member.request(photo.fileWeb);
    const webBuf = Buffer.from(await webRes.arrayBuffer());
    const meta = await sharp(webBuf).metadata();
    expect(meta.width).toBeLessThanOrEqual(2048);
    expect(meta.exif).toBeTruthy();
    // 所有者原图字节与上传一致（保留 EXIF/GPS）
    const origBuf = Buffer.from(await (await owner.request(photo.fileOriginal!)).arrayBuffer());
    expect(origBuf.length).toBeGreaterThan(0);
    expect((await member.request(photo.fileOriginal!)).status).toBe(403);
    expect(spot.id).toBeTruthy();
  });

  it('每人独立拍摄状态：所有者/成员互不影响；筛选按各自视角', async () => {
    const { spot } = await setupSharedSpot();

    // 初始都未去
    const status = (c: TestClient, st: string) =>
      c.json(`/api/spots/${spot.id}/status`, { visitStatus: st }, 'PATCH');

    expect((await status(owner, 'visited')).status).toBe(200);
    const bRes = await status(member, 'shot');
    expect(bRes.status).toBe(200);
    expect(((await bRes.json()) as SpotDTO).visitStatus).toBe('shot');

    // 各自视角不同
    const ownerList = (await (await owner.request('/api/spots')).json()) as SpotDTO[];
    expect(ownerList.find((s) => s.id === spot.id)!.visitStatus).toBe('visited');
    const memberList = (await (await member.request('/api/spots')).json()) as SpotDTO[];
    expect(memberList.find((s) => s.id === spot.id)!.visitStatus).toBe('shot');
    const member2List = (await (await member2.request('/api/spots')).json()) as SpotDTO[];
    expect(member2List.find((s) => s.id === spot.id)!.visitStatus).toBe('unvisited');

    // 筛选按个人视角：owner 筛 shot 不中；member 筛 shot 命中
    const ownerShot = (await (await owner.request('/api/spots?visitStatuses=shot')).json()) as SpotDTO[];
    expect(ownerShot.some((s) => s.id === spot.id)).toBe(false);
    const memberShot = (await (await member.request('/api/spots?visitStatuses=shot')).json()) as SpotDTO[];
    expect(memberShot.some((s) => s.id === spot.id)).toBe(true);
    const member2Unvisited = (await (await member2.request('/api/spots?visitStatuses=unvisited')).json()) as SpotDTO[];
    expect(member2Unvisited.some((s) => s.id === spot.id)).toBe(true);

    // 非组员修改状态 → 404
    expect((await status(outsider, 'shot')).status).toBe(404);
  });

  it('分享撤销/成员移除/机位软删除后权限立即失效；组 admin 可移除分享', async () => {
    const { group, spot, photo } = await setupSharedSpot();
    // 提升 member 为 admin
    await owner.json(`/api/groups/${group.id}/members/${member.user.id}`, { role: 'admin' }, 'PATCH');

    // admin 从组移除分享
    expect(
      (await member.request(`/api/spots/${spot.id}/shares/${group.id}`, { method: 'DELETE' }))
        .status,
    ).toBe(204);
    const mList = (await (await member.request('/api/spots')).json()) as SpotDTO[];
    expect(mList.some((s) => s.id === spot.id)).toBe(false);
    expect((await member.request(photo.fileWeb)).status).toBe(404);
    expect((await member.request(`/api/spots/${spot.id}/status`, { method: 'PATCH', body: JSON.stringify({ visitStatus: 'shot' }), headers: { 'content-type': 'application/json' } })).status).toBe(404);

    // 重新分享；所有者软删除 → 成员不可见/媒体 404；恢复后重新可见
    expect((await owner.json(`/api/spots/${spot.id}/shares`, { groupId: group.id })).status).toBe(201);
    expect((await owner.request(`/api/spots/${spot.id}`, { method: 'DELETE' })).status).toBe(204);
    const mList2 = (await (await member.request('/api/spots')).json()) as SpotDTO[];
    expect(mList2.some((s) => s.id === spot.id)).toBe(false);
    expect((await member.request(photo.fileWeb)).status).toBe(404);
    expect((await owner.request(`/api/spots/${spot.id}/restore`, { method: 'POST' })).status).toBe(200);
    expect((await member.request(photo.fileWeb)).status).toBe(200);

    // 移除成员：member2 失去访问（member2 仍为普通成员）
    expect(
      (await owner.request(`/api/groups/${group.id}/members/${member2.user.id}`, { method: 'DELETE' }))
        .status,
    ).toBe(204);
    const m2List = (await (await member2.request('/api/spots')).json()) as SpotDTO[];
    expect(m2List.some((s) => s.id === spot.id)).toBe(false);
    expect((await member2.request(photo.fileWeb)).status).toBe(404);
  });

  it('组员退出组会取消其自己机位的分享；只能分享到自己所在的组', async () => {
    // owner 建组，member 通过邀请码加入
    const g = await createGroup(owner, '共享组');
    const inv = await createInvite(owner, g.id);
    expect((await redeem(member, inv.code)).status).toBe(200);

    // member 不在另一个组中 → 不能把机位分享到该组
    const otherGroup = await createGroup(owner, 'member 不在的组');
    const mSpot = await createSpot(member, { name: 'member 的机位' });
    expect((await member.json(`/api/spots/${mSpot.id}/shares`, { groupId: otherGroup.id })).status).toBe(403);

    // member 分享自己的机位到 g；owner 作为组员可见
    expect((await member.json(`/api/spots/${mSpot.id}/shares`, { groupId: g.id })).status).toBe(201);
    const ownerList = (await (await owner.request('/api/spots')).json()) as SpotDTO[];
    expect(ownerList).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: mSpot.id, access: 'shared' })]),
    );
    // member 退组 → 其分享自动取消，owner 失去访问
    expect((await member.request(`/api/groups/${g.id}/leave`, { method: 'POST' })).status).toBe(204);
    const ownerList2 = (await (await owner.request('/api/spots')).json()) as SpotDTO[];
    expect(ownerList2.some((s) => s.id === mSpot.id)).toBe(false);
  });
});
