export const SITE_CONFIG = {
  name: '2027梯子帮',
  shortName: '梯子帮',
  domain: '2027tizibang.top',
  url: 'https://2027tizibang.top',
  language: 'zh-CN',
  tagline: '跨境网络服务实务对照台与参考资费账本',
  description:
    '2027梯子帮聚焦20家主流跨境代理服务商的档案对照、78档参考套餐账本、年付月均成本核算、客户端兼容知识及常见疑问检索，帮助用户按真实预算与计费周期理性选型。',
  telegramHandle: '@swbl1100',
  telegramUrl: 'https://t.me/swbl1100',
  ogImage: '/brand/og-cover.svg',
  sourceSnapshotLabel: '2026-12',
  baselineYear: 2027,
  plannedTotalArticles: 200,
  primaryNav: [
    { label: '综合榜', href: '/rankings/' },
    { label: '品牌库', href: '/brands/' },
    { label: '资费表', href: '/plans/' },
    { label: '阅读总目录', href: '/articles/' },
    { label: '常见疑问库', href: '/faq/' },
  ],
  utilityNav: { label: '检索', href: '/search/' },
} as const;
