import { useQuery } from '@tanstack/react-query';
import { api } from './lib/api';

/** M0 自检页：验证 dev 代理与后端链路；M1 起地图接管全屏 */
export default function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, staleTime: 10_000 });

  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-ink">
      <svg viewBox="0 0 64 64" className="h-16 w-16" aria-hidden>
        <path
          d="M32 4C19.8 4 10 13.8 10 26c0 13.4 17.3 30.2 20.4 33a2.4 2.4 0 0 0 3.2 0C36.7 56.2 54 39.4 54 26 54 13.8 44.2 4 32 4Z"
          fill="var(--color-gold)"
        />
        <circle cx="32" cy="25" r="13" fill="#0c0a09" />
        <circle cx="32" cy="25" r="9.5" fill="none" stroke="var(--color-gold)" strokeWidth="2" />
        <circle cx="32" cy="25" r="3.2" fill="var(--color-gold)" />
      </svg>

      <div className="text-center">
        <p className="font-mono text-xs tracking-[0.25em] text-fog">SHUTTERMAP · 机位工作台</p>
        <h1 className="mt-2 text-4xl font-light tracking-wide text-chalk">
          把每一个机位
          <span className="text-gold">钉在地图上</span>
        </h1>
      </div>

      <div className="viewfinder rounded-md border border-line bg-panel/70 px-6 py-4 text-sm backdrop-blur">
        <span className="vf-b" />
        {health.isPending && <p className="text-fog">正在连接后端…</p>}
        {health.isError && (
          <div className="max-w-xs">
            <p className="text-gold">后端未连接</p>
            <p className="mt-1 text-fog">
              在项目根目录运行 <code className="font-mono text-chalk">pnpm dev</code>，然后刷新本页。
            </p>
          </div>
        )}
        {health.data && (
          <p className="text-chalk">
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-gold" />
            API 正常 · v{health.data.version} · 已有 {health.data.spotCount} 个机位
          </p>
        )}
      </div>

      <p className="max-w-xs text-center text-xs leading-5 text-fog">
        位置、朝向、焦段、样张与备注——按条件随时检索你的拍摄点。
      </p>
    </div>
  );
}
