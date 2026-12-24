/**
 * v1.32：内联 SVG 图标展示域（从 client/ui.ts 拆分的纯展示组件）。
 * 图标均使用 currentColor、无外部资源；ui.ts 以兼容再导出暴露 GatewayIcon/ExternalLinkIcon/GithubIcon。
 */
import { h, type ReactElement } from './react.js'

/** 侧栏图标（内联 SVG，currentColor，≤2KB）。 */
export function GatewayIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 16
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    h('path', { key: 'p1', d: 'M4 7h10M4 12h6M4 17h16' }),
    h('circle', { key: 'c1', cx: 18, cy: 7, r: 2.5 }),
    h('circle', { key: 'c2', cx: 15, cy: 12, r: 2.5 }),
  )
}

/** v1.18：GitHub 信息卡片外链箭头（内联 SVG，currentColor）。 */
export function ExternalLinkIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 14
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    h('path', { key: 'a1', d: 'M7 17 17 7' }),
    h('path', { key: 'a2', d: 'M8 7h9v9' }),
  )
}

/** v1.17：GitHub 链接卡片图标（内联 SVG，currentColor）。 */
export function GithubIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 18
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      'aria-hidden': 'true',
    },
    h('path', {
      d: 'M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2z',
    }),
  )
}
