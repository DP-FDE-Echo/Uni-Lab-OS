# 项目交接说明

这个目录是「跃迁实验室（Uni-Lab 实验中心）」前端演示的独立升级版。后续需求只在这个目录里开发。

## 不能碰的原版

以下原版必须保持原样。不要修改、提交、推送或覆盖它们：

- 本地原版目录：`C:\Users\DP\leap-lab-frontend`
- 原版 GitHub 仓库：`DP-FDE-Echo/leap-lab-frontend`，包括它的 `main` 和 `gh-pages` 分支
- 原版演示链接：https://dp-fde-echo.github.io/leap-lab-frontend/

如果用户要发布这个升级版，请新建一个独立的仓库（例如 `leap-lab-frontend-v2`）并使用新的链接。发布前先向用户确认。

## 项目现状

- 技术栈：Vite + React 19 + TypeScript + react-router-dom。样式都写在 `src/index.css`，主色是 `#3F49D5`。
- 这是纯前端演示，没有后端，也不连接真实工站。数据来自 `src/seed.ts`，通过 `src/store.tsx` 存进浏览器的 localStorage。
- 演示账号：`实验管理员` / `12345678`。另外还有 `研究员李明`、`研究员陈佳`，密码相同。
- 中文界面，文案沿用现有的实验室术语。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/App.tsx` | 全部路由和登录守卫 |
| `src/main.tsx` | 入口。`APP_ROOTS` 用来识别根路由和部署子路径 |
| `src/layouts/CenterLayout.tsx` | 实验中心侧栏：总览、实验、工站、实验流程、项目、用户 |
| `src/layouts/StationLayout.tsx` | 工站操作台侧栏：总览、工作流、任务、设备与物料、试剂、设置 |
| `src/pages/AuthPages.tsx` | 登录、注册 |
| `src/pages/CenterPages.tsx` | 实验中心各列表页和工站详情 |
| `src/pages/ExperimentPages.tsx` | 新建实验向导、实验详情、交接和记录 |
| `src/pages/WorkflowEditor.tsx` | 实验流程编辑器 |
| `src/pages/station/` | 工站操作台：总览与设置（`StationHome`）、工作流（`StationWorkflows`）、任务（`TasksPage`）、设备与物料（`MaterialsPage`）、三维视图（`TwinView`）、试剂（`ReagentsPage`） |
| `src/types.ts` | 业务数据类型 |
| `src/seed.ts` | 演示数据（实验中心部分） |
| `src/lab.ts` | 工站演示数据：设备类型、设备实例、物料模板、载架库位、试剂、工站工作流 |
| `src/runtime.ts` | 模拟运行时：编译检查、运行前检查、任务调度、异常处置、实验推进 |
| `src/lib.ts` | 字段校验、单位换算等工具函数 |
| `src/station.ts` | `useStation`，读取当前工站范围内的数据 |
| `docs/dev-guide-differences.md` | 与 Uni-Lab OS 开发指南的差异记录 |
| `src/store.tsx` | 全局状态和本地存储 |
| `src/ui.tsx`、`src/icons.tsx` | 通用组件和图标。品牌 Logo 是 `src/assets/logo.png` |

## 修改约定

- 新增顶层路由时，把第一段路径加进 `src/main.tsx` 里的 `APP_ROOTS`，否则部署到子路径时会路由错乱。
- 改了数据结构或演示数据时，更换 `src/store.tsx` 里的 `KEY`，避免旧的本地数据盖住新数据。
- 项目没有严格的 UI 组件库，新页面沿用 `src/ui.tsx` 和 `src/index.css` 里已有的样式。
- 本项目发布在 GitHub 仓库 `DP-FDE-Echo/Uni-Lab-OS`。构建产物 `dist/` 推送到该仓库的 `gh-pages` 分支。
- 工站任务是浏览器内的模拟执行，每秒推进一次。实验中心提交实验后，每个步骤会在对应工站生成一条模拟任务。

## 常用命令

- `npm install` 和 `npm run dev`：本地开发，默认端口 5174。
- `npm run build`：类型检查并生成静态站点 `dist/`。
- `npm run lint`：代码检查。
