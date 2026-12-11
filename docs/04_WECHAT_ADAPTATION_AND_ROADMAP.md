# 微信小游戏适配规范、商业化预留与 Step 1~4 演进架构（Milestone 4）

> **模块路径**：`src/game/platform/`
> **核心目标**：确保 Web 预览版跑通后，可极低成本迁移至微信小游戏；商业化与社交接口规范预置到位，并为 Step 2~4 产品独特性升级预留无痛扩展点。

---

## 1. 平台适配抽象层（`IPlatformAdapter.ts`）

游戏内核与渲染、音频只通过 `IPlatformAdapter` 与宿主环境通信，绝对不直接调用 `localStorage` 或 `wx.*`：

```typescript
export interface PlayerSaveData {
  unlockedLevel: number;
  selectedPaddleSkin: string;
  unlockedSkins: string[];
  multiLaunchStock: number; // 蓝标技能全局余量
  tripleSplitStock: number; // 橙标技能全局余量
  coins: number;
  muted: boolean;
  bestTimesSec: Record<string, number>; // 每关最佳通关耗时（为后续竞速榜做准备）
}

export type AdPlacement =
  | 'REVIVE_KEEP_PROGRESS'  // 失败复活（保留场上已打碎的砖块进度 + 赠送 3 颗球）
  | 'REFILL_SKILL_BLUE'     // 局内免费领蓝标技能
  | 'REFILL_SKILL_ORANGE'   // 局内免费领橙标技能
  | 'DOUBLE_CLEAR_REWARD'   // 过关双倍金币/技能奖励
  | 'TRIAL_SKIN';           // 局前免费试用皮肤

export interface IPlatformAdapter {
  readonly platformName: 'web' | 'wechat';
  getSystemMetrics(): { width: number; height: number; dpr: number; safeAreaTop: number; safeAreaBottom: number };
  createOffscreenCanvas(width: number, height: number): AnyCanvas;
  loadSaveData(): PlayerSaveData;
  writeSaveData(data: PlayerSaveData): void;
  vibrateShort(type?: 'light' | 'medium' | 'heavy'): void;
  // 商业化预留接口
  showRewardedVideo(placement: AdPlacement): Promise<{ rewarded: boolean }>;
  setBannerVisible(visible: boolean): void;
  // 社交与生命周期接口
  shareAppMessage(params: { title: string; query?: string }): void;
  submitRankScore(levelId: string, timeSec: number): void;
  onLifecycleChange(cb: (state: 'show' | 'hide') => void): void;
}
```

### 双端实现说明
1. **`WebAdapter.ts`（Milestone 2/4 实际运行）**：
   * 存档走 `localStorage`（Key 统一为 `brick_fission_save_v1`）；`showRewardedVideo` 弹出优雅的非阻塞模拟广告确认框（2 秒倒计时模拟看广告得奖励，方便完整测试复活与补给闭环）；`vibrateShort` 尝试调用 `navigator.vibrate`（静默容错）。
2. **`WechatAdapter.stub.ts`（Milestone 4 按微信最新 API 规范编写完整模板）**：
   * 提供标准 `wx.getWindowInfo()`（替代已废弃的 `wx.getSystemInfoSync()`）获取安全区；
   * `wx.createCanvas()` 离屏画布；`wx.getStorageSync` / `wx.setStorageSync`（Key 同样为 `brick_fission_save_v1`）；
   * `wx.createRewardedVideoAd` 单例复用与 `onClose(res => res.isEnded)` 规范防重入；
   * `wx.onShow` / `wx.onHide` / `wx.onAudioInterruptionBegin` 暂停游戏并挂起音频；转发文案默认带入《碎砖大裂变》品牌词。

---

## 2. 微信小游戏合规与审核红线（迁端必查清单）

MiniMax 编写的所有 `src/game/` 代码必须满足以下微信小游戏硬性规范，避免后续提审被拒或真机闪退：

1. **主包体积红线（`< 4MB`，目标 `< 500KB`）**：
   * 得益于“纯 TS 物理 + 离屏矢量预烘焙 + 程序化 WebAudio 音效”，核心游戏打包后 JS 体积可控制在 **`150KB ~ 300KB`**，实现真正的微信小游戏“秒开”。
   * 未来若增加大型皮肤图片，一律放入分包（`subpackages`）或 CDN 按需加载。
2. **安全区与 Banner 广告防遮挡铁律**：
   * `safeAreaTop` 必须避开微信右上角官方“胶囊按钮”（通常预留顶部 `90~110px` 逻辑高度）。
   * 若后续接入底部 Banner 广告，广告高度约 `100~140px`，**必须保证挡板操作线（`Paddle Y`）位于 Banner 上方至少 `80px` 以上**，防止玩家拖板误点广告导致微信判定违规（诱导点击）。
3. **禁止动态代码执行**：零 `eval`、零 `new Function`。
4. **隐私与中断处理**：切后台必须自动触发游戏 `PAUSED` 与音频 `suspend`，切回后弹出继续按钮（不可直接突然发球导致玩家漏球）。

---

## 3. 商业化与留存闭环预留（V1 可体验版）

V1 虽以轻量耐玩为主，但必须跑通以下核心循环（Web 版即可体验）：
1. **失败复活机制**：球全部漏出底线时弹出结算面板，提供 **“复活续关（保留当前已清砖块 + 赠送 3 颗球）”** 按钮与 **“直接重开”** 按钮。
2. **技能补给机制**：当蓝标或橙标次数耗尽时点击技能图标，不再毫无反应，而是触发 **“观看激励（模拟）获取 +2 次”** 弹窗并自动暂停物理，领完立刻恢复战斗。
3. **皮肤试用与解锁**：商店/皮肤弹窗支持用过关获得的金币解锁竹节皮肤、极简白皮肤，或通过激励口子免费试用 1 局。

---

## 4. 产品演进预埋架构（Step 1 → Step 4 独特性路线图）

为了保证后续向 V2/V3/V4 演进时不推翻重来，V1 代码架构中**必须保留以下干净的扩展接口**：

| 演进阶段 | 核心独特性玩法 | 在 V1 代码中的预留钩子（MiniMax 需保留的扩展点） |
| :--- | :--- | :--- |
| **Step 1（当前 V1）** | 极致力学手感 + 双技能 + 音阶解压 + 自动化关卡工具 | 确定性 `GameEngine`、`IRenderer`、`LevelDefinition`、程序化音频 |
| **Step 2（微策略爆破）**<br>✅ **已于 Milestone 5 交付** | 1. 炸弹/棱镜/引力微砖块<br>2. 挡板边缘“精准接球”积攒 Fever 激光球<br>3. 残局无人机自动扫尾 | `BrickRole` 的 `BOMB / PRISM / CORE` 已落地（BOMB 3×3 冲击波 + 连环引爆且不炸钢墙、PRISM 折射分裂、CORE 技能充能 + 有限穿透）；`PADDLE_HIT.offsetRatio` 已驱动精准接球与 Fever 暴走（**取 2× 伤害倍率分支，不做全场穿透**，理由见 `docs/00` §7.2）；`ENDGAME_ASSIST` 残局软追踪框架保持不变 |
| **Step 3（轻肉鸽 + 动态关）** ✅ 已于 Milestone 7 交付 | 1. 局内“三选一”物理词条（火花/电弧/穿透/变大）<br>2. 动态旋转齿轮阵与像素 Boss | 已落地：`src/game/core/RogueSystem.ts`（6 种纯物理词条）+ `ROGUE_CHOICE` 阶段 + `GameEngine.chooseRogueBuff()`；`BrickGrid.rotateRegion()` 90° 置换实现旋转靶心；Boss 护盾 / 3 阶段 / 血条快照见 §9 |
| **Step 4（UGC 社交裂变）** ✅ 已于 Milestone 8 交付 | 1. **玩家拍照/输入文字 1 秒自制关卡**<br>2. **微信好友挑战卡片与同图竞速** | 已落地：`src/game/levels/challengeCode.ts`（紧凑分享码 + CRC32 校验）与 `challengeSession.ts`（挑战会话 / 结算对比）；`LevelGenerators.fromImageOrText` 纯 TS 编写，**可直接运行在微信小游戏前端**；`PlayerSaveData.bestTimesSec` + `shareAppMessage(query)` 已接成「战绩卡片带挑战码分享」，微信侧走 `getLaunchOptionsSync`（冷启动）+ `wx.onShow`（热启动）双入口，详见 §10 |

