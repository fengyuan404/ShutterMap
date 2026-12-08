/**
 * 演示实例横幅（DEVELOPMENT.md §7.18）：仅 SHUTTERMAP_DEMO=1 的部署由 /api/config
 * 下发 demoMode=true 时渲染（App 侧条件渲染，位置在搜索框下方）。
 * 文案为文明拍摄倡导（2026-12-08 用户要求）；个人部署 demoMode 恒 false，
 * 本地/个人站界面零差异。纯展示元素，pointer-events-none 不阻挡搜索与列表交互。
 */
export default function DemoBanner() {
  return (
    <div
      role="note"
      className="pointer-events-none flex items-center justify-center gap-1.5 rounded-lg border border-gold/40 bg-panel px-3 py-1.5 text-center text-[11px] leading-snug text-gold"
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
      倡导文明拍摄，保护机位
    </div>
  );
}