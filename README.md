# Uni-Lab-OS

Uni-Lab 实验中心与工站操作台的前端演示。

在线演示：https://dp-fde-echo.github.io/Uni-Lab-OS/

这是独立的升级版，修改不会影响 v1（`DP-FDE-Echo/leap-lab-frontend`）。

## 本地启动

需要 Node.js 20 或更高版本。

```bash
npm install
npm run dev
```

打开 http://localhost:5174/，用 `实验管理员` / `12345678` 登录。另外两个示例账号是 `研究员李明`、`研究员陈佳`，密码相同。

## 构建

```bash
npm run build
npm run preview
```

`dist/` 是纯静态站点。数据只保存在浏览器本地。在线演示由 `gh-pages` 分支提供，更新时把 `dist/` 的内容推送到该分支。

开发说明和目录结构见 `AGENTS.md`。