---

## 5. 最终整体验收 Checklist（Milestone 4 交付给架构师审核）

当 MiniMax 完成所有阶段后，我将从以下 6 项执行最终 Code Review：
1. **目录纯洁度检查**：搜索 `src/game/core/`，确认零 `window / document / React / wx` 引用。
2. **性能与 GC 审计**：审查 `PhysicsEngine`、`Canvas2DRenderer`、`ParticlePool`，确认主循环无高频临时对象分配。
3. **编译与单测**：`npm run lint`（`tsc --noEmit`）、`npm run build`、以及 `node:test` 全部通过。
4. **玩法闭环体验**：Web 端连续试玩 5 关，验证瞄准反射、蓝/橙双技能、200 球超载倍率转化、`1x/2x/3x` 快进、竹节皮肤、复活续关、音阶连击与动态 BGM 全部正常。
5. **关卡工作台验证**：在 Level Studio 中输入汉字（如“破”）与上传图片生成关卡，成功输出难度评分与盲测报告，并能立即试玩。
6. **微信迁移就绪度**：检查 `WechatAdapter.stub.ts` 与所有平台调用点，确认无任何阻断微信开发者工具编译的依赖。

---

## 6. Milestone 4 落地实现记录与自检报告

> 本节为 M4 交付时的实际落地情况记录，作为 §5 最终 Code Review 的证据底稿。
> 验收命令与实测结果均取自本仓库当前提交状态。

### 6.1 交付文件清单（M4 相对 M3 基线 `cee9b63`）

新增：

| 文件 | 行数 | 作用 |
| :--- | ---: | :--- |
| `src/game/core/Layout.ts` | 100 | 安全区/Banner 防误触纯计算（零宿主 API） |
| `src/game/platform/Progression.ts` | 231 | 存档规范化 + 皮肤解锁 + 结算金币 + 关卡解锁 + 最佳秒数（唯一事实源，Web/微信共用） |
| `src/game/platform/WechatAdapter.stub.ts` | 291 | 微信小游戏适配模板（编译期不引用任何 `wx` 全局类型） |
| `src/game/core/__tests__/commercial.test.ts` | 166 | 复活/补给/Banner 间距内核单测（13 例） |
| `src/game/platform/__tests__/progression.test.ts` | 175 | 商业化规则单测（19 例） |
| `src/game/platform/__tests__/web_adapter.test.ts` | 122 | Web 适配器单测（8 例） |
| `src/game/platform/__tests__/wechat_adapter.test.ts` | 210 | 微信适配器单测（6 例） |
| `scripts/bench-300-balls.ts` | 99 | 同屏满池性能压测 |

修改：

`src/game/core/constants.ts`（§7 安全区/复活/补给常量）、`src/game/core/types.ts`（`REVIVED` 事件）、`src/game/core/SkillSystem.ts`（`grantInventory`）、`src/game/core/GameEngine.ts`（`revive()` / `grantSkill()` / `computeReviveAngles()`）、`src/game/platform/IPlatformAdapter.ts`（默认仅解锁「胶囊蓝」皮肤）、`src/game/platform/WebAdapter.ts`（存档走 `Progression`、Banner 状态广播）、`src/app/main.ts`（复活/补给/商店/金币/关卡解锁/安全区接线）、`src/app/HudController.ts`（金币与商店面板、库存为 0 仍可点击）、`src/app/styles.css`（安全区变量、商店样式、库存告警呼吸动效）、`index.html`（金币徽标 + 商店按钮 + 商店面板）、`package.json`（v0.4.0、`bench` 脚本）。

### 6.2 商业化三循环落地对照（对应 §3）

1. **失败复活**：`GameEngine.revive(3)`（`src/game/core/GameEngine.ts`）仅在 `LOST` 阶段可用，从 `dockedBallPosition` 按 `REVIVE_FAN_ANGLES` 扇形补发 3 球并回到 `PLAYING`；**不重建 `BrickGrid`**，天然满足「保留当前已清砖块进度」；`src/app/main.ts` 的 `watchRevive()` 走 `AdPlacement.REVIVE_KEEP_PROGRESS`，结算面板同时提供「复活续关」与「直接重开」。
2. **技能补给**：蓝/橙标库存归零时按钮不再 `disabled`（`HudController.setSkillCounts` 仅加 `.empty` 告警样式），点击触发 `refillSkill()` → `AdPlacement.REFILL_SKILL_BLUE / REFILL_SKILL_ORANGE` → `engine.grantSkill()` 发放 `SKILL_REFILL_COUNT = 2` 次 → **写入全局额外库存并落盘**；观看期间自动暂停物理与音频，结束后立即恢复。
3. **皮肤解锁/试用**：`SKIN_CATALOG`（胶囊蓝 0 / 翠竹节 120 / 极简白 200）+ `Progression.unlockSkin()` 扣币解锁，或 `AdPlacement.TRIAL_SKIN` 免费试用 1 局（`trialSkinId` 仅本次会话有效，`effectiveSkinId` 取 `trialSkinId ?? selectedPaddleSkin`）。

> **技能额度记账模型（本关配额 vs 全局额外库存）**：技能额度被拆成两类，语义与生命周期完全不同：
>
> | 额度 | 来源 | 生命周期 | 是否写盘 |
> | :--- | :--- | :--- | :--- |
> | `levelQuota`（本关配额） | 关卡配置的 `initialSkills` | 每关重置，重开即恢复 | ❌ 不写盘 |
> | `extraStock`（全局额外库存） | 激励广告补给 / 购买 | 跨关保留，真实扣减 | ✅ 写盘（`save.multiLaunchStock` / `save.tripleSplitStock`） |
> | 关内充能 | 击碎 150 块砖自动奖励（`SKILL_GRANTED`） | 仅本关有效 | ❌ 不写盘 |
>
> 消耗顺序为 **本关配额 → 全局额外库存 → 关内充能**：`Progression.consumeSkillCredit()` 是唯一的扣减入口，只有真正动用了全局额外库存（`usedExtra === true`）才写盘。引擎库存 = 本关剩余配额 + 全局额外库存 + 关内充能量。
>
> ⚠️ **M4 旧口径已作废**：M4 初版用 `Math.max(存档库存, 引擎库存)` 回写存档，会把玩家**已经用掉的全局库存在重开后补满**，构成刷技能漏洞；Code Review 修复后改为写回全局额外库存的**真实剩余**，重开不再回满（见 §6.8）。关内击碎砖块充能也不再随离关写回存档。

> **存档版本迁移（`saveVersion`）**：`PlayerSaveData` 在 M4 新增 `saveVersion`（当前为 1）。Milestone 3 及更早的存档没有该字段，且当时**尚不存在皮肤解锁机制**（旧默认存档把三款皮肤全部解锁），因此 `Progression.normalizeSaveData()` 对无 `saveVersion` 的旧存档执行一次迁移：把 `unlockedSkins` 回收为「仅基础皮肤」，金币、关卡进度、技能库存、最佳秒数等其余资产完整保留；带 `saveVersion` 的新存档则原样保留玩家已解锁的皮肤。`src/app/main.ts` 启动时把迁移结果立即写回，避免重复迁移。

