# 《碎砖大裂变》（Brick Fission）— 架构总览、工程规范与 MiniMax 协作手册

> **正式名称**：中文名 **《碎砖大裂变》** / 英文名 **Brick Fission**（本地存档 Key 前缀统一使用 `brick_fission_`）。
> **文档定位**：本系列文档由技术负责人兼架构师编制，用于指导 **MiniMax** 进行高质量、模块化、零耦合的代码实现，并作为后续 **Code Review（代码审核）** 的唯一验收标准。
> **首期目标**：在当前 Vite + TypeScript Web 工程中跑通完整可玩、极度解压、手感丝滑的 **Web 预览版** 与 **可视化关卡工作台（Level Studio）**，同时保持核心引擎 **100% 脱离 DOM 与 React**，为下一阶段一键迁移至 **微信小游戏（WeChat Mini Game）** 做好完整架构铺垫。

---

## 1. 文档导航

| 文档 | 核心内容 | 适用阶段 |
| :--- | :--- | :--- |
| **`00_README_AND_EXECUTION_PLAYBOOK.md`** | 工程目录结构、架构红线、MiniMax 分阶段开发任务书与审核清单 | 全程必读 |
| **`01_CORE_ENGINE_AND_PHYSICS_SPEC.md`** | 逻辑坐标系、核心接口契约、`O(1)` 网格 + Sub-stepping 物理、瞄准与双技能系统 | Milestone 1 |
| **`02_RENDERER_AUDIO_AND_VISUAL_SPEC.md`** | 视觉规范、离屏分层 `IRenderer`、对象池规范、原创 WebAudio 音阶合成与动态 BGM | Milestone 2 |
| **`03_LEVEL_TOOLING_AND_SCORING_SPEC.md`** | 可扩展关卡 Schema、三大自动化生成器、Headless 难度打分引擎、Web 关卡工作台 | Milestone 3 |
| **`04_WECHAT_ADAPTATION_AND_ROADMAP.md`** | 微信小游戏适配层与商业化预留接口、合规清单、Step 1~4 独特性演进预埋 | Milestone 4 |

---

## 2. 推荐工程目录结构

项目在现有 Vite + React + Tailwind 工作区中演进，**严格划分“纯游戏内核（无框架）”与“Web 外壳/编辑器 UI（React）”**：

```text
src/
├── game/                          # 【核心游戏工程：零 React、零 DOM 强绑定、可直接迁移至微信小游戏】
│   ├── core/                      # 100% 纯 TypeScript（无 Canvas/Audio/window/wx 依赖，可在 Node 跑单测）
│   │   ├── types.ts               # 全局核心类型、状态机、事件总线定义
│   │   ├── constants.ts           # 逻辑分辨率(720x1280)、物理常量、技能默认参数
│   │   ├── BrickGrid.ts           # 网格数据结构、RLE 解析、邻域查询
│   │   ├── PhysicsEngine.ts       # Sub-stepping CCD、圆-格AABB碰撞、防卡死、反射角计算
│   │   ├── AimRaycaster.ts        # 虚线瞄准与一次反弹折线预测
│   │   ├── SkillSystem.ts         # 蓝标连发 / 橙标×3分裂 / 球数上限溢出转化
│   │   ├── GameEngine.ts          # 固定时间步长主控状态机、快进(1x/2x/3x)、胜负判定
│   │   └── __tests__/             # Node 原生 node:test 单元测试（物理边界、防穿透、RLE编解码）
│   ├── render/                    # 渲染抽象与 Canvas 2D 高性能实现
│   │   ├── IRenderer.ts           # 渲染后端抽象接口（后续可无缝替换为 WebGLRenderer）
│   │   ├── ParticlePool.ts        # 定长预分配粒子对象池（零 GC）
│   │   ├── SkinRegistry.ts        # 挡板与小球皮肤定义（默认胶囊、竹节、极简白等）
│   │   └── Canvas2DRenderer.ts    # 离屏静态砖块缓存 + 预烘焙精灵图集渲染器
│   ├── audio/                     # 原创程序化音频引擎
│   │   ├── IAudioEngine.ts        # 音频接口抽象
│   │   ├── AudioLimiter.ts        # 并发熔断与冷却节流器（防百球爆音）
│   │   ├── ProceduralSFX.ts       # WebAudio 五声音阶连击合成器（撞砖/撞板/分裂/爆破/过关）
│   │   └── AdaptiveBGM.ts         # 多轨分层音序器背景音乐（随场上球数动态叠轨）
│   ├── levels/                    # 关卡系统与自动化生成器（纯 TS，可被浏览器与 Node 共用）
│   │   ├── LevelSchema.ts         # 调色板 + RLE 压缩结构 + 扩展字段
│   │   ├── LevelGenerators.ts     # 图片/文字转关卡、对称图腾生成、迷宫掘进生成
│   │   ├── DifficultyScorer.ts    # 静态拓扑评分 + Headless 物理盲测评分引擎
│   │   └── builtinLevels.ts       # 首批精选 20~30 关内置关卡包
│   └── platform/                  # 平台适配层（Web 与 微信小游戏隔离）
│       ├── IPlatformAdapter.ts    # 存储、广告、社交、震动、生命周期统一接口
│       ├── WebAdapter.ts          # Web 浏览器实现（LocalStorage + 模拟广告回调弹窗）
│       └── WechatAdapter.stub.ts  # 微信小游戏 wx.* 规范实现模板（待真机接入）
├── studio/                        # 【Web 端关卡工作台 UI（React + Tailwind）】
│   ├── LevelStudioModal.tsx       # 画笔/镜像绘制、PNG/汉字一键生成、实时难度打分面板
│   └── LevelSimulatorRunner.ts    # 调用 core/ 进行一键试玩与评分校验
└── app/                           # 【Web 预览壳层（React + Tailwind）】
    ├── GameCanvasView.tsx         # 挂载 Canvas2DRenderer 与触摸/鼠标输入桥接
    ├── SkinSelectorModal.tsx      # 皮肤切换（展示胶囊/竹节/极简白皮肤效果）
    └── App.tsx                    # 选关/游戏/编辑器入口
```

---

## 3. 架构师硬性红线（MiniMax 编码禁止触犯，Code Review 必查）

1. **物理与视图严格隔离**：`src/game/core/` 内**严禁**出现 `document`、`window`、`HTMLCanvasElement`、`AudioContext`、`requestAnimationFrame`、`React` 或 `wx`。必须做到纯 Node.js 环境可直接 `import` 并运行测试。
2. **主循环零 GC 原则**：在 `GameEngine.step(dt)` 和 `IRenderer.render()` 的高频每帧路径中，**严禁**频繁 `new` 对象、使用 `.filter()` / `.map()` / 展开运算符 `[...arr]` 产生临时垃圾数组。粒子、球池、碰撞候选列表必须复用定长数组或对象池。
3. **微信安全规范红线**：全项目禁止使用 `eval()`、`new Function()`、动态脚本注入及任何依赖浏览器专属 `innerHTML` 的游戏内 UI。
4. **物理防穿透铁律**：绝对禁止“单帧一次性 `x += vx * dt`”的朴素碰撞，必须严格按 `01` 号文档执行 **Sub-stepping（步长细分）+ 网格直接索引**。
5. **音频防爆音铁律**：所有撞击音效必须经过 `AudioLimiter` 冷却节流，不允许未限流直接触发 WebAudio 节点。
6. **禁止大包大揽式一次性生成**：必须严格按照下方 4 个 Milestone 分步提交给 MiniMax，每完成一个 Milestone 必须先经架构师 Code Review 通过后再进入下一阶段。

---

## 4. MiniMax 分阶段开发与审核执行路线（Execution Playbook）

### Milestone 1：纯 TS 物理内核与自动化单元测试
* **指令范围**：依据 `01_CORE_ENGINE_AND_PHYSICS_SPEC.md`，实现 `src/game/core/` 全部模块及 `node:test` 单元测试。
* **完成标志**：不依赖浏览器，在终端通过 `npx tsx --test src/game/core/__tests__/*.test.ts` 验证：
  * `×3` 快进下小球撞击 1 格厚灰墙不穿透；
  * 水平死循环自动扰动逃逸；
  * 蓝标连发与橙标 `×3` 分裂（含达到 200 球上限后的伤害溢出倍率转化）精确无误。
* **Code Review 重点**：Sub-stepping 步进边界、圆与多格交界角点碰撞法线是否出现鬼影反弹（Ghost Vertex）。

### Milestone 2：离屏 Canvas 2D 渲染器、皮肤与原创 WebAudio 引擎 + Web 试玩闭环
* **指令范围**：依据 `02_RENDERER_AUDIO_AND_VISUAL_SPEC.md`，实现 `src/game/render/`、`src/game/audio/`、`src/game/platform/WebAdapter.ts` 及 `src/app/` 基础试玩界面。
* **完成标志**：打开网页即可上手玩通 3 个内置示例关（包含齿轮挖洞关、汉字“干”关、双列框体关），支持鼠标/触摸平滑拖板、虚线折射瞄准、蓝/橙技能触发、`1x/2x/3x` 快进、竹节皮肤切换、以及清脆上升音阶音效与动态 BGM。
* **Code Review 重点**：静态砖块是否真正在离屏 Canvas 缓存（而非每帧循环画 2000 次 `fillRect`）；粒子对象池是否存在数组泄漏；音频在百球钻洞时是否不破音、不卡顿。

### Milestone 3：自动化关卡工具、难度评分器与 20+ 精选关卡库
* **指令范围**：依据 `03_LEVEL_TOOLING_AND_SCORING_SPEC.md`，实现 `src/game/levels/` 与 `src/studio/`，内置至少 20 关由浅入深的精选关卡（覆盖对称图腾、汉字、迷宫挖洞）。
* **完成标志**：可在 Web 端打开 Level Studio，上传图片或输入汉字一键生成关卡，点击“自动评分”可在 300ms 内输出 0~100 难度分与盲测挖洞率，并一键试玩。
* **Code Review 重点**：RLE 编解码无损性；Headless 模拟器是否真正与游戏物理共用同一套 `GameEngine`（禁止写两套物理代码）。

### Milestone 4：商业化预留接口、微信适配层规范与整体压测
* **指令范围**：依据 `04_WECHAT_ADAPTATION_AND_ROADMAP.md`，补全 `IPlatformAdapter` 的广告复活/技能补给/双倍结算流程（Web 端用可控调试弹窗模拟）、本地存档持久化、`WechatAdapter.stub.ts` 完整对接代码，以及残局防枯燥加速逻辑。
* **完成标志**：`npm run lint`（`tsc --noEmit`）零报错、`npm run build` 成功，300 球同屏性能监控稳定 60 FPS，所有 Step 2~4 扩展位接口清晰。

---

## 5. 四个 Milestone 交付状态与验收证据（截至 M4 收尾）

