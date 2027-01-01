import { defineConfig } from 'vitepress'

export default defineConfig({
  base: '/manual/',
  title: 'nest-article 文档',
  description: 'nest-article 的部署与开发文档',
  // 历史审查/整合记录留档，不参与站点构建与死链检查
  srcExclude: ['archive/**'],
  themeConfig: {
    nav: [
      { text: '首页', link: '/' },
      { text: '部署', link: '/deploy-online/docker' },
      { text: 'Admin 端', link: '/admin/overview' },
      { text: 'Client 端', link: '/client/overview' },
      { text: '开发', link: '/development-tips/release-notes' },
      { text: '发布记录', link: '/releases' },
    ],

    // 分节侧栏：点进哪个区，侧栏只展示该区分组；跨区跳转走顶部 nav
    sidebar: {
      '/deploy-online/': [
        {
          text: '部署',
          items: [
            { text: 'Docker 部署（Actions + ghcr）', link: '/deploy-online/docker' },
            { text: '首次上线检查清单', link: '/deploy-online/launch-checklist' },
          ],
        },
      ],
      '/admin/': [
        {
          text: 'Admin 端',
          items: [
            { text: '概览', link: '/admin/overview' },
            { text: 'Element Plus 自动导入', link: '/admin/element-plus-auto-import' },
            { text: 'useAuth 权限验证', link: '/admin/useauth' },
          ],
        },
      ],
      '/client/': [
        {
          text: 'Client 端',
          items: [
            { text: '概览', link: '/client/overview' },
            { text: '发布与审核流程', link: '/client/publish-audit' },
            { text: '开发约定', link: '/client/conventions' },
            { text: '计数口径约定', link: '/client/counters' },
            { text: '关注模块约定', link: '/client/follow' },
            { text: '举报模块约定', link: '/client/report' },
            { text: '用户禁评 / 禁言约定', link: '/client/user-restriction' },
            { text: '反馈模块约定', link: '/client/feedback' },
            { text: '评论点赞约定', link: '/client/comment-like' },
            { text: '密码重置约定', link: '/client/password-reset' },
          ],
        },
      ],
      '/development-tips/': [
        {
          text: '开发',
          items: [
            { text: '发布记录维护', link: '/development-tips/release-notes' },
          ],
        },
      ],
      '/releases': [
        {
          text: '发布记录',
          items: [
            { text: 'v1.26.0 · 2027-01-02', link: '/releases#v1-26-0' },
            {
              text: 'v1.25.x · 2027-01-01',
              link: '/releases#v1-25-0',
              collapsed: true,
              items: [
                { text: 'v1.25.0 · 2027-01-01', link: '/releases#v1-25-0' },
                { text: 'v1.25.1 · 2027-01-01', link: '/releases#v1-25-1' },
                { text: 'v1.25.2 · 2027-01-01', link: '/releases#v1-25-2' }
              ]
            },
            { text: 'v1.24.0 · 2026-12-31', link: '/releases#v1-24-0' },
            { text: 'v1.23.0 · 2026-12-30', link: '/releases#v1-23-0' },
            {
              text: 'v1.22.x · 2026-12-29',
              link: '/releases#v1-22-0',
              collapsed: true,
              items: [
                { text: 'v1.22.1 · 2026-12-29', link: '/releases#v1-22-1' },
              ],
            },
            {
              text: 'v1.21.x · 2026-12-21',
              link: '/releases#v1-21-0',
              collapsed: true,
              items: [
                { text: 'v1.21.1 · 2026-12-21', link: '/releases#v1-21-1' },
                { text: 'v1.21.2 · 2026-12-23', link: '/releases#v1-21-2' },
                { text: 'v1.21.3 · 2026-12-23', link: '/releases#v1-21-3' },
              ],
            },
            {
              text: 'v1.20.x · 2026-12-19',
              link: '/releases#v1-20-0',
              collapsed: true,
              items: [
                { text: 'v1.20.1 · 2026-12-20', link: '/releases#v1-20-1' },
                { text: 'v1.20.2 · 2026-12-20', link: '/releases#v1-20-2' },
              ],
            },
            {
              text: 'v1.19.x · 2026-12-16',
              link: '/releases#v1-19-0',
              collapsed: true,
              items: [
                { text: 'v1.19.1 · 2026-12-17', link: '/releases#v1-19-1' },
                { text: 'v1.19.2 · 2026-12-18', link: '/releases#v1-19-2' },
                { text: 'v1.19.3 · 2026-12-18', link: '/releases#v1-19-3' },
                { text: 'v1.19.4 · 2026-12-18', link: '/releases#v1-19-4' },
              ],
            },
            {
              text: 'v1.18.x · 2026-12-16',
              link: '/releases#v1-18-0',
              collapsed: true,
              items: [
                { text: 'v1.18.1 · 2026-12-16', link: '/releases#v1-18-1' },
              ],
            },
            {
              text: 'v1.17.x · 2026-12-13',
              link: '/releases#v1-17-0',
              collapsed: true,
              items: [
                { text: 'v1.17.1 · 2026-12-13', link: '/releases#v1-17-1' },
                { text: 'v1.17.2 · 2026-12-13', link: '/releases#v1-17-2' },
              ],
            },
            { text: 'v1.16.0 · 2026-12-13', link: '/releases#v1-16-0' },
            { text: 'v1.15.0 · 2026-12-12', link: '/releases#v1-15-0' },
            {
              text: 'v1.14.x · 2026-12-09',
              link: '/releases#v1-14-0',
              collapsed: true,
              items: [
                { text: 'v1.14.1 · 2026-12-09', link: '/releases#v1-14-1' },
                { text: 'v1.14.2 · 2026-12-09', link: '/releases#v1-14-2' },
                { text: 'v1.14.3 · 2026-12-09', link: '/releases#v1-14-3' },
                { text: 'v1.14.4 · 2026-12-09', link: '/releases#v1-14-4' },
                { text: 'v1.14.5 · 2026-12-09', link: '/releases#v1-14-5' },
                { text: 'v1.14.6 · 2026-12-09', link: '/releases#v1-14-6' },
                { text: 'v1.14.7 · 2026-12-09', link: '/releases#v1-14-7' },
                { text: 'v1.14.8 · 2026-12-09', link: '/releases#v1-14-8' },
                { text: 'v1.14.9 · 2026-12-09', link: '/releases#v1-14-9' },
                { text: 'v1.14.10 · 2026-12-09', link: '/releases#v1-14-10' },
                { text: 'v1.14.11 · 2026-12-09', link: '/releases#v1-14-11' },
                { text: 'v1.14.12 · 2026-12-12', link: '/releases#v1-14-12' },
                { text: 'v1.14.13 · 2026-12-12', link: '/releases#v1-14-13' }
              ]
            },
            { text: 'v1.13.0 · 2026-12-09', link: '/releases#v1-13-0' },
            {
              text: 'v1.12.x · 2026-12-06',
              link: '/releases#v1-12-0',
              collapsed: true,
              items: [
                { text: 'v1.12.1 · 2026-12-06', link: '/releases#v1-12-1' },
                { text: 'v1.12.2 · 2026-12-06', link: '/releases#v1-12-2' },
                { text: 'v1.12.3 · 2026-12-06', link: '/releases#v1-12-3' },
                { text: 'v1.12.4 · 2026-12-07', link: '/releases#v1-12-4' },
                { text: 'v1.12.5 · 2026-12-07', link: '/releases#v1-12-5' }
              ]
            },
            {
              text: 'v1.11.x · 2026-12-04',
              link: '/releases#v1-11-0',
              collapsed: true,
              items: [
                { text: 'v1.11.1 · 2026-12-04', link: '/releases#v1-11-1' },
                { text: 'v1.11.2 · 2026-12-05', link: '/releases#v1-11-2' },
                { text: 'v1.11.3 · 2026-12-05', link: '/releases#v1-11-3' },
                { text: 'v1.11.4 · 2026-12-06', link: '/releases#v1-11-4' },
                { text: 'v1.11.5 · 2026-12-06', link: '/releases#v1-11-5' },
                { text: 'v1.11.6 · 2026-12-06', link: '/releases#v1-11-6' }
              ]
            },
            {
              text: 'v1.10.x · 2026-12-02',
              link: '/releases#v1-10-0',
              collapsed: true,
              items: [
                { text: 'v1.10.1 · 2026-12-02', link: '/releases#v1-10-1' },
                { text: 'v1.10.2 · 2026-12-02', link: '/releases#v1-10-2' },
                { text: 'v1.10.3 · 2026-12-03', link: '/releases#v1-10-3' }
              ]
            },
        { text: 'v1.9.0 · 2026-12-01', link: '/releases#v1-9-0' },
            {
              text: 'v1.8.x · 2026-11-30',
              link: '/releases#v1-8-0',
              collapsed: true,
              items: [
                { text: 'v1.8.1 · 2026-11-30', link: '/releases#v1-8-1' },
                { text: 'v1.8.2 · 2026-11-30', link: '/releases#v1-8-2' },
                { text: 'v1.8.3 · 2026-11-30', link: '/releases#v1-8-3' }
              ]
            },
            {
              text: 'v1.7.x · 2026-11-29',
              link: '/releases#v1-7-0',
              collapsed: true,
              items: [
                { text: 'v1.7.1 · 2026-11-29', link: '/releases#v1-7-1' },
                { text: 'v1.7.2 · 2026-11-29', link: '/releases#v1-7-2' },
                { text: 'v1.7.3 · 2026-11-29', link: '/releases#v1-7-3' },
                { text: 'v1.7.4 · 2026-11-30', link: '/releases#v1-7-4' }
              ],
            },
            {
              text: 'v1.6.0 · 2026-11-28',
              link: '/releases#v1-6-0',
              collapsed: true,
              items: [{ text: 'v1.6.1 · 2026-11-29', link: '/releases#v1-6-1' }],
            },
            { text: 'v1.5.0 · 2026-11-28', link: '/releases#v1-5-0' },
            {
              text: 'v1.4.0 · 2026-11-27',
              link: '/releases#v1-4-0',
              collapsed: true,
              items: [
                { text: 'v1.4.1 · 2026-11-28', link: '/releases#v1-4-1' },
                { text: 'v1.4.2 · 2026-11-28', link: '/releases#v1-4-2' },
                { text: 'v1.4.3 · 2026-11-28', link: '/releases#v1-4-3' },
              ],
            },
            { text: 'v1.3.0 · 2026-11-25', link: '/releases#v1-3-0' },
            {
              text: 'v1.2.0 · 2026-11-17',
              link: '/releases#v1-2-0',
              collapsed: true,
              items: [{ text: 'v1.2.1 · 2026-11-23', link: '/releases#v1-2-1' }],
            },
            { text: 'v1.1.0 · 2026-11-15', link: '/releases#v1-1-0' },
            {
              text: 'v1.0.0 · 2026-10-25',
              link: '/releases#v1-0-0',
              collapsed: true,
              items: [{ text: 'v1.0.1 · 2026-10-25', link: '/releases#v1-0-1' }],
            },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/CrazyStudent13/nest-article' },
    ],
  },
})