### 6.3 安全区与 Banner 防误触（对应 §2 第 2 条）

* `src/game/core/Layout.ts`：`computeBannerLayout(true)` → `bannerTop = 1280 - 100 = 1180`、`interactiveBottom = min(PADDLE_Y, bannerTop - 80) = 1090`、`clearance = 90 ≥ 80` → `compliant = true`；`verifyBannerClearance()` 为内核侧可断言的硬约束。
* `src/app/styles.css`：`--safe-top / --safe-bottom / --banner-reserve` 三个 CSS 变量分别注入顶栏 padding、底栏 padding 与 Banner 预留高度，底栏留白为 `calc(14px + max(env(safe-area-inset-bottom), var(--safe-bottom)) + var(--banner-reserve))`。
* `src/app/main.ts`：`applySafeArea(metrics)` 依据 `IPlatformAdapter.getSystemMetrics()` 写入安全区；`applyBannerLayout(visible)` 依据 `adapter.onBannerVisibilityChange()` 切换预留。

### 6.4 Step 2~4 扩展钩子自检报告（对应 §4）

| 阶段 | 预埋钩子 | 实测位置 | 结论 |
| :--- | :--- | :--- | :--- |
| Step 2 | `BrickRole` 的 `BOMB / PRISM / CORE` | `src/game/core/types.ts` + `GameEngine.onSpecialBrickDestroyed()` / `explodeBomb()` / `splitPrism()` / `grantCoreBonus()` | ✅ **已落地（M5）**：三种特殊砖全部实装，配 20 例内核单测 |
| Step 2 | `PADDLE_HIT` 携带 `offsetRatio` | `src/game/core/types.ts` + `PhysicsEngine.collidePaddle()` + `GameEngine.onPaddleHit()` | ✅ **已落地（M5）**：驱动精准接球与 Fever 暴走（音频边缘音同时复用） |
| Step 2 | `ENDGAME_ASSIST` 残局软追踪 | `GameEngine.updateEndgameAssist()` / `applySoftHoming()` | ✅ 保留（行为未变） |
| Step 3 | `Ball.pierceCount` | `src/game/core/types.ts` | ✅ 保留 |
| Step 3 | 事件总线可触发 `PAUSED -> PICK_BUFF` | `GameEngine.pause()/resume()` + `drainEvents()` + `LevelRuntimeConfig` | ✅ 已落地（新增独立 `ROGUE_CHOICE` 阶段，不复用 `PAUSED`，避免与用户暂停语义混淆） |
| Step 3 | `LevelMechanicsConfig` 旋转 / Boss 字段 | `src/game/levels/LevelSchema.ts`（`rotationSpeedDegPerSec` / `bossMode` / `roguePoolId`） | ✅ 已落地（`toRuntimeConfig()` 已映射到 `LevelRuntimeConfig.mechanics`，内核侧新增 `LevelMechanicsRuntime` 同构契约） |
| Step 4 | 纯 TS 关卡生成（可直接跑微信） | `src/game/levels/LevelGenerators.ts` + `src/studio/imageRasterize.ts` | ✅ 保留（`src/game/levels` 实测零 DOM 依赖） |
| Step 4 | `bestTimesSec` + `shareAppMessage(query)` | `PlayerSaveData.bestTimesSec` + `Progression.recordBestTime()` + `WechatAdapter.shareAppMessage()` | ✅ 保留 |

### 6.5 目录纯洁度自检（对应 §5 第 1、6 条）

`src/game/core/` 全量 grep 命中数（均为 0）：

`window` 0 · `document` 0 · `HTMLCanvasElement` 0 · `AudioContext` 0 · `requestAnimationFrame` 0 · `React` 0 · `wx.` 0 · `navigator` 0 · `localStorage` 0 · `setTimeout` 0 · `setInterval` 0 · `fetch` 0 · `OffscreenCanvas` 0

全项目 `src/`：`eval(` 0 · 动态代码执行 0 · `.innerHTML` 0 · `.outerHTML` 0 · `document.write` 0；`src/game/levels/` 的 `document.` / `window.` / `HTMLCanvasElement` 均 0。
`src/game/core` 共 8 个源文件、2654 行，全部为纯 TypeScript。

### 6.6 性能压测数据（对应 §5 第 2 条 与 M4 完成标志）

`npm run bench`（`scripts/bench-300-balls.ts`，headless 无渲染，稳态维持满池）：

```
压测球数：199（内核池上限 200）
采样帧数：3000        补充球数（维持满池）：481
平均物理步耗时：0.011 ms    P95：0.054 ms    最大：0.136 ms
等效帧率（仅物理步）：89395 FPS
残留球数：200        NaN 检测：通过
```

ℹ️ **口径已统一（CP1）**：`docs/00` 的 M4 完成标志曾写「300 球同屏」，而 `docs/01` 物理规格的内核球池上限为 `MAX_PHYSICAL_BALLS = 200`，引擎实际可达上限为 **200 物理球同屏**。本仓库按 `docs/01` 实现（200 池），压测即取该上限；球池满时溢出数量自动转为 2× / 3× 伤害倍率而非继续加球。`docs/00 §5.1` 已改写为统一口径。

### 6.7 编译与单测结果

| 命令 | 结果 |
| :--- | :--- |
| `npm test` | `tests 171 / pass 171 / fail 0`（core 58 · render 23 · levels 38 · studio 11 · platform 41） |
| `npm run lint` | 零报错（`tsc -p tsconfig.core.json --noEmit && tsc --noEmit`） |
| `npm run build` | 成功（vite 32 modules；dist index.html 3.66KB / CSS 9.17KB(gzip 2.66KB) / JS 138.99KB(gzip 40.20KB)，总量远低于 500KB 目标） |

### 6.8 Code Review 修复记录（架构师评审 5 项）

| # | 问题 | 修复 | 验证 |
| :--- | :--- | :--- | :--- |
| 1 | 瞄准折线预测失真：砖块只测圆心单点、反射用径向法线、命中点未推出 → 第二段射线在原点立即再撞、折线消失 | `AimRaycaster` 改为「邻域圈选 + 圆-AABB 最近点检测」，法线改用与 `PhysicsEngine` 一致的 **AABB 轴向分离法线**（`±1,0` / `0,±1`），命中点沿法线推出 `radius + CONTACT_EPSILON`；碰撞检测步长收敛到 `AIM_DETECT_STEP = 1`（球半径 6.5px 时接触窗口约 13px，4px 粗步会跳过浅接触） | 新增 2 例：偏心垂直撞砖仍垂直折返、撞侧墙仍能画出第二段折线（`aim_raycaster.test.ts` 6 → 8 例） |
| 2 | 重开本关可无限刷技能：`Math.max(存档库存, 引擎库存)` 把已用完的全局库存在重开时补满 | 拆分「本关配额」与「全局额外库存」，消耗顺序 quota → extra → 关内充能，仅动用到全局库存才写盘；`restartLevel()` 改为**重建引擎**（配额重置、全局库存保持真实剩余） | 新增 6 例配额记账用例（`progression.test.ts` 19 → 25 例） |
| 3 | `AdaptiveBGM` 临时节点不回收；`WebAudioEngine` 无法注入微信端 AudioContext | 四个调度函数统一绑定 `onended` 自动 `disconnect()` 整条节点链（对齐 `ProceduralSFX.autoRelease`）；新增 `contextFactory?: () => AudioContext` 注入位（微信端可传 `wx.createWebAudioContext`） | `npm run lint` + 171 例单测全绿 |
| 4 | 结算看广告翻倍后弹窗不再出现；模拟广告样式类名失配（`.bf-reward-count` vs `.bf-reward-countdown`） | 抽出 `showWinModal(elapsedSec, baseCoins, doubled)`，翻倍完成后**重显只含「重开本关 / 下一关」**的结算窗并附翻倍提示；CSS 补 `.bf-reward-countdown` / `.bf-reward-skip`，广告标题补 `bf-reward-title` class | `npm run build` 成功 |
| 5 | `HudController.setSkillCounts` / `setCoins` 每帧无条件写 DOM | 增加脏值缓存（`lastBlueCount` / `lastOrangeCount` / `lastCoins`），数值未变不触碰 DOM（与 `setPausedLabel` 同思路） | `npm run lint` 零报错 |