| Milestone | 交付内容 | 提交 | 验收证据 |
| :--- | :--- | :--- | :--- |
| M1 | `src/game/core/` 纯 TS 内核（8 源文件 2654 行）+ 8 个测试文件 | `8f1882a` | 56 例内核单测全绿；`src/game/core` 零宿主 API |
| M2 | `src/game/render/`（离屏分层 + 精灵烘焙 + 对象池）、`src/game/audio/`（程序化音效 + 动态 BGM）、`src/game/platform/WebAdapter.ts`、`src/app/` 试玩壳层 | `80e997b` | 23 例渲染单测；浏览器可玩闭环；构建产物 76KB |
| M3 | `src/game/levels/`（Schema / 三大生成器 / 难度评分器 / 20 关库）+ `src/studio/` Level Studio | `cee9b63` | 38 例关卡单测 + 11 例工作台单测；Studio 自动评分 34ms |
| M4 | 商业化闭环（复活 / 技能补给 / 皮肤商店 / 金币 / 解锁持久化）、`src/game/platform/WechatAdapter.stub.ts`、安全区与 Banner 预留 | 见 §6 交付清单 | 35 例平台单测 + 13 例商业化内核单测；`npm run lint` 零报错；`npm run build` 成功；满池压测平均 0.011ms/帧 |
| M5 | Step 2 微策略爆破：BOMB / PRISM / CORE 三种特殊砖 + 精准接球 Fever 暴走 + 渲染/音频/HUD 呈现 + Studio 新笔刷 | 见 §7 | 新增 44 例单测（总计 242 例）；`npm run test:bot` **17/20 + 最低破砖率 70.2%**，第 04/10/17/18/19/20 关与基线**逐帧一致** |
| M6 | 微信小游戏无 DOM 运行时与打包链路：`src/wechat/main.ts`（无 DOM 壳层）、`src/game/render/CanvasHudRenderer.ts`（Canvas 版 HUD + 弹窗）、`src/game/platform/CanvasHitTester.ts`（纯逻辑命中区）、`scripts/build-wechat.ts`（`npm run build:wechat`） | 见 §8 | 新增 38 例单测（总计 280 例）；`dist-wechat/game.js` 实测 **139.96KB**（上限 500KB）；产物零 `document.` / `window.` / `HTMLCanvasElement` / `localStorage` / `eval(` / `new Function(`；CI 新增「微信打包 + 产物纯净度复核」两步 |
| CP2 | Step 3 轻肉鸽「三选一」词条（6 种纯物理词条）+ 像素 Boss（护盾 / 阶段 / 血条）+ 旋转靶心动态阵型 + 3 个 Step3 演示关 + Web/微信双端 UI | 见 §9 | 新增 **40 例**单测（总计 **326 例**）；`npm run test:bot` **17/20 + 最低破砖率 70.2%**（与基线逐帧一致）；`npm run test:e2e` **7 条**全绿；`dist-wechat/game.js` **163.44KB** |
| CP3 | Step 4 UGC 分享竞速闭环：`src/game/levels/challengeCode.ts` + `challengeSession.ts`（纯 TS 分享码编解码）、Web `?challenge=` 启动解析、微信 `onShow query` 冷/热启动解析、结算弹窗「挑战成功 / 刷新纪录 / 分享战绩」+ `shareAppMessage` 转发卡片 | 见 §10 | 新增 **41 例**单测（总计 **367 例**）；`npm run test:e2e` **8 条**全绿；`npm run test:bot` **17/20 + 最低破砖率 70.2%**（与基线逐帧一致）；`dist-wechat/game.js` **171.60KB** |
| 评审修复轮 | 微信真机 query 对象形态 + 去 `URLSearchParams`、微信端旋转靶心整层重建、`rotateRegion` 顺时针修正、多格 Boss 判定、可破坏列表末尾移除保护、主动发起挑战入口 | 见 §11 | 新增 **17 例**单测（总计 **384 例**）；`npm run test:e2e` **9 条**全绿；`npm run test:bot` **17/20 + 最低破砖率 70.2%**（与基线逐帧一致）；`dist-wechat/game.js` **172.63KB**；产物内 `URLSearchParams` 命中 **0** |
| 微信真机平台优化轮 | iOS 音频 `interrupted` 状态恢复 + 音频打断结束监听、微信端 DPR 封顶 2×、静止帧跳帧省一次全屏 blit、触摸取消复位、窗口信息 API 回退、内存告警触发 GC、更新管理器自动应用 | 见 §12 | 新增 **22 例**单测（总计 **406 例**）；`npm run test:e2e` **9 条**全绿；`npm run test:bot` **17/20 + 最低破砖率 70.2%**（与基线逐帧一致）；`dist-wechat/game.js` **175.37KB** |
| 微信真机预检修复轮 | `game.json` 去掉空占位字段（`workers` / `openDataContext` / `subpackages`）+ 打包守门新增「空字符串路径字段」校验 + CI 独立复核 | 见 §13 | 新增 **12 例**单测（总计 **418 例**）；`npm run test:bot` **17/20 + 最低破砖率 70.2%**（与基线逐帧一致）；`dist-wechat/game.js` **175.37KB**（不变） |

### 5.1 已知文档口径差（提交前如实标注）

1. **同屏球数（统一口径）**：内核物理球池上限为 `MAX_PHYSICAL_BALLS = 200`，即**同屏 200 物理球上限**（§4 Milestone 4 完成标志里沿用的「300 球同屏」是早期规划值，未随内核实现上修）。球池满时**不会**无限刷球：技能溢出（多发 / 三分裂）与 PRISM 折射子球的溢出数量会**自动转为 2× / 3× 伤害倍率**（`OVERLOAD_DAMAGE_MULTIPLIER` / `OVERLOAD_DAMAGE_MULTIPLIER_HIGH`，持续 8 秒），而不是继续加球。压测（`npm run bench`）即取引擎可达上限 200。
2. **盲测难度参考点**：`03` 号文档字面取 45% / 12%，在 42×38 关卡规模与真实物理下不可达；已按实测标定为 28% / 5%（见 `03` 号文档 §6）。

### 5.2 M4 浏览器端未闭环项（如实说明）

失败复活（`GAME_LOST` → 「复活续关」按钮）与过关金币翻倍依赖球全部漏出底线；本次浏览器验证环境的 Agent Window 处于系统后台（`document.visibilityState = hidden`），`requestAnimationFrame` 被浏览器节流且引擎按规格自动暂停，无法稳定制造 `LOST` 态，故这两条链路的**浏览器端实测未完成**。其内核行为由 `src/game/core/__tests__/commercial.test.ts`（13 例）覆盖：复活仅在 `LOST` 可用、保留已碎砖块进度、补发 3 球、阶段回到 `PLAYING`、派发 `REVIVED` 事件；广告位与存档行为由 `src/game/platform/__tests__/`（35 例）覆盖。已在浏览器实测通过的部分：皮肤商店（价格 / 解锁 / 激励试用生效且不改存档选中项）、技能库存归零后仍可点击并经模拟广告补给 +2 次、金币徽标、关卡解锁 🔒 标记与拦截、旧存档迁移回收多余皮肤。

---

## 6. 自动化测试体系（2026-11-27 补齐）

本仓库在 M1~M4 之上补齐了「单元测试 + AI 通关回归 + 浏览器端到端 + CI」四层自动化守门人，全部命令本地可复现。

### 6.1 命令矩阵

| 命令 | 作用 | 当前结果 |
| :--- | :--- | :--- |
| `npm run lint` | `tsc -p tsconfig.core.json --noEmit && tsc --noEmit`（内核纯净 + 全量类型） | 零报错 |
| `npm test` | `node:test` 单元测试（core / render / audio / levels / platform / ai / studio / wechat） | **528 例全绿** |
| `npm run bench` | 满池物理压测（引擎球池上限 200 球） | 平均 0.007~0.011ms/帧 |
| `npm run test:bot` | 40 关 AI 无头通关回归（`scripts/test-levels-playthrough.ts`） | **新基线（2026-12-10）**：通关 ≥38/40 + 无 NaN/不可恢复 LOST + 全关破砖率 ≥70% + 单关 ≤300s → 实测 **40/40 通关、破砖率 100%**，**exit 0** |
| `npm run test:bot:ci` | 同 `test:bot`（保留别名，CI 与本地同一门禁） | 同上 |
| `npm run test:e2e` | Playwright 浏览器端到端（`tests/e2e/game.spec.ts`） | **11 条链路全绿** |
| `npm run test:all` | 上述六步串行执行（宽松档口径） | 全绿 |
| `npm run test:ai` | 仅机器人 AI 单元测试（`src/game/ai/__tests__/`） | 15 例全绿 |
| `npm run build` | Vite 生产构建 | 产物 JS **325.50KB**（gzip 85.66KB），低于 500KB 上限 |
| `npm run build:wechat` | 微信小游戏打包（单文件 IIFE + `game.json` / `project.config.json` / `README_WECHAT.md`） | `dist-wechat/game.js` **298.04KB**（仍在 150~300KB 目标区间内，接近上沿；增量来自 40 关关卡数据与新美术模块）；体积与禁用串守门全部通过，`game.json` 空字符串字段守门通过 |

### 6.2 分层结构

* **单元测试层**：`src/game/core/__tests__/`、`src/game/render/__tests__/`、`src/game/audio/__tests__/`、`src/game/levels/__tests__/`、`src/game/platform/__tests__/`、`src/studio/__tests__/`、`src/wechat/__tests__/`，共 418 例。
* **AI 通关回归层**：`src/game/ai/BotBrain.ts` 是**纯逻辑**接球 AI（走廊检测 + 目标选取 + 偏转反解 + 多球接球贪心），与 `GameEngine` 共用同一套物理；`scripts/test-levels-playthrough.ts` 用它驱动 20 个内置关卡，断言无 NaN、无 LOST 提前失败、每关破砖进度达标。
* **浏览器端到端层**：`playwright.config.ts` 自动拉起 Vite dev server（Chromium headless）；`tests/e2e/game.spec.ts` 覆盖启动健康度、输入链路、玩法链路、商业化链路、Level Studio、Step 2 状态探针、Step 3 三选一 / Boss、Step 4 好友挑战与「主动发起挑战」九条链路。
* **微信运行时层**：`src/wechat/__tests__/wechat_runtime.test.ts` 在纯 Node 里构造完整 `globalThis.wx` 伪宿主（画布 2D 上下文 / 触摸 / windowInfo / storage / 激励视频 / WebAudioContext / 启动 query / 内存告警 / 更新管理器），直接驱动微信入口跑 300+ 帧，验证启动发球、拖动控板、触发技能、点击 HUD 暂停·商店·结算复活、切后台自动暂停并挂起音频、好友挑战冷/热启动（**字符串与对象两种 query 形态**）与战绩分享、普通关主动发起挑战、Step 3 选关与旋转靶心整层重建，以及本轮新增的 **DPR 封顶 / 触摸取消复位 / 内存告警触发 GC / iOS 打断恢复 / 静止帧跳帧**。
* **CI 层**：`.github/workflows/ci.yml` 在 push/PR 上依次执行内核纯净度 grep、危险动态执行 grep、`lint`、`test`、`bench`、`test:bot`、安装 Chromium 后跑 `test:e2e`（失败上传截图与报告 Artifact）、`build` 并断言产物 JS < 500KB、`build:wechat` 并复核微信产物体积与禁用串。

### 6.3 E2E 测试探针（无作弊后门）

`src/app/e2eProbe.ts` 只在 URL 带 `?e2e=1` 时挂载 `window.__BF_TEST__`，提供只读状态快照（`phase` / `levelIndex` / `activeBallCount` / `remainingBreakable` / `paddleX` / `skills` / `coins` / `debugCounters` / `fever` / `rogue` / `boss` / `challenge`）与两个测试辅助（`forceLost()`、`leaveOneBrick()`）。正常访问不挂载任何探针，玩家的正式路径与作弊路径完全隔离；探针位于 `src/app/`，不污染 `src/game/core/` 的内核纯净红线。

### 6.4 AI 通关回归的验收口径（如实标注偏离）

