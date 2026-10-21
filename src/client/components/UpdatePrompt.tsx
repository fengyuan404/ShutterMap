import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * PWA 更新提示条：检测到新版本时由用户确认刷新（registerType: 'prompt'），
 * 不再自动强制刷新页面，避免操作中组件状态归零。
 */
export default function UpdatePrompt() {
  const { needRefresh, updateServiceWorker } = useRegisterSW();
  const dismiss = () => needRefresh[1](false);

  if (!needRefresh[0]) return null;

  return (
    <div className="viewfinder fixed bottom-20 left-1/2 z-[1200] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-gold/50 bg-panel/95 py-2 pl-5 pr-2 shadow-xl shadow-black/40 backdrop-blur md:bottom-24">
      <span className="vf-b" />
      <span className="text-sm text-chalk">有新版本可用，刷新后生效</span>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="rounded-full bg-gold px-3.5 py-1.5 text-xs font-medium text-ink"
      >
        立即刷新
      </button>
      <button
        type="button"
        onClick={dismiss}
        className="rounded-full border border-line px-3 py-1.5 text-xs text-fog transition-colors hover:text-chalk"
      >
        稍后
      </button>
    </div>
  );
}