---

## 7. Milestone 5（Step 2 微策略爆破）落地记录（2026-11-28）

> Step 2 的全部玩法逻辑都落在 `src/game/core/`（纯 TypeScript、零宿主 API），
> 因此**天然可在微信小游戏运行时直接复用**，不需要为微信端另写一套物理。

### 7.1 微信端可直接复用的部分

| 能力 | 位置 | 微信侧说明 |
| :--- | :--- | :--- |
| BOMB / PRISM / CORE 三种特殊砖 | `GameEngine.onSpecialBrickDestroyed()` 及三个私有结算函数 | 纯逻辑，事件经 `drainEvents()` 上抛，微信 Canvas HUD 可直接按事件播粒子/震屏 |
| 精准接球与 Fever 暴走 | `GameEngine.onPaddleHit()` / `feverSnapshot` | 只读快照 `FeverSnapshot` 供微信端画进度条，无需改动内核 |
| 关卡 Schema 对特殊砖的支持 | `src/game/levels/LevelSchema.ts`（`M`/`L`/`K` 符号） | 纯 TS 编解码，微信端 `LevelGenerators` 可直接产出含特殊砖的关卡 |
| 特殊砖难度评分 | `src/game/levels/DifficultyScorer.ts` | 特殊砖计入可破坏砖，与 Web 端同一套评分 |

### 7.2 与微信打包链路（M6）的衔接点

* `GameEvent` 新增 6 个分支（`BOMB_EXPLODED` / `PRISM_SPLIT` / `CORE_GRANTED` / `PRECISE_CATCH` / `FEVER_ACTIVATED` / `FEVER_ENDED`）为**联合类型的新增分支**，不改动既有成员，因此微信端的事件消费代码只需 `switch` 增加 case，不存在破坏性变更。
* `FeverSnapshot` 由 `GameEngine.feverSnapshot` 统一提供，微信端 `CanvasHudRenderer` 与 Web 端 `HudController` 共用同一份数据，避免两端表现漂移。
* Fever 取「2× 伤害倍率」分支（而非全场穿透）还有一个额外好处：**不会让球长时间直穿砖阵飞出底线**，微信端的「复活续关 / 技能补给」商业化触点不会被高频触发。
* **Fever 的 2× 倍率只对「已受损砖」生效**（`cell.hp < cell.maxHp`）：1 血 / 2 血砖的破碎时序与基线一致，3 血及以上砖被加速击碎；连击计数在 Fever 期间翻倍（纯表现层，不影响物理）。实测 `npm run test:bot` 与基线**逐帧一致**（17/20、最低破砖率 70.2%），详见 `docs/00` §7.2。微信端沿用同一份 `GameEngine`，无任何额外分支。
* **微信端 HUD 复用点**：`FeverSnapshot{energy, maxEnergy, active, remainingSec, durationSec, damageMultiplier}` 已被 `src/app/e2eProbe.ts` 暴露为只读状态，M6 的 `CanvasHudRenderer` 直接读同一份快照即可画能量条，不需要在微信端另算一套能量逻辑。

---

## 8. Milestone 6（微信小游戏无 DOM 运行时与打包链路）落地记录（2026-11-28）

### 8.1 交付文件清单（相对 M5 基线 `ac826e7`）

| 文件 | 作用 |
| :--- | :--- |
| `src/wechat/main.ts` | 微信端无 DOM 壳层（画布装配 / 触摸输入 / HUD 弹窗模型 / 商业化闭环 / 生命周期 / 可注入帧循环） |
| `src/game/render/CanvasHudRenderer.ts` | Canvas 版 HUD 与四类弹窗（纯 `fillRect` + `fillText`，零 `arc` / 零渐变） |
| `src/game/platform/CanvasHitTester.ts` | 720×1280 逻辑坐标下的纯逻辑命中区计算与合规校验 |
| `src/game/platform/__tests__/canvas_hit_tester.test.ts` | 命中区单测（13 例） |
| `src/game/render/__tests__/canvas_hud_renderer.test.ts` | Canvas HUD 单测（10 例） |
| `src/wechat/__tests__/wechat_runtime.test.ts` | 伪 `globalThis.wx` 宿主下直驱微信入口的运行时单测（15 例） |
| `scripts/build-wechat.ts` | `npm run build:wechat`：打包 + 体积/禁用串守门 |
| `dist-wechat/`（构建产物，不入库） | `game.js`（单文件 IIFE）/ `game.json` / `project.config.json` / `README_WECHAT.md` |

### 8.2 与 §2 合规红线的逐条对照

| §2 红线 | 本轮落地方式 | 实测 |
| :--- | :--- | :--- |
| 主包 < 4MB、目标 < 500KB | `npm run build:wechat` 内置体积守门 | `dist-wechat/game.js` **139.96KB** |
| 无 DOM（不依赖 `document` / `window` / `HTMLCanvasElement`） | HUD 与弹窗改为 Canvas 绘制；`Canvas2DRenderer` 的 `as HTMLCanvasElement` 断言改为结构化断言 | 产物禁用串 grep 全部未命中 |
| 禁 `eval` / `new Function` | 打包脚本内置 grep 守门，CI 复核 | 未命中 |
| 顶部安全区避开右上角胶囊 | `CanvasHitTester` 计算胶囊区（宽 96 / 高 40，右上内缩），断言所有 HUD 热区不落入 | 13 例命中区单测覆盖 |
| 底部 Banner 100~140px 且操作线在 Banner 上方 ≥80px | Banner 可见时技能按钮中心 y 上移到 `interactiveBottom - 52`；`computeBannerLayout` 仍为唯一事实源 | 单测断言按钮热区底边 ≤ 高度-100-80 |
| 切后台自动 PAUSED + 音频 suspend | `wx.onHide` / `wx.onAudioInterruptionBegin` → 暂停物理 + `audio.setPaused(true)` + `audio.setBackground(true)` | 伪宿主单测断言 `ctx.state === 'suspended'` 且阶段为 `PAUSED` |
| 激励视频防重入 | 复用 `WechatAdapter.showRewardedVideo()` 的单例复用 + `onClose(res.isEnded)` 判定 | 微信运行时单测覆盖复活链路 |
| 存档走 `wx.setStorageSync` | `WechatAdapter.loadSaveData/writeSaveData` 走 `wx.getStorageSync/setStorageSync`，键仍为 `brick_fission_save_v1` | 单测断言内存存档落地 |

### 8.3 打包产物与导入方式

```
dist-wechat/
├── game.js              # 单文件 IIFE，143317 字节（139.96KB）
├── game.json            # deviceOrientation: "portrait"，showStatusBar: false
├── project.config.json  # compileType: "game"，es6: true，AppID 需自行替换
└── README_WECHAT.md     # 导入步骤与合规要点
```