原始需求为「20 关全部自动通关，单关虚拟时长 ≤ 240s」。实测结论（`scripts/test-levels-playthrough.ts`）：

1. **击砖速率受物理约束**：单球 0.1~0.8 块/秒，多球叠加最高 1~3 块/秒（受「挡板→砖→挡板」往返限制）；而后 10 关每关 1017~1447 块砖，240s 内通关需要持续 4~6 块/秒，**物理上不可达**（实测最快通关的一关也用了 471.5s）。
2. **收尾砖块被钢墙包围**：每关最后 5%~10% 的砖只露一角，需要擦边折射才能命中，直线路径启发式无法覆盖。
3. **加长预算并不能解决问题**：1800s 预算下第 19/20 关破砖率反而跌到 19.1%/10.7%（机器人长时间运行后会在残局腔室里打转），因此预算固定为 900s。

#### 2026-11-27 三项收尾排查结论（已修复并复测）

| 排查项 | 结论 | 修复与证据 |
| --- | --- | --- |
| ① 随机种子是否是主因 | **不是**。种子本来就固定（`mulberry32(0x9e3779b9 + index * 7919)` 注入 `GameEngine` 的 `rng`），同一关每次跑轨迹完全一致 | 真因是**球在 1 格宽通道里垂直死循环**：trace 显示破砖数停在 169 后 1100s 不再增长，球心恒在 `x=208`（col 11）、`y` 在 731~1071 之间往返 |
| ② 防死循环偏角扰动 | **已实现并有效** | 修复了「停滞计数从未递增」这个根因 bug（`framesSinceHit` 只归零不累加，导致停滞判定恒为 false、扰动与随机探索静默失效），并把扰动改成**间歇式**（1s 扰动 + 5s 冷却、偏移恒定不随剩余时间收缩）。效果：第 20 关 600s 破砖率 10.7% → 47.4%，900s → 84.9% |
| ③ 钢墙开口过窄死角 | **确有几何死角** | 新增 `LevelGenerators.openSealedPockets()`：把「四面被钢墙围死的空格子」朝最近可通行方向开凿一格钢墙（STEEL→NORMAL，**总砖量不减反增**），三个生成器出口统一调用。重新生成内置关卡后：第 19 关破砖 1017→1019、钢墙 231→229、死角 2→0，其余 19 关数据**字节级不变** |

补充结论：机器人出射角由**接触瞬间的挡板偏移**决定（`offset × 68°`），与 `setAimAngle` 无关 —— 早期实现里「随剩余时间收缩的偏移」会在球落地前把挡板拉回正中，导致球永远垂直弹回，这正是窄通道死循环的直接成因。

按产品侧 2026-11-27 的裁定，验收判据分「宽松（CI 默认）」与「严格」两档：

| 判据 | 宽松（默认，CI 使用） | 严格（`BF_BOT_REQUIRE_ALL_WON=1`） |
| --- | --- | --- |
| 单关虚拟时长上限 | 900s | 900s |
| 无 NaN | 必须 | 必须 |
| 无 `LOST` 终止 | 必须（漏球自动走「复活续关」通路 `engine.revive`） | 必须 |
| 每关破砖率 | ≥ 35%（`BF_BOT_MIN_PROGRESS`） | ≥ 35% |
| 通关关卡数 | ≥ 1（`BF_BOT_MIN_WON`） | 20/20 |

**当前实测（900s，策略 `auto`，2026-11-27 复跑）**：无 NaN、无 LOST 终止，**1/20 真通关**（第 16 关 516.5s，849/849 = 100%），破砖率 **51.0%~100%**（最低第 09 关 51.0%、第 12 关 53.8%、第 07 关 54.9%；第 18 关 99.5%、第 15 关 97.8%、第 14 关 96.1%）。修复前同一判据下最低破砖率仅 39.9%，第 20 关仅 10.7%。**严格 20/20 尚未达成**，原因是上面第 1、2 条的物理与关卡结构约束，不是判定链路问题（通关判定、复活续关判定均由同一套 `GameEngine` 驱动）。若必须达成 20/20，只有两条路：(a) 下调后 10 关砖量到 ≤500 块/关（会改动 M3 已验收交付物，需产品侧拍板）；(b) 引入多跳导航求解器（带反射路径搜索的规划器），工程量显著更大。

**机器人 AI 的关键改进**（均在 `src/game/ai/BotBrain.ts`，配套 12 条单元测试）：

1. **瞄准起点用「球真正离板位置」**：目标是 `(contactX, paddleTop - BALL_RADIUS)`，而不是挡板中心 —— 二者最大差 58px（≈3.6 格），用错会选到差 1~2 格的砖。
2. **视线扫描按「圆 vs AABB」判定**：物理碰撞半径 6.5px，扫描若按「球心取格」会漏掉擦边碰撞，选出物理上打不中的目标；改为 3×3 邻域扫描后，「击球→撞砖」命中率从 8/187 提升到 119/144。
3. **落点预测做侧墙反射模拟**：线性外推会把落点算偏，挡板跑错位置接不到球，是漏球的首要原因。
4. **漏球自动复活续关**：脚本复用游戏内同一条通路 `engine.revive(3)`，避免一次漏球就终止整关回归。
5. **残局缝隙瞄准**：目标砖只露一角时，瞄准角点外侧 2.5px 让球擦边命中。
6. **多球分工**：把直线可达的砖按夹角分区，不同球负责不同扇区，避免所有球抢同一块砖。
7. **防死循环偏角扰动**：连续若干秒没打碎新砖，就把挡板整体偏移一个固定距离，让球以 ±8° 的小角度出射并左右交替 —— 球在窄通道里横向漂移即可够到侧壁的砖（小角度是关键：大角度会被通道钢壁直接反射回垂直）。
8. **停滞期禁用「破口」策略**：破口策略会把球重新打进它刚钻出来的通道，改打直线可达的砖才能真正脱困。
9. **几何层兜底**：`LevelGenerators.openSealedPockets()` 在关卡生成阶段开凿被钢墙围死的死角（砖量不减反增），从源头消除「球进得去出不来」的几何陷阱。

#### 2026-11-27 「修正版 C+」收口（架构师拍板三项修复）

架构师在审阅 20 关地图与机器人日志后定位到三条真因并拍板修复（**不砍后 10 关千砖体量、不做多跳求解器**）：

| # | 拍板要求 | 实际修复 | 位置 |
| --- | --- | --- | --- |
| 1 | 修机器人脚本的伪随机数笔误 | `mulberry32` 里 `((t ^ (t >>> 14)) >>> 4294967296)` 是笔误 —— JS 位移按 32 位取模，`>>> 4294967296` 等价 `>>> 0`，返回 0~42.9 亿的整数，破坏了内核 `applyDeadlockEscape` 与停滞随机探索 → 改为 `((t ^ (t >>> 14)) >>> 0) / 4294967296` | `scripts/test-levels-playthrough.ts` |
| 2 | 消除 6~10 关三面钢墙死角 | 描边阶段新增「三面口袋保护」（某空格唯一非钢墙邻居不被描成钢墙）+ `openThreeSidedPockets`（倒 U 口袋侧向开口）+ `openBlockedBricks`（被钢墙挡住的翼尖砖开竖直通路）；**三项仅在图腾关生效**（误加到迷宫/binary 会把成段钢墙全开凿成砖，已修正并有单测守住） | `src/game/levels/LevelGenerators.ts` |
| 3 | 残局软追踪防吸墙 | `applySoftHoming` 探测目标方向上的 STEEL，命中则改沿切向微幅脱困（±maxDelta×0.4 ≈ 7.2°），两侧切向都被挡则本次不偏转 | `src/game/core/GameEngine.ts`、`src/game/core/constants.ts` |

修复后重新生成 20 关并重跑四维标定（策略 × 残局阈值 × 目标球群 × 瞄准权重）：**6~10 关的钢墙从「110 块 vs 218 块砖」变为「46~58 块 vs 284~382 块砖」，三面口袋与四面死角均为 0**。

**宽松档实测（300s 预算，20 关）**

| 指标 | 结果 |
| --- | --- |
| 通关 | **17/20**（01、02、03、04、05、08、10、11、12、13、14、15、16、17、18、19、20） |
| 最慢通关 | 300s（第 09 关附近的最难关） |
| 未通关 | 06（98.6%）、07（78.1%）、09（70.2%） |
| 死砖检查 | 三关 `computeReachable`（4 邻域）死砖数均为 **0** —— 剩余砖物理可达，只是需要两次以上折射才能命中 |
| NaN / 不可恢复 LOST | 0 / 0 |

**V1 验收基线（架构师 2026-11-28 正式拍板，结项）**：保留后 10 关千砖体量、不做多跳求解器，正式以「**17/20 通关 + 无 NaN/不可恢复 LOST + 全关破砖率 ≥ 70%**」作为 V1 自动化回归验收标准并锁定基线。

- `npm run test:bot` —— 正式门禁（`BF_BOT_MAX_SECONDS=300 BF_BOT_REQUIRE_ALL_WON=0 BF_BOT_MIN_PROGRESS=0.7 BF_BOT_MIN_WON=17`），当前 **exit 0（17/20，最低破砖率 70.2%）**。
- `npm run test:bot:ci` —— `test:bot` 的别名（CI 与本地同一套门禁，不再双跑）。
- CI 工作流只保留该门禁的一次运行（已去掉「宽松档 + 严格档双跑 + `continue-on-error`」冗余）。
- **破砖率门禁对全部 20 关生效**（含未通关关卡）—— 未通关的 06 / 07 / 09 三关同样必须打掉 ≥70% 的砖，防止「只打几块就停」的假性卡死回归。
- **06 / 07 / 09 三关列为人工回归项**：三关死砖数（4 邻域 `computeReachable`）均为 0，剩余砖物理可达，只是需要两次以上折射才能命中 —— 补齐需要多跳路径求解器，架构师已明确本轮不做。

**收口结论（架构师 2026-11-28 拍板，本轮结项）**

选定方案 ③「放宽判据至 17/20 通关 + 无 NaN/LOST + 全关破砖率 ≥70%，并把 06/07/09 列为人工回归项」；方案 ①（下调后 10 关砖量）与方案 ②（多跳折射路径求解器）均不采用 —— 前者会改动 M3 已验收的关卡数据，后者超出本轮范围。V1 自动化测试基线就此锁定。

### 6.5 内核纯净度红线（CI 强制）

`src/game/core/` 内禁止出现 `window`、`document`、`HTMLCanvasElement`、`AudioContext`、`requestAnimationFrame`、`React`、`navigator`、`localStorage`、`setTimeout`、`setInterval`、`fetch`、`OffscreenCanvas`、`wx.` 等宿主 API，由 `tsconfig.core.json`（仅 `lib: ES2022`）与 CI grep 双重钉死；全项目禁止 `eval(`、`new Function(`、`.innerHTML`、`.outerHTML`、`document.write`。


#### 2026-11-27 架构师拍板调整后的严格档实测结果（如实标注未达标）

架构师拍板三组调整并要求「恢复严格档：20 关全部 WON、单关 ≤ 240s」。实施后严格档实测 **12/20 关通关**，未达标；以下为可复核的实测数据与根因。

**已落盘的三组调整**

