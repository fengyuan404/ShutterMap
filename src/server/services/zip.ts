import zlib from 'node:zlib';

/**
 * 自研 zip 读写（零依赖，Node 内置 zlib）：xlsx / kmz 都是 zip 容器，共用此处。
 * 读取走中央目录（含签名校验），写入用 deflate + CRC32；
 * EOCD 各字段偏移为硬规范（sig/disk/cdDisk/entries×2/cdSize@12/cdOffset@16/commentLen@20）——
 * 曾因把 cdOffset 写到 14（与 cdSize 重叠）产出损坏 zip，勿改。
 */
export interface ZipEntry {
  name: string;
  data: Buffer;
}

export interface ReadZipLimits {
  maxEntries?: number;
  maxEntryBytes?: number;
  maxTotalUncompressedBytes?: number;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

export function readZip(buf: Buffer, limits: ReadZipLimits = {}): ZipEntry[] {
  if (buf.length < 22) throw new Error('zip 解析失败：文件过短');
  let e = -1;
  for (let k = buf.length - 22; k >= 0; k--) {
    if (buf.readUInt32LE(k) === SIG_EOCD) {
      e = k;
      break;
    }
  }
  if (e < 0) throw new Error('zip 解析失败：找不到 EOCD');
  const count = buf.readUInt16LE(e + 10);
  if (limits.maxEntries != null && count > limits.maxEntries) {
    throw new Error(`zip 条目数超过限制（${count} > ${limits.maxEntries}）`);
  }
  let off = buf.readUInt32LE(e + 16);
  const entries: ZipEntry[] = [];
  let totalUncompressed = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== SIG_CENTRAL) {
      throw new Error(`zip 解析失败：中央目录签名不符（条目 ${n}）`);
    }
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const uncompSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    if (limits.maxEntryBytes != null && uncompSize > limits.maxEntryBytes) {
      throw new Error(`zip 单条目过大：${uncompSize} 字节`);
    }
    totalUncompressed += uncompSize;
    if (
      limits.maxTotalUncompressedBytes != null &&
      totalUncompressed > limits.maxTotalUncompressedBytes
    ) {
      throw new Error('zip 解压后总体积超过限制');
    }
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    if (localOff + 30 > buf.length) throw new Error('zip 解析失败：本地文件头越界');
    const localNameLen = buf.readUInt16LE(localOff + 26);
    const localExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > buf.length) throw new Error('zip 解析失败：条目数据越界');
    const raw = buf.slice(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    if (data.length > (limits.maxEntryBytes ?? Infinity)) {
      throw new Error(`zip 条目解压后超过限制：${name}`);
    }
    entries.push({ name, data });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

export function buildZip(entries: ZipEntry[]): Buffer {
  const now = new Date();
  const dosTime =
    ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() / 2) & 31);
  const dosDate =
    (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const comp = zlib.deflateRawSync(e.data, { level: 6 });
    const crc = crc32(e.data);
    const nameBuf = Buffer.from(e.name, 'utf8');

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(SIG_LOCAL, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0, 6); // flags
    lh.writeUInt16LE(8, 8); // method: deflate
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28); // extra len
    locals.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(SIG_CENTRAL, 0);
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(0, 8); // flags
    ch.writeUInt16LE(8, 10); // method
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); // extra len
    ch.writeUInt16LE(0, 32); // comment len
    ch.writeUInt16LE(0, 34); // disk start
    ch.writeUInt16LE(0, 36); // internal attrs
    ch.writeUInt32LE(0, 38); // external attrs
    ch.writeUInt32LE(offset, 42); // local header offset
    centrals.push(Buffer.concat([ch, nameBuf]));

    offset += 30 + nameBuf.length + comp.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // disk
  eocd.writeUInt16LE(0, 6); // cd disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16); // cdOffset@16：EOCD 偏移硬规范，见文件头注释
  eocd.writeUInt16LE(0, 20); // comment len
  return Buffer.concat([...locals, cd, eocd]);
}