导入：微信开发者工具 → 导入项目 → 目录选 `dist-wechat/` → AppID 换成自己的小游戏 AppID → 编译 → 预览扫码真机验证。

### 8.4 已知限制（如实说明）

1. **每帧一次全屏缩放 blit**：微信端把逻辑画布（720×1280）整体 `drawImage` 到屏幕主画布，等比 contain。真机高分屏下这一笔是主要填充开销；后续如需优化，可改为「逻辑画布直接按 dpr 渲染 + 物理坐标不变」，但那会改动 `Canvas2DRenderer` 的 `init` 契约，本轮刻意不做。
2. **逻辑分辨率固定 720×1280**：与 Web 端保持一致，机型差异通过 contain 黑边消化；未做动态分辨率适配。
3. **`wx.getWindowInfo()` 为准**：不再使用已废弃的 `wx.getSystemInfoSync()`；safeArea 取自 `windowInfo.safeArea`。
4. **未做真机验证**：本轮验证为「Node 伪宿主 + 打包产物纯净度」层面，真实机型上的帧率、触控手感与激励视频真实拉起需在开发者工具/真机复核，代码未留后门。

### 8.5 CI 接入

`.github/workflows/ci.yml` 新增两步：

1. `npm run build:wechat` —— 打包并执行脚本内置守门（体积 < 500KB、禁用串）；
2. 「微信产物纯净度复核」—— 独立 grep 复核 `dist-wechat/game.js` 体积与 `document.` / `HTMLCanvasElement` / `localStorage` / `eval(` / `new Function(` / `window.`；同时上传 `dist-wechat/` 为 Artifact。

---

## 9. Milestone 7 / Step 3（轻肉鸽三选一 + 像素 Boss + 动态阵型）落地记录（2026-11-28）

### 9.1 微信端新增能力

| 能力 | 落地位置 | 说明 |
| :--- | :--- | :--- |
| 三选一词条 | `src/wechat/main.ts` + `src/game/core/RogueSystem.ts` | 引擎派发 `ROGUE_CHOICE_OFFERED` → 微信端 `openRogueChoice()` 铺 3 张卡片并 `setOverlay(buildRogueRegions(...))`；点击卡片走 `pickRogueBuff(index)` → `engine.chooseRogueBuff(id)` |
| 三选一命中区 | `src/game/platform/CanvasHitTester.ts` | 新增 `rogue.card.0/1/2` 三张卡片矩形（面板 `ROGUE_PANEL` 居中，卡片 560×132，间距 16）；已覆盖「互不重叠 / 不落胶囊区 / 不落底部 Banner 禁区」单测 |
| Boss 血条 | `src/game/render/CanvasHudRenderer.ts` | 本体红条 + 护盾青条 + `名称 P<phase> hp/max` 文本；矩形位置由 `bossBarRect(layout)` 统一计算（位于 Fever 条之下） |
| Boss / 词条状态 | `src/game/core/GameEngine.ts` | `bossSnapshot`（血量 / 护盾 / 阶段 / active）与 `rogueSnapshot`（enabled / pending / options / buffs）均为**只读快照**，微信端与 Web 端共用同一份数据 |
| Step 3 演示关 | `src/game/levels/step3Levels.ts` | 3 个可选挑战关（轻肉鸽试炼 / 像素核心 / 旋转靶心），挂在内置 20 关之后，不做解锁校验、不影响内置关卡进度 |

### 9.2 与 §2 合规红线的对照

| 红线 | 本轮是否受影响 | 说明 |
| :--- | :--- | :--- |
| 主包 < 4MB、目标 < 500KB | ✅ 仍满足 | `dist-wechat/game.js` 实测 **163.44KB**（CP1 时 141.29KB，本轮新增词条 / Boss / 演示关代码），落在 150~300KB 目标区间内 |
| 右上角胶囊避让 | ✅ 沿用 | 三选一面板与 Boss 血条都在屏幕中部 / 顶部安全区下方，不进入胶囊矩形 |
| 底部 Banner 禁区 | ✅ 沿用 | 卡片面板固定在 `ROGUE_PANEL`（y=320），Banner 可见时 HUD 按钮上移逻辑不变 |
| 禁 eval / new Function | ✅ 仍满足 | 打包守门 6 条禁用串全部未命中 |
| 切后台自动 PAUSED + 音频挂起 | ✅ 沿用 | `wx.onHide` / `wx.onAudioInterruptionBegin` 处理未改动；三选一阶段属 `ROGUE_CHOICE`（非 `PLAYING`），切后台逻辑天然不与词条选择冲突 |
| 目录纯洁度 | ✅ 仍满足 | `src/game/core/` 禁用词命中 0；新增的 `RogueSystem.ts` 为纯 TS |

### 9.3 已知限制（如实说明）

1. **三选一在微信端只能点卡片，不能滑动**：卡片命中区是 3 个固定矩形，触摸走 `onTouchStart` 命中即消费，不做滑动切换。
2. **Boss 血条为静态快照**：阶段与护盾数值随事件更新，但**没有做护盾破碎动画**（Web 端同样如此），避免引入额外粒子状态。
3. **旋转靶心的视觉**：旋转是格子级 90° 置换，观感上是「整块砖阵转 90°」而非连续旋转；连续插值需要逐帧重排砖块，收益不抵成本。
4. **未做真机验证**：本轮验证为「Node 伪宿主 + Playwright E2E + 打包产物纯净度」层面，真实机型上的触控手感与帧率仍需开发者工具 / 真机复核。

### 9.4 测试证据

- 新增单测 **40 例**（core 19 + levels 7 + platform 6 + render 5 + wechat 3），总计 **326 例全绿**。
- E2E **7 条全绿**（新增第 7 条覆盖「选关 → 三选一面板 → 选词条生效 → Boss 血条可见」）。
- `npm run test:bot` **17/20 通关、最低破砖率 70.2%**，与 V1 基线逐帧一致（Step 3 演示关不进 `BUILTIN_LEVELS`）。
- `npm run build:wechat` 守门全过：`dist-wechat/game.js` **163.44KB**，禁用串全部未命中。

---

## 10. Milestone 8 / Step 4（UGC 分享竞速闭环）落地记录（2026-11-28）

### 10.1 微信端新增能力

| 能力 | 落地位置 | 说明 |
| :--- | :--- | :--- |
| 分享码编解码 | `src/game/levels/challengeCode.ts` + `src/game/levels/challengeSession.ts` | **纯 TS**，零 DOM 依赖，可直接进微信包；内置关载荷只传关卡序号（≈20 字符），自定义关载荷随码携带整张网格（符号表 + 游程压缩）；CRC32 校验，任何畸形 / 截断码一律返回 `null` |
| 冷启动 query | `WechatAdapter.getLaunchQuery()` | 读 `wx.getLaunchOptionsSync()?.query`；宿主无该 API 或抛异常时返回 `null`（老基础库 / 模拟器安全） |
| 热启动 query | `WechatApi.onShow(cb: (res: { scene?, query? }) => void)` + `WechatAdapter.onShowQuery(cb)` | 好友在聊天里点开转发卡片 → 小游戏从后台被唤起 → `wx.onShow` 带回 `query` → 直接进入挑战局 |
| 挑战局载入 | `src/wechat/main.ts` `applyChallengeQuery()` | 与 Web 端共用 `openChallenge()`；**非法分享码静默忽略**，不会把游戏卡在启动阶段 |
| 结算竞速 | `src/wechat/main.ts` `showWinModal()` + `evaluateChallenge()` | 以发起者用时为基准给出「挑战成功！/ 还差 X 秒 / 刷新纪录 🏆」；结算弹窗追加「分享战绩」动作（弹窗动作上限仍为 3，挑战局不显示「下一关」） |
| 转发卡片 | `WechatAdapter.shareAppMessage({ title, query })` | 标题带《碎砖大裂变》品牌词 + 关卡名 + 用时；`query` 携带挑战码，对方点开即可挑战同一张图 |