| 组 | 改动 | 文件 |
| --- | --- | --- |
| 关卡与可达性 | `computeReachable` 改严格 4 邻域（禁止对角斜穿穿 1 格缝）；新手关（1~5）关闭内部锯齿 `steelOutline`；迷宫关改用**少数成段连续钢墙隔断**（`steelLayout:'bands'`）替代随机散点撒 STEEL；重生成 `builtinLevelData.ts`（后 10 关仍保持 1048~1447 砖体量） | `src/game/levels/DifficultyScorer.ts`、`src/game/levels/LevelGenerators.ts`、`scripts/generate-builtin-levels.ts` |
| 玩法参数 | `SKILL_CHARGE_EVERY_BRICKS` 150→90、`ENDGAME_REMAINING_RATIO`→0.08、`ENDGAME_IDLE_SEC`→5、`ENDGAME_HOMING_DEG`→18 | `src/game/core/constants.ts` |
| 机器人策略 | `MAX_BALLS`→80；球进入砖区后主动 `useTripleSplit()` 形成球群；接球 AI 优先兜底低空球（**硬约束**，不再是可被瞄准权重压过的软权重）；默认恢复严格档 | `scripts/test-levels-playthrough.ts`、`src/game/ai/BotBrain.ts` |

**逐关打法标定表**（`src/game/levels/builtinLevelStrategies.ts`，由 `scripts/calibrate-level-strategies.ts` 离线标定生成：策略 × 残局阈值 × 目标球群 × 瞄准权重四维扫描）

**严格档实测（240s 虚拟时长，20 关）**

| 指标 | 结果 |
| --- | --- |
| 通关 | **12/20**（01、02、03、04、05、11、12、13、15、18、19、20） |
| 最慢通关 | 223.3s（第 19 关） |
| 最低破砖率 | 74.1%（第 09 关）；残局最差关卡停在 77.6%~99.3% |
| 未通关关卡 | 06（90.8%）、07（90.4%）、08（95.0%）、09（74.1%）、10（99.3%）、14（89.5%）、16（77.6%）、17（98.7%） |

**未达标根因（已实测确证，非调参问题）**

1. **球群会塌缩**：接球 AI 接不住大球群 → 大量球越过死亡线 → LOST → 复活只补 3~8 球 → 球群反复重建，存活球数常从 30+ 掉到 1，此时吞吐从 7.2 块/秒跌到 0.8 块/秒（千砖关需要 5 块/秒）。
2. **单次飞行连撞上限低**：球撞碎砖后必然反弹（`PhysicsEngine` 单次轴向反弹），实心砖阵里单趟最多连撞若干块。
3. **残局最后几块需要多跳折射**：被 STEEL 包住的凹角砖与 2 血砖，直线/单跳启发式覆盖不到；逐砖清场（sweep）+ 角外侧缝隙瞄准（`gapAimPointFor`）已覆盖其中一部分，仍不足以覆盖全部。
4. **机器人轨迹对参数高度敏感且非单调**（同一关不同球群规模结果可从 75% 跳到 26%），靠调参碰运气不可靠。

**口径分工（2026-11-27 修正版 C+ 阶段记录，已被 2026-11-28 拍板取代）**

- `npm run test:bot` —— **V1 拍板基线**（17/20 通关 + 无 NaN/LOST + 全关破砖率 ≥ 70%），当前 **exit 0**。
- CI 只跑该门禁一次（已去掉宽松档/严格档双跑与 `continue-on-error` 冗余）。

**当时列出的三个可选补救（2026-11-27）**

1. 下调后 10 关砖量（例如 ≤ 600 砖/关）—— 会改动 M3 已验收的关卡数据；
2. 为残局实现 2 跳及以上折射路径求解 —— 等价于「多跳求解器」；
3. 放宽判据至「17/20 通关 + 无 NaN/LOST」并接受 06/07/09 三关为人工回归项。

→ **2026-11-28 架构师拍板：选 ③**，① 与 ② 均不采用。

---

## 7. Milestone 5（Step 2 微策略爆破）交付说明（2026-11-28）

### 7.1 玩法机制

| 机制 | 触发 | 效果 | 内核位置 |
| :--- | :--- | :--- | :--- |
| **BOMB 炸弹砖** | 砖块被击碎 | 以爆点为中心的 **3×3 邻域冲击波**（`BOMB_BLAST_RADIUS = 1`），对范围内可破坏砖造成 `BOMB_BLAST_DAMAGE = 1` 点伤害；相邻 BOMB **连环引爆**（递归深度上限 `BOMB_CHAIN_MAX_DEPTH = 6`，杜绝无限递归）；**钢墙 STEEL 永不被爆破破坏** | `GameEngine.explodeBomb()` / `onSpecialBrickDestroyed()` |
| **PRISM 棱镜砖** | 砖块被击碎 | 按**入射方向**左右各偏 `PRISM_SPLIT_ANGLE_DEG = 16`° 分裂出 `PRISM_SPLIT_COUNT = 2` 颗折射子球；球池已满时溢出部分按既有规则转为伤害倍率（不无限刷爆球池） | `GameEngine.splitPrism()` |
| **CORE 核心砖** | 砖块被击碎 | 立即发放 `CORE_SKILL_CHARGE = 1` 次随机技能充能（`SKILL_GRANTED`），并给场上每颗球附加 `CORE_PIERCE_COUNT = 1` 次**有限**穿透力 | `GameEngine.grantCoreBonus()` |
| **精准接球 → Fever 暴走** | 挡板边缘命中（`\|PADDLE_HIT.offsetRatio\| ≥ PRECISE_CATCH_THRESHOLD = 0.65`）且为有效战斗回弹 | 累计 `FEVER_ENERGY_PER_CATCH = 10` 点能量（0~`FEVER_ENERGY_MAX = 100`）；满格自动进入 Fever 持续 `FEVER_DURATION_SEC = 6` 秒，期间伤害倍率 `FEVER_DAMAGE_MULTIPLIER = 2`（**只对已受损砖生效**，见 7.2）、连击计数翻倍 `FEVER_COMBO_BONUS = 2`；结束后能量清零重新积攒 | `GameEngine.onPaddleHit()` / `activateFever()` / `updateFever()` / `feverDamageMultiplier()` |

穿透语义（`PhysicsEngine.advanceThroughBrick()`）：**不反弹 + 沿速度方向一次性推出砖块**。若仍做 push-out，球每子步都会被推回砖外、净位移为 0 会卡死；若完全不推出，球会卡在砖内被反复判定命中（多血砖瞬间被打空）。钢墙永不参与穿透：撞 STEEL 正常反弹且**不消耗**穿透次数。

### 7.2 关键设计取舍：Fever 的「2× 伤害倍率」只对**已受损砖**生效

需求原文是「所有球附加穿透**或** 2× 伤害倍率」，二选一即可。本实现选 **2× 伤害倍率** 分支，但把作用范围限定在**已受损的砖**（`cell.hp < cell.maxHp`），因此内置 20 关（只有 1 血与 2 血砖）的**破碎时序与基线逐帧一致**，守住了 V1 回归红线。

四个候选方案的同种子 A/B 实测（`npm run test:bot`，第 18/19 关为千砖阵，第 20 关含大量 2 血砖）：

| 方案 | 通关数 | 第 18 关 | 第 19 关 | 第 20 关 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 基线 commit `15da5e5`（无 Step 2） | 17/20 | 141.4s / **100.0%** | 243s / **100.0%** | 166.3s / **100.0%** | 参照基准 |
| ① Fever = **全场无限穿透**（初版） | **15/20** | 300s / **14.1%** | 300s / **12.0%** | — | 🔴 击穿门禁 |
| ② Fever = **无条件 2× 伤害** | **13/20** | — | — | 68.8%（<70%）🔴 | 🔴 击穿门禁 |
| ③ Fever = **2× 伤害（只对已受损砖）+ 连击翻倍**（定稿） | **17/20** | 141.4s / **100.0%** | 243s / **100.0%** | 166.3s / **100.0%** | ✅ 与基线逐帧一致 |

**根因与代价（两条都不能省）**

* 方案 ①：第 18 / 19 关是 **100% 单血砖 + 149 道钢墙**的千砖阵。全场穿透彻底改写球的轨迹模型（球不再在砖面反弹，而是直穿整片砖阵后飞出底线），机器人的反弹型瞄准模型随之失效，破砖率从 100% 崩到 14.1% / 12.0%。
* 方案 ②：内置 20 关含 **6532 块 2 血砖**。无条件 2× 让 2 血砖「一击必碎」，**改变了破碎时机 → 改变轨迹**，实测第 20 关破砖率掉到 68.8%（门禁要求 ≥70%），通关数掉到 13/20。
* 方案 ③（定稿）：伤害结算改为 `damage = isDamaged ? max(技能溢出倍率, Fever倍率) : 技能溢出倍率`。于是 **1 血砖一击必碎（2× 与 1× 等价）、2 血砖仍需两击（时序不变）、3 血及以上砖第 2 击即碎（真实收益）**；再叠加**连击翻倍**（`FEVER_COMBO_BONUS = 2`，连击是纯表现层数值，不参与任何物理判定）补足「暴走感」，实测与基线逐帧一致。

> 由此新增 4 条**回归守卫单测**（`src/game/core/__tests__/step2_special_bricks.test.ts`）：Fever 对 1 血砖一击必碎 / 对 2 血砖仍需两击 / 对 3 血砖第 2 击即碎 / Fever 期间连击翻倍。任何后续改动若破坏其中任一条，`npm test` 立即失败。

### 7.3 视听与 UI

* `src/game/render/Canvas2DRenderer.ts`：预烘焙 BOMB / PRISM / CORE 矢量徽记（炸弹方框+引信 / 棱镜阶梯三角 / 核心方环+实心核，**全部用 `fillRect` 像素块拼装，零 `arc`、零路径**），并新增 Fever 球体贴图、拖尾光斑与 4 条边框光效贴图（渐变只沿厚度方向变化，按 8px 色带烘焙后拉伸到全长，避免分配大画布）。主循环保持零 `arc`、零临时渐变、零临时数组。
* `src/game/audio/ProceduralSFX.ts`：新增爆破音 / 棱镜和弦 / 核心充能音 / 精准接球音 / Fever 激活与结束音，全部走 `AudioLimiter`（新增 `bomb`/`prism`/`core`/`fever` 声部与冷却）。和弦类音色统一做成**单 voice 多振荡器**（1 次 `tryAcquire` ↔ 1 次 `release`），避免限流器计数漂移。
* `src/game/audio/AdaptiveBGM.ts`：新增 Layer 4（Fever 驱动层）+ Pad 低通切换（820Hz → 1650Hz），由 `setFever(active)` 淡入淡出。
* `src/app/HudController.ts` + `src/app/styles.css` + `index.html`：新增顶部栏下方的 **Fever 能量进度条**（玫红→橙渐变，激活时金色描边发光）与「FEVER 暴走中」提示。

### 7.4 关卡 Schema / 难度评分 / Level Studio

* `src/game/levels/LevelSchema.ts`：`STANDARD_PALETTE` 已预置 `M` = BOMB(hp1) / `L` = PRISM(hp1) / `K` = CORE(hp5)，三者 `colorIndex` 回退为 0；RLE 编码/解码对三种特殊砖**无损往返**（新增 `SPECIAL_BRICK_ROLES`、`isSpecialRole()`，并在 `validateDefinition()` 中校验特殊砖 `hp ≥ 1`）。
* `src/game/levels/DifficultyScorer.ts`：BOMB / PRISM / CORE 与普通砖同样计为**可破坏砖**，参与可达性 BFS 与静态/动态评分（行为本已正确，本次补注释固化口径）。
* `src/studio/studioModel.ts` + `StudioController.ts` + `studio.css`：画笔面板新增「炸弹 / 棱镜 / 核心」三支笔刷（`StudioTool` 扩为 7 值，`SPECIAL_BRICK_HP` 与 `STANDARD_PALETTE` 血量一致），绘制时带独立底色与徽记；新增「载入 Step 2 演示关」按钮（`src/game/levels/step2DemoLevel.ts`，42×38 确定性布局，含三种特殊砖）。
* **既有 20 关 `builtinLevelData` 字节级未改**：内置关卡只含 NORMAL / STEEL 两种砖（已用脚本核验：15167 块普通砖 + 6532 块 2 血砖 + 875 块钢墙，BOMB/PRISM/CORE 各 0 块），因此 Step 2 机制对 V1 回归**零干扰**。

