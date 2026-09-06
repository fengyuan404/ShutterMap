/**
 * 全局 SVG 滤镜定义（App 根部挂载一次，隐藏不占布局）。
 *
 * #tdt-calm：天地图瓦片「高速紫定向降饱和」。高速的紫（色相 ~275°）太抢眼，
 * 但天地图是栅格瓦片无法按要素改样式，canvas 逐像素又被跨域策略挡死
 * （DataServer 不返回 CORS 头）；SVG 滤镜是渲染后处理，无跨域限制：
 *   ① hueRotate(-270°) 把紫带转到红轴；
 *   ② 「红优势度」矩阵生成软遮罩（紫带→白，灰底/橙路/绿地/水系→黑）；
 *   ③ 遮罩内降饱和至 25%，与原图合成。
 * 引用方式：.tile-tdt { filter: brightness(...) contrast(...) saturate(...) url(#tdt-calm) }。
 * 旧版 Safari 对 HTML 元素引用 SVG 滤镜支持不全，降级表现只是恢复原紫色，不损坏。
 * 微调：带内力度=③的 saturate 值；色相带宽=②首行系数；带中心=①角度。
 */
export default function SvgFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <filter id="tdt-calm" colorInterpolationFilters="sRGB">
        <feColorMatrix in="SourceGraphic" type="hueRotate" values="-270" result="rot" />
        <feColorMatrix
          in="rot"
          type="matrix"
          values="2.2 -1.4 -1.6 0 0.02
                  2.2 -1.4 -1.6 0 0.02
                  2.2 -1.4 -1.6 0 0.02
                  0 0 0 0 1"
          result="mask"
        />
        <feColorMatrix in="SourceGraphic" type="saturate" values="0.25" result="desat" />
        <feComposite in="desat" in2="mask" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="dm" />
        <feComponentTransfer in="mask" result="inv">
          <feFuncR type="linear" slope="-1" intercept="1" />
          <feFuncG type="linear" slope="-1" intercept="1" />
          <feFuncB type="linear" slope="-1" intercept="1" />
        </feComponentTransfer>
        <feComposite in="SourceGraphic" in2="inv" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="sm" />
        <feComposite in="dm" in2="sm" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />
      </filter>
    </svg>
  );
}
