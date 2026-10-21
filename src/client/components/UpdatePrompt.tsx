import { useRegisterSW } from 'virtual:pwa-register/react';

/** 等新 SW 接管当前页面；超时也返回（不依赖 workbox 的 controlling 事件是否可触发） */
function waitForControllerChange(ms: number): Promise<void> {
  if (!('serviceWorker' in navigator)) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', finish);
      resolve();
    };
    navigator.serviceWorker.addEventListener('controllerchange', finish);
    setTimeout(finish, ms);
  });
}

/**
 * PWA 更新提示条：检测到新版本时由用户确认刷新（registerType: 'prompt'），
 * 不再自动强制刷新页面，避免操作中组件状态归零。
 */
export default function UpdatePrompt() {
  const { needRefresh, updateServiceWorker } = useRegisterSW();
  const dismiss = () => needRefresh[1](false);

  /**
   * 立即刷新：先让等待中的 SW skipWaiting，再等页面被新 SW 接管（最多 1.5s）后强制刷新。
   * 不能只靠 updateServiceWorker——它内部只在 workbox 的 controlling 事件里 reload，
   * 而新 SW 激活后若不接管旧页面（缺 clientsClaim）该事件永不触发，表现为「点了没反应」；
   * 另外等待已消失（更新其实已激活）时消息是空发，也必须兜底刷新。
   * 最后一道兜底：若等待中的 SW 仍未接管（个别环境会卡住消息/激活），注销注册表再刷新，
   * 下次导航直接走网络拿最新构建——否则旧 SW 会一直把旧 bundle 发回来，形成死循环。
   */
  const applyUpdate = async () => {
    await updateServiceWorker(true);
    await waitForControllerChange(1500);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) await reg.unregister();
    } catch {
      // 注销失败不影响刷新（新 SW 若已激活，导航仍会走新版本）
    }
    window.location.reload();
  };

  if (!needRefresh[0]) return null;

  return (
    <div className="viewfinder fixed bottom-20 left-1/2 z-[1200] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-gold/50 bg-panel/95 py-2 pl-5 pr-2 shadow-xl shadow-black/40 backdrop-blur md:bottom-24">
      <span className="vf-b" />
      <span className="text-sm text-chalk">有新版本可用，刷新后生效</span>
      <button
        type="button"
        onClick={() => void applyUpdate()}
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