### 7.5 新增事件与快照（向后兼容）

`GameEvent` 联合新增 6 个分支，既有成员一字未改：`BOMB_EXPLODED` / `PRISM_SPLIT` / `CORE_GRANTED` / `PRECISE_CATCH` / `FEVER_ACTIVATED` / `FEVER_ENDED`；新增只读快照 `FeverSnapshot{energy, maxEnergy, active, remainingSec, durationSec, damageMultiplier}`（`GameEngine.feverSnapshot`），Web HUD、e2e 探针与后续微信 Canvas HUD 共用同一份数据源。

### 7.6 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **44 例**（core 24 + levels 13 + studio 7） |
| 单测总计 | **242 例全绿**（基线 198 例） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit && tsc --noEmit`） |
| `npm run bench` | 满池 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.003ms、无 NaN |
| `npm run test:bot` | **17/20 通关 + 全关破砖率 ≥70%**（最低破砖率 70.2% @ 第 09 关；第 04/10/17/18/19/20 关与基线**逐帧一致**：280.9s / 241.9s / 136.1s / 141.4s / 243s / 166.3s 全 100%） |
| `npm run test:e2e` | 6 条链路全绿（新增 Step 2 状态探针链路） |
| `npm run build` | `index.html` 3.99KB / CSS 10.42KB(gzip 2.99KB) / JS 160.88KB(gzip 48.21KB) |

### 7.7 本轮踩坑记录（供后续复用）

1. **子步推进不是 `dt` 无关的**：`engine.update(dt)` 每次只推进一个 `FIXED_DT`，测 Fever 计时必须循环调用。
2. **自下而上的球会先撞到目标砖正下方那一格**：特殊砖测试必须把「正下方一格」留空，否则球永远打不到目标砖。
3. **静止的填充球会打碎棱镜**：`splitPrism()` 对零速度直接返回，测试里必须把填充球叠放到空位而不是棱镜格上。
4. **`toDefinition()` 会把维度夹到 `MIN_COLS=28` / `MIN_ROWS=24`**：10×8 的小网格导出会抛「格子数不足」，往返测试必须用 28×24。
5. **「Fever 加伤害」是最容易击穿 V1 回归红线的改动**：机器人对砖块破碎时机高度敏感，1 血砖无害但 **2 血砖的破碎时机一变、轨迹就变**（内置 20 关有 6532 块 2 血砖）。凡是要改「伤害结算」的玩法，必须用同种子跑 `npm run test:bot` 做 A/B 回归，并补「时序守卫」单测。
6. **`npm run test:bot | tail` 会掩盖失败退出码**：管道里 `tail` 的退出码会覆盖脚本退出码，回归门禁必须直接看脚本退出码或日志里的 `EXIT=` 行。

---

## 8. Milestone 6（微信小游戏无 DOM 运行时与打包链路）交付说明（2026-11-28）

### 8.1 交付物清单

| 文件 | 作用 |
| :--- | :--- |
| `src/wechat/main.ts` | 微信端**无 DOM 壳层**：画布装配、触摸输入、HUD/弹窗模型、商业化闭环、生命周期、帧循环；帧循环与触摸回调均可注入，便于 Node 直驱 |
| `src/game/render/CanvasHudRenderer.ts` | **Canvas 版 HUD**：顶部状态栏（关卡 / 剩余砖数 / 金币 / 暂停 / 倍速）、Fever 能量条、底部蓝/橙技能按钮（含余量角标）、READY_AIM 瞄准提示；另含暂停/选关、通关结算（含翻倍激励）、失败复活、皮肤商店四类弹窗 |
| `src/game/platform/CanvasHitTester.ts` | **纯逻辑命中区**：720×1280 逻辑坐标下计算 HUD 与弹窗按钮热区，区分「UI 点击消费」与「战场拖动瞄准/控板」，并校验热区互不重叠、不落入右上角胶囊区与底部 Banner 禁区 |
| `scripts/build-wechat.ts` | 微信打包脚本（`npm run build:wechat`）：产出 `dist-wechat/`（`game.js` 单文件 IIFE + `game.json` + `project.config.json` + `README_WECHAT.md`），内置**体积 + 禁用串守门** |
| `src/wechat/__tests__/wechat_runtime.test.ts` | 伪 `globalThis.wx` 宿主下的微信运行时单测（15 例） |

### 8.2 关键设计与取舍

1. **HUD 与弹窗全部走 Canvas**：微信小游戏没有 DOM / CSS，Web 端的 `index.html` + `HudController` + `InputController` 在微信端一律不可引入，因此另写一套 `CanvasHudRenderer`（纯 `fillRect` + `fillText`，**零 `arc` / 零渐变 / 零路径**，与渲染层「主循环零 arc」铁律一致）。
2. **不改动 `Canvas2DRenderer`**：微信端 `wx.createCanvas()` 第一次调用是屏幕主画布、第二次是逻辑画布。逻辑画布交给 `renderer.init(logicCanvas, 720, 1280, 1)` 复用既有渲染器，每帧把逻辑画布整体 blit 到主画布（等比 contain，`scale = min(w/720, h/1280)`）。代价是每帧一次全屏缩放 blit，换来的是渲染层零改动、微信/Web 双端行为一致。
3. **命中区与渲染分离**：`CanvasHitTester` 只算矩形，不碰渲染；`CanvasHudRenderer` 只画，不算命中。弹窗打开时 `setOverlay()` 屏蔽全部 HUD（模态语义，避免误触技能按钮）。
4. **Banner 可见时底部按钮整体上移**：`safeAreaTop` 逐档下移顶部条；Banner 可见时技能按钮中心 y 被夹到 `interactiveBottom - 52`，保证热区底边不落进 Banner 禁区（微信「防诱导点击」红线）。
5. **触摸 API 与 `WechatApi` 解耦**：`wx.onTouchStart/onTouchMove/onTouchEnd` 单独定义为 `WechatTouchApi`，不并入 `WechatApi`——否则既有平台单测里的 `const api: WechatApi = {...}` 替身会编译失败。
6. **切后台三重处理**：`wx.onHide` / `wx.onAudioInterruptionBegin` → 暂停物理 + `audio.setPaused(true)` + `audio.setBackground(true)`（挂起 WebAudio），回前台由玩家点击继续。
7. **音频上下文来自宿主**：`WechatAdapter.createAudioContext()` 包装 `wx.createWebAudioContext()`，注入 `WebAudioEngine` 的 `contextFactory`，不触碰浏览器全局 `AudioContext`。

### 8.3 打包守门（`npm run build:wechat`）

| 检查项 | 阈值 / 规则 | 实测 |
| :--- | :--- | :--- |
| `game.js` 体积 | < 500KB（目标 150KB~300KB） | **139.96KB**（未压缩 IIFE；低于 150KB 目标下限，但远低于硬上限） |
| `document.` | 禁止出现 | 未命中 |
| `HTMLCanvasElement` | 禁止出现 | 未命中 |
| `localStorage` | 禁止出现 | 未命中 |
| `eval(` | 禁止出现 | 未命中 |
| `new Function(` | 禁止出现 | 未命中 |
| `window.` | 禁止出现（额外加严） | 未命中 |

> 为此把 `src/game/render/Canvas2DRenderer.ts` 里 `this.mainCanvas as HTMLCanvasElement` 改成了结构化断言 `as unknown as { width: number; height: number }`：TypeScript 类型断言编译后本就会消失，但保留字面量会让产物纯净度检查形同虚设。

### 8.4 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **38 例**（platform 命中区 13 + render Canvas HUD 10 + wechat 运行时 15） |
| 单测总计 | **280 例全绿**（M5 收尾时为 242 例） |
| `npm run lint` | 零报错 |
| `npm run test:bot` | 17/20 通关 + 最低破砖率 70.2%（M5 收尾时同口径，未退化） |
| `npm run build:wechat` | 守门全过；`dist-wechat/game.js` 139.96KB |

### 8.5 本轮踩坑记录（供后续复用）

1. **`setBannerVisible` 自递归**：外壳 `setBannerVisible()` → 适配器广播 `onBannerVisibilityChange` → 外壳回调再调 `setBannerVisible()`，直接栈溢出。修法是拆成「对外广播」与「内部重建布局」两段，回调只走后者。
2. **伪宿主必须补齐音源节点**：`createOscillator()` / `createBufferSource()` 只返回 `connect/disconnect` 会在第一次发声时抛 `osc.start is not a function`。伪 AudioContext 至少要实现 `start/stop/onended` 与 `createBuffer`。
3. **`READY_AIM` 阶段没有「暂停」语义**：`GameEngine.pause()` 在未发球时不会把阶段切成 `PAUSED`。测试「暂停面板」与「音频打断」必须先发球进入 `PLAYING`。
4. **皮肤商店的行序以 `SKIN_CATALOG` 为准**：`capsule_blue`（默认已装备）→ `bamboo_green`（可试用）→ `minimal_white`，第 2 行命中的是 `shop.bamboo_green.trial`。

---

## 9. Milestone 7 / Step 3（轻肉鸽三选一 + 像素 Boss + 动态阵型）交付说明（2026-11-28）

### 9.1 玩法机制

| 机制 | 触发条件 | 效果 |
| :--- | :--- | :--- |
| 三选一词条（关卡 `mechanics.roguePoolId` 非空时启用） | 击碎进度达 35% / 70%，或击碎带 `dropTag: 'buff_3choose1'` 的砖 | 引擎进入 `ROGUE_CHOICE` 阶段（物理天然暂停），弹出 3 张词条卡片；选择后立即生效并恢复战斗 |
| 穿透强化（`PIERCE_PLUS`，3 层） | 词条生效后每次击碎砖块 | 场上所有球 `pierceCount += 1` |
| 疾风弹速（`BALL_SPEED_UP`，3 层） | 词条生效时按比例缩放场上球速；新生成球额外乘 `ballSpeedMultiplier()` | 球速逐层 +6%，撞击更密集 |
| 加宽挡板（`PADDLE_WIDE`，3 层） | 词条生效时 | 挡板宽度每层 +14px，上限 168px |
| 精准充能（`PRECISE_CHARGE_FAST`，2 层） | 词条生效后的精准接球 | Fever 能量增量 ×(1 + 0.5×层数) |
| 爆破扩张（`BLAST_RADIUS_UP`，1 层） | 词条生效后的炸弹冲击波 | 爆炸半径 1 → 2（5×5） |
| 先手连发（`EXTRA_START_BALLS`，2 层） | 词条生效时 / 开局发球时 | 每层额外多发 2 颗球（左右各偏 8°） |
| 像素 Boss（`mechanics.bossMode` 或网格存在 `dropTag: 'boss_core'` 的砖） | 战斗中 | 护盾（本体血量 30%）优先承担 `ceil(damage×0.5)`；本体血量按 3 阶段推进；击碎后派发 `BOSS_DEFEATED` |
| 旋转靶心（`mechanics.rotationSpeedDegPerSec`） | 战斗中每累计 90° | 目标区域整体顺时针旋转 90°，渲染层按 `consumeBrickLayoutDirty()` 整层重建 |

### 9.2 关键设计与取舍

1. **默认关闭，既有 20 关零干扰**：只有显式配置 `mechanics.roguePoolId` 的关卡才启用词条系统；`BUILTIN_LEVELS` 未配置任何 `mechanics`，因此 `npm run test:bot` 与 V1 基线**逐帧一致**（第 04/10/17/18/19/20 关耗时与破砖率完全相同）。
2. **词条只改物理参数，不改判定结构**：所有效果都落成「乘性系数 / 加法常量 / 开关」，不引入新的碰撞分支，避免轨迹模型被破坏（Step 2 的 Fever 教训：任何改变破碎时序的改动都可能让机器人回归退化）。
3. **三选一用独立 `GamePhase` 而非事件暂停**：`ROGUE_CHOICE` 阶段让 `update()` 的 `if (this.phase !== 'PLAYING') return;` 自然冻结物理，不额外维护暂停标志位，也不会与 `PAUSED`（用户暂停）语义混淆。
4. **词条抽取零每帧分配**：`RogueSystem` 用复用缓冲 + `version()` 脏计数，GameEngine 据此缓存 `rogueSnapshot`，主循环不重建快照。
5. **Boss 护盾在物理层结算**：护盾吸收量由 `PhysicsWorld.bossShieldAbsorb?()` 提供，物理层用 `damage - absorbed` 扣血，保证 `grid.hp` 与 Boss 血条**始终一致**，不会出现「血条与实际砖块血量对不上」。
6. **旋转用格子置换而非物理位移**：`BrickGrid.rotateRegion()` 搬运 `BrickCell` 对象引用做 90° 置换，`hp / role / dropTag` 随砖块移动；确定性、无额外 GC，渲染层按脏标记整层重建（`mainThreadArcCalls` 仍为 0）。
7. **演示关不进 `BUILTIN_LEVELS`**：Step 3 的 3 个演示关（轻肉鸽试炼 / 像素核心 / 旋转靶心）作为**可选挑战关**挂在内置 20 关之后，不改原关卡编号、不参与解锁进度、不影响 `test:bot`。

### 9.3 交付物清单

| 类别 | 文件 |
| :--- | :--- |
| 内核 | `src/game/core/RogueSystem.ts`（新）、`src/game/core/GameEngine.ts`、`src/game/core/BrickGrid.ts`、`src/game/core/PhysicsEngine.ts`、`src/game/core/types.ts`、`src/game/core/constants.ts` |
| 关卡 | `src/game/levels/step3Levels.ts`（新）、`src/game/levels/LevelSchema.ts`（`toRuntimeConfig` 映射 mechanics） |
| 渲染 / HUD | `src/game/render/IRenderer.ts`（快照加 `boss` / `rogue`）、`src/game/render/CanvasHudRenderer.ts`（Boss 血条 + 三选一卡片）、`src/game/platform/CanvasHitTester.ts`（`rogue.card.N` 命中区）、`src/app/HudController.ts`、`src/app/styles.css`、`index.html` |
| 音频 | `src/game/audio/ProceduralSFX.ts`（5 个新音色）、`AudioLimiter.ts`、`IAudioEngine.ts`、`WebAudioEngine.ts` |
| 外壳 | `src/app/main.ts`（Web 选关 + 三选一）、`src/wechat/main.ts`（微信三选一 + Step3 关）、`src/app/e2eProbe.ts`（只读状态 + `triggerRogueChoice()` 钩子）、`src/studio/StudioController.ts`（载入 Step3 演示关） |
| 测试 | `src/game/core/__tests__/step3_rogue_boss.test.ts`（19 例）、`src/game/levels/__tests__/step3_levels.test.ts`（7 例）、`src/game/platform/__tests__/canvas_hit_tester.test.ts`（+6 例）、`src/game/render/__tests__/canvas_hud_renderer.test.ts`（+5 例）、`src/wechat/__tests__/wechat_runtime.test.ts`（+3 例）、`tests/e2e/game.spec.ts`（+1 条链路） |

### 9.4 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **40 例**（core 19 + levels 7 + platform 6 + render 5 + wechat 3） |
| 单测总计 | **326 例全绿**（CP1 收尾时为 286 例） |
| E2E | **7 条全绿**（新增第 7 条「Step3 链路：选到轻肉鸽关卡 → 三选一面板出现 → 选词条生效；Boss 关血条可见」） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit` + `tsc --noEmit`） |
| `npm run bench` | 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.003ms、无 NaN |
| `npm run test:bot` | **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与基线逐帧一致 |
| `npm run build` | index.html 4.79KB / CSS 12.02KB（gzip 3.30KB）/ JS 180.15KB（gzip 53.15KB） |
| `npm run build:wechat` | `dist-wechat/game.js` **163.44KB**，6 条禁用串全部未命中 |
| 内核纯净度 | `src/game/core/` 禁用词命中 **0** |

### 9.5 本轮踩坑记录（供后续复用）

1. **`getStep3Level()` 越界语义要写进实现**：文档写「越界回退第 0 关」，实现却夹到末位，单测直接暴露。统一按 `getBuiltinLevel()` 的约定：越界（含负数）回退第 0 关。
2. **Boss「无此关」与「已击败」要能区分**：快照用 `maxHp === 0` 表示本关没有 Boss，`active === false` 表示有 Boss 但已被击败。探针层据此把 `maxHp === 0` 转成 `null`，避免 E2E 误判。
3. **掉落标签必须走 `cells` 路径**：`LevelSchema.toRuntimeConfig()` 走 cells 路径保留 `dropTag`；直接用 `BrickGrid.decodeRLE()` 会**丢弃** `dropTag`（RLE 协议本身不编码它）。Level Studio 载入 Step3 演示关时踩过这个坑。
4. **击碎掉落砖会先把 `dropTag` 留在空位上**：`BrickGrid.damage()` 摧毁时只改 `role` / `hp`，不清 `dropTag`——这正是「击碎后仍能读到标签触发三选一」的实现基础。
5. **三选一只在 `PLAYING` 阶段弹出**：E2E 里必须先发球再触发，否则 `update()` 提前返回，面板不出现。

---

## 10. Milestone 8 / Step 4（UGC 分享竞速闭环）交付说明（2026-11-28）

### 10.1 玩法与链路

| 环节 | 入口 | 说明 |
| :--- | :--- | :--- |
| 分享码生成 | 结算弹窗「分享战绩」 | 生成带**发起者用时**的紧凑分享码（内置关 ≈20 字符；自定义关随码携带整张网格），并通过 `IPlatformAdapter.shareAppMessage({ title, query })` 生成带《碎砖大裂变》品牌词 + 关卡名 + 用时的转发卡片 |
| Web 端接收 | 启动参数 `?challenge=<code>`（兼容 `?c=`） | 解析成功 → 直接载入挑战关卡并弹出「好友挑战」提示；**分享码非法时静默忽略**，仍然正常进入第 1 关（一条坏链接不能把游戏卡死） |
| 微信端接收 | 冷启动 `wx.getLaunchOptionsSync().query` + 热启动 `wx.onShow` 带回的 `query` | 两条入口都走同一套解析；`WechatAdapter.getLaunchQuery()` / `onShowQuery(cb)` 负责透传，微信壳层负责载入 |
| 同图竞速 | 结算弹窗 | 以 `referenceTimeSec`（发起者用时）对比本局用时：≤ 参考用时 → 「挑战成功！」；更快 → 额外标「刷新纪录 🏆」；否则提示「还差 X 秒」 |
| 战绩记录 | `PlayerSaveData.bestTimesSec` | 挑战局成绩记在**挑战关 ID**（`challenge-<短ID>`）下，**不影响内置 20 关的解锁进度** |

### 10.2 关键设计与取舍

1. **分享码分「内置关」与「自定义关」两种载荷**：内置关只传关卡序号（约 20 字符），远低于微信 `query` 长度上限；自定义关双方本地都没有这张图，必须随码传网格，故用「符号表 + 游程」压缩（`role<<5|hp5bit` + 掉落标签 + 每条游程 2 字节）。编解码模块**不引用内置关卡表**，避免把 20 关静态数据打进分享链路。
2. **自写 base64url + CRC32，不引入任何依赖**：分享码是纯 ASCII 的 `A-Za-z0-9-_`（无 padding），可直接放进 URL 与微信 `query`；CRC32 兜住任何一位被篡改或截断的码 —— 解码端一律返回 `null`，**绝不抛异常**。
3. **畸形 / 截断码容错是硬要求**：空串、非法 base64 字符、魔数错、版本不符、长度不符、CRC 不符、游程长度为 0、符号下标越界、填充不足 —— 全部静默判为「无效码」。
4. **挑战局与内置关的进度解耦**：`challengeSession` 独立于 `levelIndex` / `playingCustom`，挑战局不触发 `unlockNextLevel`；切关、载入 Step3 演示关、载入 Studio 自定义关都会清空挑战会话。
5. **Web 端分享必须非阻塞**：`WebAdapter.shareAppMessage` 在 `navigator.share` 不可用时把挑战链接写入剪贴板；Web 壳层再在弹窗里展示一次完整链接与分享码，保证任何环境（含无剪贴板权限）玩家都能手动复制。
6. **微信端复用既有分享通道**：`WechatAdapter.shareAppMessage` 已实现（带默认品牌文案），挑战码直接作为 `query` 透传；壳层只在结算时追加一个「分享战绩」动作，弹窗动作数仍受 3 个上限约束（挑战局不显示「下一关」）。

### 10.3 交付物清单

| 类别 | 文件 |
| :--- | :--- |
| 编解码 | `src/game/levels/challengeCode.ts`（新）、`src/game/levels/challengeSession.ts`（新） |
| Web 端 | `src/app/main.ts`（`applyLaunchChallenge` / `loadChallengeSession` / `currentShareCode` / `shareChallengeResult` / 结算弹窗改造）、`src/app/e2eProbe.ts`（`challenge` 只读状态） |
| 微信端 | `src/game/platform/WechatAdapter.stub.ts`（`getLaunchOptionsSync?` / `getLaunchQuery()` / `onShowQuery(cb)` / `onShow` 透传 query）、`src/wechat/main.ts`（冷/热启动解析 + 挑战结算 + `currentChallengeInfo`） |
| 测试 | `src/game/levels/__tests__/challenge_code.test.ts`（22 例）、`src/game/levels/__tests__/challenge_session.test.ts`（11 例）、`src/game/platform/__tests__/wechat_adapter.test.ts`（+5 例）、`src/wechat/__tests__/wechat_runtime.test.ts`（+3 例）、`tests/e2e/game.spec.ts`（+1 条链路） |

### 10.4 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **41 例**（levels 33 + platform 5 + wechat 3） |
| 单测总计 | **367 例全绿**（CP2 收尾时为 326 例） |
| E2E | **8 条全绿**（新增第 8 条「挑战链路：`?challenge=` 直接进入好友挑战局 → 结算可分享战绩」） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit` + `tsc --noEmit`） |
| `npm run bench` | 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.021ms、无 NaN |
| `npm run test:bot` | **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与 V1 基线逐帧一致 |
| `npm run build` | index.html 4.79KB / CSS 12.02KB（gzip 3.30KB）/ JS 188.47KB（gzip 56.06KB） |
| `npm run build:wechat` | `dist-wechat/game.js` **171.60KB**，6 条禁用串全部未命中 |
| 内核纯净度 | `src/game/core/` 禁用词命中 **0** |

### 10.5 本轮踩坑记录（供后续复用）

1. **「刷新纪录」必须在写最佳成绩之前判定**：结算逻辑若先 `recordBestTime()` 再比较，读到的就是自己刚写的成绩，「刷新纪录」永远判不出来。Web 与微信两端都改成「先取旧最佳 → 再算结论 → 最后写成绩」。
2. **钢墙血量要用哨兵值**：分享码里 STEEL 的血量写 0（0 字节可省），解码时还原成 9999；直接按 5 bit 夹取会得到 31，与引擎的 9999 不一致。
3. **TS 循环内的类型收窄**：`assert.ok(payload)` 不会让 TS 收窄出非空类型，循环里再用 `arr[i]!` 会触发 **TS7022**；改用 `if (!payload) throw new Error(...)` 显式收窄 + 给元素加类型注解即可。
4. **微信 `onShow` 回调签名扩展会波及测试替身**：`WechatApi.onShow` 从 `() => void` 变成 `(res) => void` 后，适配器单测与运行时单测里的假宿主都必须同步改类型，否则编译期就红。
5. **`getLaunchOptionsSync` 可能不存在**：老基础库 / 模拟器没有该 API，调用方必须容错（`getLaunchQuery()` 内部 try/catch，异常与缺失都按「无挑战码」处理）。

---

## 11. 代码评审修复轮交付说明（2026-11-29）

### 11.1 交付内容

本轮针对 CP1~CP3 交付后的代码评审结论，**一次性修复 5 组问题**并补齐回归单测：

| 编号 | 问题 | 修复位置 |
| :--- | :--- | :--- |
| P0-1a | 微信真机 `getLaunchOptionsSync().query` / `onShow(res).query` 通常是**对象**而非字符串，原实现只认字符串 → 挑战码冷/热启动静默失效 | `src/game/platform/WechatAdapter.stub.ts`：新增 `WechatLaunchQuery` 类型与 `normalizeWechatQuery()`，`onShow` / `getLaunchQuery()` 统一规整为查询串 |
| P0-1b | `extractChallengeCode()` 依赖全局 `new URLSearchParams(...)`，微信部分基础库没有该全局 → try/catch 静默返回 null | `src/game/levels/challengeCode.ts`：改为纯 TS 手写 `parseQueryPairs()` / `decodeQueryComponent()`，并支持 `string \| Record<string, unknown>` |
| P0-2 | 微信端 `renderFrame` 写死 `fullRebuildBricks: false` → 旋转靶心搬砖后画面不更新 | `src/wechat/main.ts`：改用 `e.consumeBrickLayoutDirty()`，与 Web 端对齐 |
| P0-3 | `BrickGrid.rotateRegion()` 的搬运索引写成了上下翻转，不是顺时针 90° | `src/game/core/BrickGrid.ts`：改为 `scratch[(size - 1 - c) * size + r]`（旧 (r,c) → 新 (c, size-1-r)） |
| P1-4a | Web `currentShareCode()` 在非自定义关直接 `return null`（死代码）→ 内置关 / Step 3 关无法生成挑战码 | `src/app/main.ts`：按「挑战局 / Studio 自定义 / Step 3 / 内置关」四条路径分别导出 |
| P1-4b | 玩家必须先收到别人链接才能发起挑战 | Web 与微信通关弹窗新增首个动作「生成挑战码」（微信端按钮数保持 ≤3，排版不溢出） |
| P1-5a | 微信端暂停面板 / 选关面板不认 Step 3 挑战关 | `src/wechat/main.ts`：新增 `totalLevelCount()` / `currentLevelName()`，选关总关数 = 20 内置 + 3 个 Step 3 |
| P1-5b | `GameEngine.onBrickDamaged()` 见到「任意一格 Boss 被摧毁」就判定击败，不兼容多格 Boss | `src/game/core/GameEngine.ts`：改为 `destroyed && this.currentBossHp() <= 0` |
| P1-5c | `BrickGrid.removeDestructible()` 移除列表末尾元素时会把自身写回 slot → 已摧毁的砖残留在可破坏列表里 | `src/game/core/BrickGrid.ts`：增加 `last !== flatIndex` 保护 |

### 11.2 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **17 例**（core 2 + levels 2 + platform 5 + wechat 6 + e2e 1 + 既有文件补强 1） |
| 单测总计 | **384 例全绿**（修复前 367 例） |
| E2E | **9 条全绿**（新增第 9 条「主动发起挑战：普通关通关后可直接生成挑战码并转发」） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit` + `tsc --noEmit`） |
| `npm run bench` | 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.008ms、无 NaN |
| `npm run test:bot` | **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与 V1 基线逐帧一致 |
| `npm run build` | index.html 4.79KB / CSS 12.02KB（gzip 3.30KB）/ JS 189.10KB（gzip 56.25KB） |
| `npm run build:wechat` | `dist-wechat/game.js` **172.63KB**，6 条禁用串全部未命中，`URLSearchParams` 命中 **0** |
| 内核纯净度 | `src/game/core/` 禁用词命中 **0** |

### 11.3 本轮踩坑记录

1. **「修复前后的行为差异」必须用单测钉死**：本轮把 `rotateRegion` 与 `removeDestructible` 两处修复**临时回退**后重跑单测，确认新增的两条用例分别失败（`旋转靶心：顺时针 90° 精确搬移四角的砖块`、`销毁最后一块可破坏砖后可破坏列表不留残渣`），再恢复修复 → 证明用例真的能捕获旧缺陷，而不是恒真断言。
2. **旋转方向的断言要按「旧格 → 新格」写**：顺时针 90° 的映射是「旧 (r,c) → 新 (c, size-1-r)」，四角对应 (18,2)→(23,2)、(23,2)→(23,7)、(23,7)→(18,7)、(18,7)→(18,2)；第一次写反了目标格导致误判「实现有 bug」。
3. **适配器只做透传，「是否挑战局」由上层判定**：`normalizeWechatQuery({ from: 'friend' })` 会得到 `'from=friend'` 并照常投递给订阅者，是否含挑战码交给 `extractChallengeCode()` 判断；对象字段值非字符串时直接忽略。

---

## 12. 微信真机平台优化轮交付说明（2026-11-29）

### 12.1 交付内容

本轮对照《微信小游戏适配与性能优化》手册的「内存管理 / 音视频 / 功耗 / 版本更新」四类建议，对微信端运行时做平台级加固；**全部新增宿主能力一律按可选 API 接入**，老基础库与测试伪宿主缺失时静默降级，不影响 Web 端与既有 20 关回归。

| 编号 | 真机问题 | 修复位置与做法 |
| :--- | :--- | :--- |
| A-1 | iOS 17.5+ / 微信 WebAudio 被打断后 `AudioContext.state` 是**非标准态 `'interrupted'`**，原实现只判 `'suspended'` → 回前台后永久静音 | `src/game/audio/WebAudioEngine.ts`：新增 `isResumable(ctx)`，口径放宽为「既非 `running` 也非 `closed` 即需恢复」；`unlock()` 与 `setBackground(false)` 统一走该判定 |
| A-2 | 缺少「音频打断结束」回调 → 打断恢复后没有恢复音量的时机点 | `src/game/platform/WechatAdapter.stub.ts`：新增可选 `onAudioInterruptionEnd` / `offAudioInterruptionEnd`，回调时广播生命周期 `'show'`（**物理仍保持暂停**，由外壳决定何时恢复）；`dispose()` 补齐反注册 |
| B-1 | 3× 屏按 3 倍渲染，填充率是 2× 屏的 2.25 倍 → 真机发热与掉帧 | `src/game/render/Canvas2DRenderer.ts`：`MAX_DPR` 由模块私有改为导出常量；`src/wechat/main.ts` 构造与 `start()` 两处统一 `this.dpr = Math.min(MAX_DPR, metrics.dpr > 0 ? metrics.dpr : 1)` |
| B-2 | 静止态（READY_AIM / PAUSED / ROGUE_CHOICE）每帧仍走一次全屏 `clearRect + drawImage` 缩放 blit → 无谓耗电 | `src/wechat/main.ts`：新增 `renderFrameIfNeeded()` + `isStaticScene()`，静止帧跳过呈现（**从动到静补画最后一帧、从静到动必重画**）；判定依据为阶段、弹窗/商店/三选一面板、活跃粒子数、震屏余量、瞄准角变化与挡板是否还在滑动 |
| C-1 | 来电 / 系统手势条 / 消息横幅会取消触摸，未处理则 `dragging` 卡死、后续移动不再控板 | `src/wechat/main.ts`：`WechatTouchApi` 新增可选 `onTouchCancel` / `offTouchCancel`；回调只复位 `this.dragging = false`，**不发球** |
| C-2 | 老基础库没有 `wx.getWindowInfo()` → 窗口信息取不到 | `src/game/platform/WechatAdapter.stub.ts`：`getWindowInfo` 改为可选，新增 `getSystemInfoSync` 回退；两者皆缺时返回保守默认值 `{ 375×667, dpr 1, 安全区 0 }`，不抛异常 |
| C-3 | 收到系统内存告警不回收 → 低端机被系统杀进程 | `src/game/platform/WechatAdapter.stub.ts`：新增可选 `onMemoryWarning` / `offMemoryWarning` / `triggerGC`，告警时先 `triggerGC()` 再通知订阅者；`src/wechat/main.ts` 订阅后调用 `releaseMemory()`（触发 GC + 清空脏砖 + 释放瞄准快照 + 强制补画一帧），切关（`afterLevelReload()`）同样触发一次 |
| C-4 | 宿主推送新版本后玩家仍在跑旧包 | `src/game/platform/WechatAdapter.stub.ts`：新增可选 `getUpdateManager()`，在 `onUpdateReady` 时调用 `applyUpdate()`（`onUpdateFailed` 忽略） |

### 12.2 关键设计与取舍

1. **渲染层契约零破坏**：本轮**没有**改动 `Canvas2DRenderer` 的绘制顺序与离屏砖层缓存机制，只**新增**两个只读 getter（`getActiveParticleCount()` / `hasActiveShake()`）与一个导出常量 `MAX_DPR`；所有调试计数（`frameCount` / `brickLayerBlits` / `dirtyCellRepaints` / `brickLayerRebuilds` / `mainThreadArcCalls`）保持原样可读。
2. **跳帧而不是降画**：静止帧跳过的是「呈现」这一步（省一次全屏缩放 blit），引擎与渲染器的状态推进照常；一旦任何可见元素变化（粒子、震屏、瞄准角、弹窗）就立刻恢复绘制。
3. **音频恢复口径放宽而非新增状态机**：`interrupted` 不是 WebAudio 标准态，判定写成「非 running 且非 closed」比枚举更稳，也兼容未来微信新增的中间态。
4. **新增宿主能力一律可选**：所有 `wx.*` 新 API 都以可选成员接入，缺失时走降级分支；测试伪宿主也据此只实现需要验证的部分。

### 12.3 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **22 例**（audio 7 + wechat 7 + platform 8） |
| 单测总计 | **406 例全绿**（修复前 384 例） |
| E2E | **9 条全绿**（无新增，微信端改动不影响 Web 端） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit` + `tsc --noEmit`） |
| `npm run bench` | 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.006ms、无 NaN |
| `npm run test:bot` | **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与 V1 基线一致 |
| `npm run build` | index.html 4.79KB（gzip 1.70KB）/ CSS 12.02KB（gzip 3.30KB）/ JS 189.26KB（gzip 56.30KB） |
| `npm run build:wechat` | `dist-wechat/game.js` **175.37KB**（179583 字节），6 条禁用串全部未命中 |
| 内核纯净度 | `src/game/core/` 禁用词命中 **0**；全项目 `eval(` / `new Function(` / `innerHTML` / `outerHTML` / `document.write` 命中 7 处**全部为注释声明** |

### 12.4 本轮踩坑记录

1. **私有回调与 public 方法同名会撞 TS2300**：适配器里 `onMemoryWarning` 既是宿主回调又是对外订阅方法 → 私有回调改名 `onMemoryWarningHandler`，对外方法保持 `onMemoryWarning`。
2. **跳帧判定必须给「上一帧瞄准角」正确的初值**：首帧若拿 `NaN` 与当前角比较会被判成「画面变化」，导致静止测试里帧计数多一帧 → 构造完引擎后立刻用 `engine.currentAimAngle` 初始化 `lastStaticAimAngle`。
3. **静止判定要看「挡板是否还在滑动」**：只比对 `paddle.x` 会漏掉正在滑动的那一帧 → 追加 `engine.paddle.x !== engine.paddle.targetX` 条件。
4. **测试动作要真正改变画面才算「画面变化」**：最初用垂直移动手指，瞄准角恒为 0（正上方），画面其实没变 → 改为水平移动到 (180, 520) 后才真正改变瞄准角。

---

## 13. 微信真机预检修复轮交付说明（2026-12-10）

### 13.1 问题与根因

微信开发者工具 **2.02（基础库 3.18.2）** 真机预检阶段直接拦截打包产物：

```
[ game.json 文件内容错误 ] game.json: ["openDataContext"] 不能为 ''
```

根因不在代码，而在**打包配置**：`scripts/build-wechat.ts` 的 `GAME_JSON` 声明了三个**从未使用的空占位字段** —— `workers: ""`、`openDataContext: ""`、`subpackages: []`。微信开发者工具对 `game.json` 的路径类字段要求「要么不写、要么写合法路径」，空字符串会被判为配置错误；`subpackages` 空数组同样是无意义占位。

### 13.2 交付内容

| 项 | 内容 | 位置 |
| :--- | :--- | :--- |
| 1 | `game.json` 精简为**只保留实际使用的字段**：`deviceOrientation` / `showStatusBar` / `networkTimeout` | `src/wechat/wechatPackConfig.ts` 的 `WECHAT_GAME_JSON`（由 `scripts/build-wechat.ts` 引用） |
| 2 | 新增**空字符串路径字段**检测（顶层 / 嵌套 / 数组元素全覆盖）+ 空 `subpackages` 占位检测 | `src/wechat/wechatPackConfig.ts` 的 `findEmptyStringFields()` / `collectGameJsonViolations()` |
| 3 | 打包守门新增第 4 条：校验**写盘后的真实产物** `game.json`（回读 + `JSON.parse` + 校验），违规即以退出码 1 失败 | `scripts/build-wechat.ts` |
| 4 | CI 增加**独立于脚本**的 `game.json` 复核（grep 空字符串值），防止有人绕过打包脚本手改产物 | `.github/workflows/ci.yml`「微信产物纯净度复核」 |
| 5 | 12 例单测钉死规则（字段口径 / 空字符串检测 / 违规原因） | `src/wechat/__tests__/wechat_pack_config.test.ts` |

### 13.3 关键设计与取舍

1. **规则要能被单测覆盖，就不能只写在脚本里**：`scripts/` 不在 `tsconfig.json` 的 `include` 范围内（`lint` 的全量 `tsc --noEmit` 只覆盖 `src/**/*.ts`），脚本内联逻辑既不被类型检查也不被单测覆盖 → 因此把配置常量与校验函数抽到 `src/wechat/wechatPackConfig.ts`（纯逻辑、无宿主 API），脚本只做编排。
2. **校验对象是产物文件而非内存常量**：`game.json` 写盘后回读再 `JSON.parse` 校验，序列化差异同样被守门覆盖。
3. **检测口径覆盖嵌套与数组**：不只查 `workers` / `openDataContext` 两个已知字段，而是递归找**任意层级**的空字符串值（路径形如 `networkTimeout.request`、`list[0]`），避免将来新增字段时再踩同一个坑。
4. **不越界改 `project.config.json`**：本轮只处理 `game.json`；`libVersion` 等工具侧配置保持原样。

### 13.4 测试证据

| 项目 | 数值 |
| :--- | :--- |
| 新增单测 | **12 例**（`src/wechat/__tests__/wechat_pack_config.test.ts`） |
| 单测总计 | **418 例全绿**（修复前 406 例） |
| `npm run lint` | 零报错 |
| `npm run build:wechat` | `dist-wechat/game.js` **175.37KB**（不变）；新增日志「game.json 空字符串字段：无（通过）」 |
| 守门有效性验证 | **临时回退**注入 `workers: ""` / `openDataContext: ""` 后重跑打包 → 守门报「命中（失败）2 处」并以 **退出码 1** 失败；恢复后重新打包通过 |
| CI grep 规则验证 | 坏 `game.json`（含 `"workers": ""`）**命中**；正常产物**未命中**（无误报） |
| `npm run test:bot` | **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与 V1 基线一致 |

### 13.5 本轮踩坑记录

1. **打包脚本此前是「测试盲区」**：`scripts/` 不在 tsconfig 的 `include` 内，`lint` 从不检查 `scripts/build-wechat.ts` 的类型错误。把它抽成 `src/` 模块后，配置常量与校验函数一并进入类型检查与单测覆盖。
2. **守门必须是「能失败」的断言**：新增校验先用临时回退（把空占位字段塞回去）验证确实会以退出码 1 失败，再恢复，避免写出恒真断言。
3. **CI 复核要与脚本守门分两层**：脚本守门负责开发期即时反馈，CI 的独立 grep 负责防「绕过脚本手改 `dist-wechat/`」；两层都通过才算闭环。

---

## 14. 关卡体系重建 + 微信端美术重做 + 工作台补完（2026-12-10）

用户反馈四条：① 关卡太少；② 关卡应由易变难、难度慢慢叠加；③ 后端的关卡设计器是否已完成、是否可用；④ 画面太简陋、不像商业化游戏、太像软件系统。本轮逐条处理。

### 14.1 关卡：20 关 → 40 关 / 4 章 × 10 关

* 数据链路：`scripts/level-blueprints.ts`（蓝图 DSL）→ `scripts/generate-builtin-levels.ts`（生成 → 校验 → 评分 → 向目标难度曲线靠拢）。
* **砖量 48 → 580 逐关递增**；难度分 12 → 77，章节均值逐章上升（单关有 ±10 分量级噪声，来自 20s 盲测清砖率，不强行逐关单调）。
* **格宽随章节收窄**（28×24 → 30×30 → 32×30 → 33×33 → 42×38，对应砖宽 24 → 16px）：前期砖又大又少，后期才是高密度小砖。
* **机制按章叠加**：第 1 章全 1 血 → 第 2 章 2 血 + 炸弹（第 13 关）+ 棱镜（第 16 关）→ 第 3 章钢墙结构 + 核心砖 + 3 血 → 第 4 章全机制高密度。
* 章节名与页签文案集中在 `src/game/levels/chapters.ts`，微信 Canvas HUD 与 Web 面板共用；选关面板从 2 页签改为 **5 页签（4 章 + 试炼）**，卡片显示全局序号 + 关卡名 + 星级 + 最佳用时。
* 打法表重标定（`scripts/calibrate-level-strategies.ts`，支持 40 关）；`npm run test:bot` 实测 **40/40 通关**，门禁 `BF_BOT_MIN_WON=38`。
* 规格修订见 `docs/03` §5 的 2026-12-10 条目。

### 14.2 画面：微信端渲染器美术重做

* 新增 `BrickSpriteCache.ts`（砖面贴图**按格宽缓存**，大砖不再被放大糊掉）、`ParallaxBackdrop.ts`（两层视差 + 暗角 + 连击光晕）、`BallTrailPool.ts`（彗星拖尾环形缓冲）。
* 砖块：糖果晶体渐变 + 内发光 + 斜面高光 + 镜面反光 + 底部厚度 + 软外发光；2 血白色加固内框、3 血金属护甲、钢墙拉丝钢板；炸弹 / 棱镜 / 核心高辨识度符号。
* 背景：去掉「16px 战术网格」工程感底纹，改为深空底 + 视差星云 / 能量尘 + 战区能量场边框 + 砖阵底座辉光。
* 球与挡板：球加发光核心与随速度变化的彗星拖尾；挡板加能量核心 / 端帽 / 推进光与跟随倾角。
* 性能（390×844@2x、18 球同场实测）：**每帧全屏 blit 5 次**（上限 16）、**砖层 blit 1 次**、主循环 **0 arc / 0 渐变 / 0 shadowBlur**、零运行期分配、60 FPS。
* 用户口径：本轮明确「守住零 GC 与零渐变，放宽 blit」，因此新增的视差 / 拖尾 / 暗角属于被允许的放宽项。
* 长屏留白（390×844 上舞台上下各约 75px）不再是一条纯色黑带：`bakeBackdrop()` 额外烘焙一层**全屏星点 + 留白带星云**（确定性 LCG 分布，亮星带十字星芒），与舞台内尘埃层同一套配色。纯烘焙期成本，主循环仍是每帧 1 次底板 blit。

### 14.3 关卡设计器：没有后端，只有前端工作台（已补完到可用）

* **项目不存在任何后端**（无 server / api 目录）：关卡设计器是 Web 端的 Level Studio（`src/studio/`），存储在浏览器 `localStorage`。
* 本轮补完：本地关卡库（保存 / 载入 / 重命名 / 删除，紧凑落盘格式，42×38 一关约 13KB）、JSON 导入（与导出严格互逆）、挑战码生成 + 复制、保存 / 导出 / 生成前的校验反馈（错误阻止、死区与封门只提示）。
* 新增「网格尺寸（砖块大小）」下拉，可设计内置 40 关所用的五档网格。
* 修了一个真 bug：钢墙笔刷原本用 `colorIndex 0`，而 Schema 解码把 STEEL 强制为 7，导致 JSON 往返丢色。
* 仍未做（属产品决策）：云端存储 / 分享 / 审核；机制配置（mechanics）只能在导入 JSON 时带出，工作台里没有编辑入口。

### 14.4 门禁复跑

| 项目 | 结果 |
| :--- | :--- |
| `npm run lint` | 零报错 |
| `npm test` | **528 例全绿**（含 40 关关卡库 / 打法表 / 章节 / 工作台新用例） |
| `npm run bench` | 物理步远低于 16.67ms 预算 |
| `npm run test:bot` | **40/40 通关**，破砖率 100%，无 NaN / LOST |
| `npm run test:e2e` | **11 条全绿** |
| `npm run build` / `build:wechat` | 通过（325.50KB / 298.04KB） |

### 14.5 已知遗留

1. 微信端新增预烘焙层约 +8MB 内存，需真机复核内存水位。
2. `dist-wechat/game.js` 已到 298.04KB，接近 150~300KB 目标区间上沿；后续再加内容需考虑关卡数据分包。
3. 难度分单关有 ±10 分量级噪声（20s 盲测清砖率的函数）；若要逐关严格单调，需要改评分器的动态分口径。
4. 挑战码不携带配色与机制（分享码格式本身的限制）。
