---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "nest-article"
  text: "博客平台 monorepo"
  tagline: NestJS + Vue3 管理端 + Nuxt4 博客前台 + VitePress 文档，一个仓库完整交付
  actions:
    - theme: brand
      text: 部署指南
      link: /deploy-online/docker
    - theme: alt
      text: 发布记录
      link: /releases

features:
  - title: Docker 部署
    details: GitHub Actions 构建镜像推 ghcr，2G 小内存服务器只拉取运行；7 个容器一键起完整平台。
    link: /deploy-online/docker
  - title: Admin 端
    details: 内容审核、RBAC 权限、文件管理、监控子系统；Element Plus 自动导入与 useAuth 权限约定。
    link: /admin/overview
  - title: Client 端
    details: Nuxt4 SSR 博客前台：创作者中心、常驻通知、关注与举报，自绘 Less 设计系统。
    link: /client/overview
  - title: 发布记录
    details: 按版本归档的安全修复、功能新增与升级提示，发版流程与记录维护规范。
    link: /releases
---
