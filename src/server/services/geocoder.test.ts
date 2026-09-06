import { describe, expect, it } from 'vitest';
import { createGeocoder } from './geocoder';
import type { FetchLike } from './geocoder';

/** 可编程 fake fetch：按 URL 前缀路由到处理函数 */
function fakeFetch(
  handlers: Partial<Record<'photon-search' | 'nominatim-search' | 'photon-reverse', (url: string) => unknown | Promise<unknown>>>,
): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    calls.push(url);
    let body: unknown = null;
    if (url.startsWith('https://photon.komoot.io/api')) body = await handlers['photon-search']?.(url);
    else if (url.startsWith('https://nominatim.openstreetmap.org/search')) body = await handlers['nominatim-search']?.(url);
    else if (url.startsWith('https://photon.komoot.io/reverse')) body = await handlers['photon-reverse']?.(url);
    if (body === null) body = { features: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as FetchLike & { calls: string[] };
  impl.calls = calls;
  return impl;
}

const photonBody = {
  features: [
    {
      geometry: { coordinates: [117.9421, 40.7312] },
      properties: { name: '莲花石', city: '承德', state: '河北', country: '中国' },
    },
    {
      geometry: { coordinates: [111.9718, 21.8531] },
      properties: { name: '莲花石公园', county: '阳江', state: '广东', country: '中国' },
    },
  ],
};

describe('geocoder（§7.8）', () => {
  it('Photon 结果映射为 GeocodeResult：name 纯名称，行政区进 region', async () => {
    const f = fakeFetch({ 'photon-search': () => photonBody });
    const g = createGeocoder(f);
    const results = await g.geocode('莲花石');
    expect(results).toEqual([
      { name: '莲花石', region: '承德 · 河北 · 中国', lat: 40.7312, lng: 117.9421 },
      { name: '莲花石公园', region: '阳江 · 广东 · 中国', lat: 21.8531, lng: 111.9718 },
    ]);
  });

  it('同查询命中缓存：上游只被调用一次', async () => {
    const f = fakeFetch({ 'photon-search': () => photonBody });
    const g = createGeocoder(f);
    await g.geocode('莲花石');
    await g.geocode('莲花石');
    expect(f.calls).toHaveLength(1);
  });

  it('Photon 失败时回退 Nominatim', async () => {
    const f = fakeFetch({
      'photon-search': () => {
        throw new Error('down');
      },
      'nominatim-search': () => [{ display_name: '莲花石, 承德, 河北, 中国', lat: '40.7312', lon: '117.9421' }],
    });
    const g = createGeocoder(f);
    const results = await g.geocode('莲花石');
    expect(results).toEqual([{ name: '莲花石', region: '承德 · 河北 · 中国', lat: 40.7312, lng: 117.9421 }]);
  });

  it('带 bias：Photon 加视野中心偏置；Nominatim 加 viewbox 软偏置（无 bounded）', async () => {
    const bias = { bbox: [113, 34, 115, 36] as [number, number, number, number] };

    const fp = fakeFetch({ 'photon-search': () => photonBody });
    await createGeocoder(fp).geocode('莲花石', 6, bias);
    expect(fp.calls[0]).toContain('lat=35');
    expect(fp.calls[0]).toContain('lon=114');

    const fn = fakeFetch({
      'photon-search': () => {
        throw new Error('down');
      },
      'nominatim-search': () => [{ display_name: '莲花石, 承德, 河北, 中国', lat: '40.7312', lon: '117.9421' }],
    });
    await createGeocoder(fn).geocode('莲花石', 6, bias);
    expect(fn.calls[1]).toContain('viewbox=113,36,115,34');
    expect(fn.calls[1]).not.toContain('bounded');
  });

  it('bias 不同视为不同查询：各自打上游（缓存 key 含 bias）', async () => {
    const f = fakeFetch({ 'photon-search': () => photonBody });
    const g = createGeocoder(f);
    await g.geocode('莲花石');
    await g.geocode('莲花石', 6, { bbox: [113, 34, 115, 36] });
    expect(f.calls).toHaveLength(2);
  });

  it('两个上游都失败 → 抛错（路由转 502）', async () => {
    const f = fakeFetch({
      'photon-search': () => {
        throw new Error('down');
      },
      'nominatim-search': () => {
        throw new Error('down');
      },
    });
    const g = createGeocoder(f);
    await expect(g.geocode('莲花石')).rejects.toThrow('暂时不可用');
  });

  it('reverse 返回 { name }，失败时为空名不阻塞', async () => {
    const ok = fakeFetch({
      'photon-reverse': () => ({
        features: [{ geometry: { coordinates: [117, 40] }, properties: { name: '莲花石', city: '承德' } }],
      }),
    });
    const g = createGeocoder(ok);
    expect(await g.reverse(40, 117)).toEqual({ name: '莲花石 · 承德' });

    const down = fakeFetch({
      'photon-reverse': () => {
        throw new Error('down');
      },
    });
    expect(await createGeocoder(down).reverse(40, 117)).toEqual({ name: '' });
  });

  it('限速：两次上游调用间隔 ≥1s（vi.useFakeTimers 不适合真实 await，这里用耗时统计）', async () => {
    const f = fakeFetch({ 'photon-search': () => photonBody });
    const g = createGeocoder(f);
    const t0 = Date.now();
    await g.geocode('A');
    await g.geocode('B');
    const elapsed = Date.now() - t0;
    // 第二次调用被限速到 ≈1.1s 之后（容忍 CI 抖动）
    expect(elapsed).toBeGreaterThanOrEqual(900);
  }, 10_000);
});
