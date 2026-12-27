/**
 * 磁盘文件版 ZIP 读取（Phase 2 备份导入）：不把整个 ZIP 读入内存。
 * 先读取文件尾部 EOCD 与中央目录建立条目索引，按需逐个读取/解压条目。
 * 仍保留安全约束：拒绝加密/重复/非法条目名由调用方校验；限制条目数与单条目解压大小
 * （防 zip bomb / 异常文件），但**不限制整个 ZIP 文件大小**（备份可能很大，按磁盘容量自然约束）。
 */
import fs from 'node:fs/promises';
import zlib from 'node:zlib';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const MAX_CENTRAL_DIR_BYTES = 32 * 1024 * 1024;

export class ZipFileError extends Error {}

export interface ZipFileLimits {
  maxEntries?: number;
  maxEntryBytes?: number;
}

export interface ZipFileEntryMeta {
  name: string;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

async function readExact(
  handle: fs.FileHandle,
  length: number,
  position: number,
): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buf, offset, length - offset, position + offset);
    if (bytesRead <= 0) throw new ZipFileError('zip 解析失败：读取越界');
    offset += bytesRead;
  }
  return buf;
}

export class ZipFileReader {
  constructor(
    private readonly handle: fs.FileHandle,
    private readonly entries: Map<string, ZipFileEntryMeta>,
    private readonly limits: ZipFileLimits,
  ) {}

  has(name: string): boolean {
    return this.entries.has(name);
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  /** 按中央目录元数据读取单个条目并解压（method 0 stored / 8 deflate） */
  async readEntry(name: string): Promise<Buffer | null> {
    const meta = this.entries.get(name);
    if (!meta) return null;
    if (this.limits.maxEntryBytes != null && meta.uncompSize > this.limits.maxEntryBytes) {
      throw new ZipFileError(`zip 单条目过大：${meta.uncompSize} 字节（${name}）`);
    }
    const lh = await readExact(this.handle, 30, meta.localOffset);
    if (lh.readUInt32LE(0) !== SIG_LOCAL) {
      throw new ZipFileError(`zip 解析失败：本地文件头签名不符（${name}）`);
    }
    const localNameLen = lh.readUInt16LE(26);
    const localExtraLen = lh.readUInt16LE(28);
    const dataStart = meta.localOffset + 30 + localNameLen + localExtraLen;
    const raw = await readExact(this.handle, meta.compSize, dataStart);
    let data: Buffer;
    if (meta.method === 0) data = raw;
    else if (meta.method === 8) data = zlib.inflateRawSync(raw);
    else throw new ZipFileError(`不支持的 zip 压缩方式：${meta.method}（${name}）`);
    if (this.limits.maxEntryBytes != null && data.length > this.limits.maxEntryBytes) {
      throw new ZipFileError(`zip 条目解压后超过限制：${name}`);
    }
    return data;
  }

  async close(): Promise<void> {
    await this.handle.close();
  }
}

export async function openZipFile(
  filePath: string,
  limits: ZipFileLimits = {},
): Promise<ZipFileReader> {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const fileSize = stat.size;
    if (fileSize < 22) throw new ZipFileError('zip 解析失败：文件过短');
    const tailLen = Math.min(fileSize, 22 + 0xffff);
    const tail = await readExact(handle, tailLen, fileSize - tailLen);
    let e = -1;
    for (let k = tail.length - 22; k >= 0; k--) {
      if (tail.readUInt32LE(k) === SIG_EOCD) {
        e = k;
        break;
      }
    }
    if (e < 0) throw new ZipFileError('zip 解析失败：找不到 EOCD');
    const count = tail.readUInt16LE(e + 10);
    if (limits.maxEntries != null && count > limits.maxEntries) {
      throw new ZipFileError(`zip 条目数超过限制（${count} > ${limits.maxEntries}）`);
    }
    const cdSize = tail.readUInt32LE(e + 12);
    const cdOffset = tail.readUInt32LE(e + 16);
    if (cdSize > MAX_CENTRAL_DIR_BYTES) {
      throw new ZipFileError('zip 解析失败：中央目录过大');
    }
    if (cdOffset + cdSize > fileSize) {
      throw new ZipFileError('zip 解析失败：中央目录越界');
    }
    const cdBuf = cdSize > 0 ? await readExact(handle, cdSize, cdOffset) : Buffer.alloc(0);
    const entries = new Map<string, ZipFileEntryMeta>();
    let off = 0;
    for (let n = 0; n < count; n++) {
      if (off + 46 > cdBuf.length || cdBuf.readUInt32LE(off) !== SIG_CENTRAL) {
        throw new ZipFileError(`zip 解析失败：中央目录签名不符（条目 ${n}）`);
      }
      const flags = cdBuf.readUInt16LE(off + 8);
      if (flags & 0x0001) throw new ZipFileError('不支持加密的 zip 文件');
      const method = cdBuf.readUInt16LE(off + 10);
      const compSize = cdBuf.readUInt32LE(off + 20);
      const uncompSize = cdBuf.readUInt32LE(off + 24);
      const nameLen = cdBuf.readUInt16LE(off + 28);
      const extraLen = cdBuf.readUInt16LE(off + 30);
      const commentLen = cdBuf.readUInt16LE(off + 32);
      const localOffset = cdBuf.readUInt32LE(off + 42);
      const name = cdBuf.slice(off + 46, off + 46 + nameLen).toString('utf8');
      if (limits.maxEntryBytes != null && uncompSize > limits.maxEntryBytes) {
        throw new ZipFileError(`zip 单条目过大：${uncompSize} 字节（${name}）`);
      }
      if (entries.has(name)) throw new ZipFileError(`zip 包含重复条目：${name}`);
      entries.set(name, { name, method, compSize, uncompSize, localOffset });
      off += 46 + nameLen + extraLen + commentLen;
    }
    return new ZipFileReader(handle, entries, limits);
  } catch (err) {
    await handle.close().catch(() => {});
    throw err;
  }
}