### 10.2 与 §2 合规红线的对照

| 红线 | 本轮是否受影响 | 说明 |
| :--- | :--- | :--- |
| 主包 < 4MB、目标 < 500KB | ✅ 仍满足 | `dist-wechat/game.js` 实测 **172.63KB**（CP2 时 163.44KB），落在 150~300KB 目标区间内 |
| 微信 `query` 长度上限 | ✅ 已规避 | 内置关分享码仅约 20 字符；自定义关分享码含网格会明显变长（关卡越大越长），**微信侧建议优先转发内置关挑战** |
| 右上角胶囊避让 | ✅ 沿用 | 挑战提示 / 结算弹窗都在屏幕中部，不进入胶囊矩形 |
| 底部 Banner 禁区 | ✅ 沿用 | 弹窗与 HUD 按钮的布局逻辑未改动 |
| 禁 eval / new Function | ✅ 仍满足 | 打包守门 6 条禁用串全部未命中（分享码解码用手写 base64url + CRC32，**未引入 `eval` / `atob`**） |
| 切后台自动 PAUSED + 音频挂起 | ✅ 仍满足 | `wx.onHide` / `wx.onAudioInterruptionBegin` 处理未改动；`wx.onShow` 只额外多透传一路 `query` |
| 目录纯洁度 | ✅ 仍满足 | `src/game/core/` 禁用词命中 0；新增两个模块均为 `src/game/levels/` 下的纯 TS |

### 10.3 已知限制（如实说明）

1. **自定义关分享码偏长**：自定义关必须随码携带整张网格，40×40 量级的关卡码长可达数百字符；微信 `query` 有长度上限，实际分享场景**建议以内置关挑战为主**。
2. **只做「同图竞速」，没有做排行榜**：微信好友挑战卡片是**点对点**的（分享码带发起者成绩），没有服务端榜单；`bestTimesSec` 只保存在本地存档。
3. **分享码不含签名**：CRC32 只防传输损坏与误改，**不具备防伪能力**（任何人可自行构造码）。若后续要做「官方成绩认证」，需引入服务端签名。
4. **未做真机验证**：本轮验证为「Node 伪宿主 + Playwright E2E + 打包产物纯净度」层面；真实机型上「点卡片 → 唤起 → 带 query 冷启动」的完整链路仍需真机复核。

### 10.4 测试证据

- 新增单测 **41 例**（levels 33 + platform 5 + wechat 3），总计 **367 例全绿**（评审修复轮后为 **384 例**）。
- E2E **8 条全绿**（新增第 8 条覆盖「`?challenge=` 启动 → 挑战局 → 通关 → 分享战绩 → 分享码可再解析」；评审修复轮后为 **9 条**）。
- 微信运行时单测新增 3 条：冷启动 query 进挑战局、`onShow` 热启动 query 进挑战局、结算「分享战绩」把带 `challenge=` 的 query 交给 `wx.shareAppMessage`。
- `npm run test:bot` **17/20 通关、最低破砖率 70.2%**，与 V1 基线逐帧一致。
- `npm run build:wechat` 守门全过：`dist-wechat/game.js` **171.60KB**（评审修复轮后 **172.63KB**），禁用串全部未命中。

---

## 11. 代码评审修复轮落地记录（2026-11-29）

针对 CP1~CP3 的代码评审结论，本轮修复了 **5 组微信真机 / 内核边界问题**，其中 3 组直接影响微信端 Step 3 / Step 4 的真机可用性。

### 11.1 微信端修复

| 问题 | 根因 | 修复 | 证据 |
| :--- | :--- | :--- | :--- |
| 好友挑战冷/热启动在真机静默失效 | `wx.getLaunchOptionsSync().query` 与 `wx.onShow(res).query` 真机通常是**对象**（`{ challenge: 'xxx' }`），原实现只认字符串 | `WechatAdapter.stub.ts` 新增 `WechatLaunchQuery` 类型 + `normalizeWechatQuery()`；`onShow` / `getLaunchQuery()` 统一规整为查询串；`challengeCode.extractChallengeCode()` 同时接受 `string \| Record<string, unknown>` | 微信运行时单测新增 3 条（对象形态冷启动 / `onShow` 对象形态 / 短参数名 `c`） |
| 挑战码解析依赖全局 `URLSearchParams` | 微信部分基础库没有该全局，`new URLSearchParams(...)` 抛错被 try/catch 吞掉 → 永远返回 null | `challengeCode.ts` 改为纯 TS 手写 `parseQueryPairs()` / `decodeQueryComponent()` | 单测「手写解析不依赖 URLSearchParams 全局」；产物内 `URLSearchParams` 命中 **0** |
| 旋转靶心关卡画面不更新 | `src/wechat/main.ts` 的 `renderFrame` 写死 `fullRebuildBricks: false`，增量重绘无法表达「砖块被搬到别的格子」 | 改用 `e.consumeBrickLayoutDirty()`，与 Web 端一致 | 微信运行时单测「旋转靶心关卡会触发砖层整层重建」 |

### 11.2 主动发起挑战（补齐 UGC 闭环入口）

此前玩家必须先收到别人的分享链接才能发起挑战。本轮在 **Web 与微信的通关弹窗**都新增了首个动作「生成挑战码」，普通内置关、Step 3 挑战关与 Studio 自定义关都能直接导出可转发挑战码；微信端弹窗动作数保持 **≤3**（与 `CanvasHitTester` / `CanvasHudRenderer` 的上限一致），排版不溢出。Web 端 `currentShareCode()` 原本在非自定义关直接返回 `null`（死代码），已按四条路径分别导出。

### 11.3 内核边界修复

- **`BrickGrid.rotateRegion()`**：原实现是上下翻转，不是顺时针 90°，已改为「旧 (r,c) → 新 (c, size-1-r)」；单测改为**严格校验四角**并在转 4 次后回到原位。
- **`BrickGrid.removeDestructible()`**：移除可破坏列表末尾元素时会把自身写回 slot，导致已摧毁的砖残留在列表里；已加 `last !== flatIndex` 保护，单测断言「销毁最后一块可破坏砖后 `nearestDestructible()` 返回 null」。
- **`GameEngine.onBrickDamaged()`**：见到任意一格 Boss 被摧毁就判定击败；已改为「所有本体砖都被摧毁」才派发 `BOSS_DEFEATED`，兼容多格 Boss。

### 11.4 本轮实测

- 单测 **384 例全绿**（新增 17 例）；E2E **9 条全绿**（新增「主动发起挑战」链路）。
- `npm run test:bot` **17/20 通关、最低破砖率 70.2%**，与 V1 基线逐帧一致。
- `npm run build:wechat`：`dist-wechat/game.js` **172.63KB**，6 条禁用串零命中，`URLSearchParams` 命中 0。

---

## 12. 微信真机平台优化轮落地记录（2026-11-29）

本轮对照《微信小游戏适配与性能优化》手册的「内存管理 / 音视频 / 功耗 / 版本更新」四类建议，对微信端运行时做平台级加固。**所有新增宿主能力一律按可选 API 接入**：老基础库与测试伪宿主缺失时静默降级，不影响 Web 端、不影响既有 20 关回归基线。

### 12.1 音视频：iOS 音频恢复与打断监听

