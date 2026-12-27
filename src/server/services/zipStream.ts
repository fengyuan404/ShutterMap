/**
 * 流式 ZIP 写入（Phase 1 本地备份导出）：条目以 stored（不压缩）+ data descriptor 方式
 * 逐块写出，避免把多张原图一次性读入内存（服务器仅 2G 内存）。
 * 兼容现有 readZip（走中央目录）+ 标准 unzip / 7-Zip。
 */
import { createReadStream } from 'node:fs';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_DESCRIPTOR = 0x08074b50;
const SIG_EOCD = 0x06054b50;
const FLAG_DATA_DESCRIPTOR = 0x0008;

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

class Crc32 {
  private c = -1;

  update(buf: Uint8Array): void {
    let c = this.c;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    this.c = c;
  }

  digest(): number {
    return (this.c ^ -1) >>> 0;
  }
}

export interface StreamZipEntry {
  name: string;
  /** 内存数据（manifest / json 小文件） */
  data?: Buffer;
  /** 磁盘文件路径（原图/网页图，按块流式读取） */
  filePath?: string;
}

function dosDateTime(now: Date): { dosTime: number; dosDate: number } {
  return {
    dosTime:
      ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() / 2) & 31),
    dosDate:
      (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31),
  };
}

export async function writeZipStream(
  entries: readonly StreamZipEntry[],
  write: (chunk: Uint8Array) => Promise<void>,
  now: Date = new Date(),
): Promise<void> {
  if (entries.length > 0xffff) throw new Error('ZIP 条目过多（超过 65535）');
  const { dosTime, dosDate } = dosDateTime(now);
  const centrals: Buffer[] = [];
  let offset = 0;

  const writeBuf = async (buf: Uint8Array): Promise<void> => {
    await write(buf);
    offset += buf.length;
  };

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const localOffset = offset;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(SIG_LOCAL, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(FLAG_DATA_DESCRIPTOR, 6); // data descriptor follows
    lh.writeUInt16LE(0, 8); // method: stored（原图/网页图已压缩，manifest 很小）
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(0, 14); // crc（data descriptor 中回填）
    lh.writeUInt32LE(0, 18); // comp size
    lh.writeUInt32LE(0, 22); // uncomp size
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    await writeBuf(lh);
    await writeBuf(nameBuf);

    const crc = new Crc32();
    let size = 0;
    if (entry.data) {
      crc.update(entry.data);
      size = entry.data.length;
      await writeBuf(entry.data);
    } else if (entry.filePath) {
      const rs = createReadStream(entry.filePath, { highWaterMark: 64 * 1024 });
      for await (const chunk of rs) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        crc.update(buf);
        size += buf.length;
        await writeBuf(buf);
      }
    } else {
      throw new Error(`ZIP 条目缺少数据源：${entry.name}`);
    }
    if (size > 0xffffffff) throw new Error(`ZIP 条目过大（>4GB）：${entry.name}`);

    const crcValue = crc.digest();
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(SIG_DESCRIPTOR, 0);
    dd.writeUInt32LE(crcValue, 4);
    dd.writeUInt32LE(size, 8);
    dd.writeUInt32LE(size, 12);
    await writeBuf(dd);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(SIG_CENTRAL, 0);
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(FLAG_DATA_DESCRIPTOR, 8);
    ch.writeUInt16LE(0, 10); // method stored
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(crcValue, 16);
    ch.writeUInt32LE(size, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); // extra
    ch.writeUInt16LE(0, 32); // comment
    ch.writeUInt16LE(0, 34); // disk
    ch.writeUInt16LE(0, 36); // internal attrs
    ch.writeUInt32LE(0, 38); // external attrs
    ch.writeUInt32LE(localOffset, 42);
    centrals.push(Buffer.concat([ch, nameBuf]));
  }

  const cdStart = offset;
  const cd = Buffer.concat(centrals);
  await writeBuf(cd);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);
  await writeBuf(eocd);
}