- **`AudioContext.state` 的非标准态**：iOS 17.5+ 与微信 WebAudio 在来电、音频焦点丢失、打断后会把状态置为 `'interrupted'`（非 WebAudio 标准态）。原实现只判 `'suspended'`，于是**回前台后永远不会 `resume()`**，表现为「切回来一直静音」。`src/game/audio/WebAudioEngine.ts` 新增 `isResumable(ctx)`：口径放宽为「既非 `running` 也非 `closed` 即需恢复」，`unlock()` 与 `setBackground(false)` 统一走该判定。
- **打断结束回调**：适配器新增可选 `onAudioInterruptionEnd` / `offAudioInterruptionEnd`，回调时广播生命周期 `'show'`（**物理仍保持暂停**，何时恢复由外壳决定）；`dispose()` 补齐反注册，避免宿主侧回调泄漏。

### 12.2 功耗：DPR 封顶与静止帧跳帧

- **DPR 封顶 2×**：3× 屏按 3 倍渲染会让填充率涨到 2× 屏的 2.25 倍（真机发热与掉帧主因）。`Canvas2DRenderer` 的 `MAX_DPR` 由模块私有改为导出常量，微信端构造与 `start()` 两处统一 `Math.min(MAX_DPR, metrics.dpr)`。
- **静止帧跳帧**：`src/wechat/main.ts` 新增 `renderFrameIfNeeded()` + `isStaticScene()`，在 `READY_AIM` / `PAUSED` / `ROGUE_CHOICE` 且无弹窗、无活跃粒子、无震屏余量、瞄准角未变、挡板不再滑动时**跳过呈现**（省一次全屏 `clearRect + drawImage` 缩放 blit）。从「动」到「静」会补画最后一帧，从「静」到「动」立即恢复绘制。
- **渲染层契约零破坏**：离屏砖层缓存、脏砖增量重绘与全部调试计数（`frameCount` / `brickLayerBlits` / `dirtyCellRepaints` / `brickLayerRebuilds` / `mainThreadArcCalls`）保持不变；本轮只**新增** `getActiveParticleCount()` / `hasActiveShake()` 两个只读 getter 供跳帧判定使用。

### 12.3 内存与生命周期

- **触摸取消**：`WechatTouchApi` 新增可选 `onTouchCancel` / `offTouchCancel`；来电、系统手势条、消息横幅取消触摸时只复位 `dragging = false`（**不发球**），避免后续移动不再控板的卡死。
- **窗口信息回退**：`wx.getWindowInfo` 改为可选，新增 `getSystemInfoSync` 回退；两者皆缺时返回保守默认值 `{ 375×667, dpr 1, 安全区 0 }` 且不抛异常。
- **内存告警 → GC**：新增可选 `onMemoryWarning` / `offMemoryWarning` / `triggerGC`；告警时先触发宿主 GC 再通知订阅者，微信外壳收到后执行 `releaseMemory()`（触发 GC + 清空脏砖 + 释放瞄准快照 + 强制补画一帧）；**切关时也会主动触发一次 GC**。
- **版本更新**：新增可选 `getUpdateManager()`，在 `onUpdateReady` 时调用 `applyUpdate()`（`onUpdateFailed` 忽略）。

### 12.4 与 §2 合规红线的对照

| 红线 | 本轮状态 |
| :--- | :--- |
| 主包 < 4MB、核心 JS 150~300KB | ✅ `dist-wechat/game.js` 实测 **175.37KB**（179583 字节） |
| 产物禁 `document.` / `window.` / `HTMLCanvasElement` / `localStorage` / `eval(` / `new Function(` | ✅ 6 条禁用串全部未命中 |
| 切后台自动 PAUSED + 音频挂起 | ✅ 保持；新增打断结束监听补上恢复路径 |
| 顶部避开右上角胶囊 | ✅ 保持（CP1 的真实胶囊坐标映射） |
| 底部 Banner 预留与挡板操作线 | ✅ 保持 |
| 真机性能（发热 / 内存 / 更新） | ✅ 本轮补齐 DPR 封顶、静止跳帧、内存告警 GC、更新自动应用 |

### 12.5 已知限制（如实说明）

1. **仍未做真机验证**：本轮证据仍是「Node 伪宿主 + Playwright E2E + 打包产物纯净度 + 体积守门」；`'interrupted'` 状态、DPR 封顶、`onTouchCancel`、`onMemoryWarning`、`getUpdateManager` 在真实机型上的行为需要真机复核（尤其 `'interrupted'` 是否是微信 WebAudio 的实际取值，不同基础库版本可能有差异，当前实现按「非 running 非 closed 即恢复」的宽松口径兼容）。
2. **跳帧只省呈现，不省逻辑**：静止帧仍会推进引擎与事件队列（保持状态可判定），只跳过一次全屏缩放 blit。
3. **更新自动应用的失败路径未上报**：`onUpdateFailed` 目前静默忽略，真机排障时建议接入日志。
4. **内存告警只做 GC 提示，不做降级**：低内存时不会自动降画质或停特效（当前画面策略本身已是增量重绘）。

### 12.6 本轮实测

- 新增单测 **22 例**（audio 7 + wechat 7 + platform 8），总计 **406 例全绿**（修复前 384 例）。
- E2E **9 条全绿**（微信端改动不影响 Web 端链路）。
- `npm run lint` 零报错；`npm run bench` 199 球 / 3000 帧，平均 0.000ms、P95 0.000ms、最大 0.006ms、无 NaN。
- `npm run test:bot` **17/20 通关、最低破砖率 70.2%（第 09 关）、无 NaN 无 LOST**，与 V1 基线一致。
- `npm run build`：index.html 4.79KB（gzip 1.70KB）/ CSS 12.02KB（gzip 3.30KB）/ JS 189.26KB（gzip 56.30KB）。
- `npm run build:wechat`：`dist-wechat/game.js` **175.37KB**，6 条禁用串零命中。
- 内核纯净度：`src/game/core/` 禁用词命中 **0**。

---

## 13. 微信开发者工具真机预检修复轮落地记录（2026-12-10）

### 13.1 现象与根因

微信开发者工具 **2.02（基础库 3.18.2）** 在真机预检阶段拦截打包产物：

```
[ game.json 文件内容错误 ] game.json: ["openDataContext"] 不能为 ''
```

根因是**打包配置**而非游戏代码：`scripts/build-wechat.ts` 的 `GAME_JSON` 声明了三个**从未使用的空占位字段** —— `workers: ""`、`openDataContext: ""`、`subpackages: []`。开发者工具要求 `game.json` 的路径类字段「要么不写、要么写合法路径」，空字符串即判为配置错误（空 `subpackages` 同属无意义占位）。此前所有门禁都只校验 `game.js` 的体积与禁用串，**从不校验 `game.json`**，所以这条错误一路漏到真机预检。

### 13.2 修复内容

| 项 | 内容 | 位置 |
| :--- | :--- | :--- |
| 1 | `game.json` 精简为只保留实际使用的字段：`deviceOrientation` / `showStatusBar` / `networkTimeout` | `src/wechat/wechatPackConfig.ts` → `WECHAT_GAME_JSON` |
| 2 | 新增空字符串路径字段检测（顶层 / 嵌套 / 数组元素全覆盖）与空 `subpackages` 占位检测 | `src/wechat/wechatPackConfig.ts` → `findEmptyStringFields()` / `collectGameJsonViolations()` |
| 3 | 打包守门新增第 4 条：回读**写盘后的真实产物** `game.json` 校验，违规即退出码 1 | `scripts/build-wechat.ts` |
| 4 | CI 增加独立 grep 复核 `game.json` 空字符串值（防止绕过脚本手改产物） | `.github/workflows/ci.yml` |
| 5 | 12 例单测钉死规则 | `src/wechat/__tests__/wechat_pack_config.test.ts` |

打包产物 `dist-wechat/game.json` 现为：

```json
{
  "deviceOrientation": "portrait",
  "showStatusBar": false,
  "networkTimeout": {
    "request": 10000
  }
}
```

### 13.3 与 §2 合规红线的对照

| 红线 | 本轮状态 |
| :--- | :--- |
| 产物零禁用串（`document.` / `window.` / `eval(` 等） | ✅ 6 条零命中（不变） |
| 主包体积 150~300KB | ✅ `dist-wechat/game.js` **175.37KB**（不变） |
| 配置字段不得含空占位 | ✅ 本轮新增守门，脚本 + CI 双层拦截 |
| 真机预检可导入 | ✅ 阻断本次报错的配置项已移除（仍需真机复核其余机型/基础库组合） |

### 13.4 已知限制（如实说明）

1. **仍未做真机验证**：本轮修的是开发者工具已明确报出的配置错误，修复后是否还有其他基础库版本的 `game.json` 校验差异（如 `libVersion` 侧），需真机复核。
2. **只覆盖 `game.json`**：`project.config.json` 的 `libVersion`（当前 `3.5.0`）与工具侧默认基础库（用户环境为 3.18.2）未做同步，属工具设置而非产物配置，本轮未改。
3. **CI 复核是 grep 而非 schema 校验**：能拦住「空字符串值」这一类错误，但不做完整 `game.json` schema 校验（无官方 schema 可依）。

### 13.5 本轮实测

- 新增单测 **12 例**，总计 **418 例全绿**（修复前 406 例）。
- `npm run lint` 零报错；`npm run build:wechat` 守门全过（新增日志「game.json 空字符串字段：无（通过）」）。
- 守门有效性：临时回退注入 `workers: ""` / `openDataContext: ""` → 守门报「命中（失败）2 处」且**退出码 1**；恢复后重新打包通过。
- CI grep 规则：坏 `game.json` 命中、正常产物未命中（无误报）。
- `npm run test:bot` **17/20 通关、最低破砖率 70.2%**，与 V1 基线一致。

---

## 14. 发布前自检清单（2026-12-11）

> 目的：把「能不能提审」拆成**机器能验的**（打包守门 / 伪宿主回归）与**必须人工做的**（平台资质 / 真机实测）两类，逐项打勾。

### 14.1 发布构建（机器可验）

```bash
WECHAT_APPID=wx................ \
WECHAT_REWARDED_AD_UNIT_ID=adunit-................ \
npm run build:wechat:release
```

| 守门项 | 说明 |
| :--- | :--- |
| 产物体积 | `game.js` < 500KB（目标区间 150~300KB，**当前已超出目标上沿，见 §14.4**） |
| 禁用串 | `document.` / `window.` / `HTMLCanvasElement` / `localStorage` / `eval(` / `new Function(` 零命中 |
| `game.json` | 不含空字符串路径字段、不含空占位数组 |
| **发布配置** | AppID 与激励视频广告位 ID 只要还是占位符（`touristappid` / `adunit-brick-fission-rewarded`）就**直接失败** |

开发构建 `npm run build:wechat` 不检查发布配置（方便本地预览）。

### 14.2 平台侧待办（人工，必须在微信公众平台完成）

1. 小游戏 **AppID**（个人 / 企业主体）与**类目资质**（按后台当期要求准备软著 / 版号等材料）。
2. **ICP 备案**（小游戏同样需要）。
3. 《**用户隐私保护指引**》配置（本项目只用本地存储、无网络请求、不收集个人身份信息，按实际勾选即可）。
4. **流量主**开通 + 创建**激励视频广告位**，把广告位 ID 填进 `WECHAT_REWARDED_AD_UNIT_ID`。
5. **客服**开通（否则端内「联系客服」会回退到「帮助与反馈」文本弹窗）。
6. 分享卡片图（端内已改为**用当前游戏画面实时导出**作为分享图，失败自动回退为无图）。

### 14.3 真机自检清单（人工，**尚未执行**）

> 代码侧只能证明「逻辑与布局在伪宿主里自洽」，**真机表现必须实测**。建议 iOS + Android 各一台（含一台低端机）。

| # | 检查项 | 通过标准 |
| :--- | :--- | :--- |
| 1 | 启动与首屏 | 无白屏 / 无报错弹窗；标题页完整显示 |
| 2 | 触摸控板 | 手指拖动跟手，无「松手后挡板还在跑」的死锁 |
| 3 | 瞄准发球 | READY_AIM 阶段拖动瞄准、松手发球正常 |
| 4 | 顶部安全区 | 顶栏与效果徽章不被右上角胶囊遮挡，也不压第 1 排砖 |
| 5 | 底部安全区 | 无 Banner 时挡板操作区不被 Home Indicator 吞掉；有 Banner 时热区整体上移 |
| 6 | 掉落胶囊 | 胶囊可见、下落流畅、接住/漏接反馈正确；惩罚胶囊可辨认 |
| 7 | 效果叠加 | 同类接住刷新时长并 +1 层；到期后徽章消失、参数恢复 |
| 8 | 音频 | BGM / 音效正常；切后台自动暂停、回前台可恢复（iOS 打断场景重点测） |
| 9 | 帧率 | 后期关卡多球 + 多胶囊同屏时保持流畅（低端机重点测） |
| 10 | 内存 | 连续切关 10 次无明显增长、无崩溃（预烘焙层较多） |
| 11 | 弹窗 | 设置 / 隐私 / 帮助 / 结算 / 选关 弹窗布局正常，按钮可点 |
| 12 | 分享 | 挑战码分享卡片带图；点开能带参进入对应关卡 |
| 13 | 激励广告 | 复活 / 双倍金币能拉起广告并正确回调（未开通流量主时走失败分支不崩溃） |
| 14 | 新手引导 | 首次进入第 1 关出现提示，流程走完后不再出现；提示条不被右上角胶囊 / 顶栏 / Banner 遮挡 |
| 15 | 隐私 / 客服 | 设置面板「隐私政策」「联系客服」可点；宿主能力可用时拉起微信原生页，不可用时回退内置文本弹窗且**不含任何联系方式** |
| 16 | 分享图 | 结算后分享卡片带游戏画面截图；导出失败时静默回退为无图，分享本身不失败 |

### 14.4 已知未做 / 风险（如实说明）

1. **真机验证未做**（见 §14.3），这是提审前最大的未知项。
2. `dist-wechat/game.js` 已超出 150~300KB 目标区间（当前约 331KB，仍远低于 500KB 硬上限）；后续继续加内容前应考虑**关卡数据分包**。
3. 无排行榜 / 无云存档 / 无错误上报；挑战码无服务端校验，理论上可伪造。
4. Banner 广告未接入（只预留了安全高度）。
5. **胶囊只靠颜色区分奖惩**：奖励为青 / 金两套配色、惩罚为绯红 / 紫两套配色，
   紫色惩罚与青色奖励同属冷色，色弱玩家容易误判。引导与帮助文案已按**四色**如实说明，
   但更稳妥的做法是给惩罚胶囊加**形状**区分（如锯齿外沿），属后续体验优化。
6. **隐私 / 帮助文案两端各存一份**（Web 在 `src/app/LegalPanel.ts`，微信在 `src/wechat/main.ts`），
   平台差异（微信有激励视频广告、Web 为模拟窗口）确实需要不同措辞，但结构与口径容易漂移，
   后续若再改文案需同步两处。
