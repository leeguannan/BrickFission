/**
 * Level Studio 可视化工作台控制器（DOM 层）。
 *
 * 功能（docs/03 §4 + 设计器可用性补齐）：
 *   1. 画笔编辑（普通砖/钢墙/橡皮/特殊砖）+ 左右/四象限镜像；
 *   2. 汉字/PNG 一键导入（正负空间），底层走 levels 生成器；
 *   3. 实时评分（DifficultyScorer）与死区/封门提示；
 *   4. 一键注入引擎试玩、JSON 导出；
 *   5. **本地关卡库**：保存 / 列表 / 载入 / 删除 / 重命名（localStorage 不可用时降级为仅本次会话）；
 *   6. **JSON 导入**：与导出严格互逆，非法数据给中文原因；
 *   7. **挑战码**：一键生成 + 复制（Web → 微信端的搬运通道）。
 *
 * 纯逻辑在 studioModel / levelLibrary / levelStorage / studioTransfer / studioValidation，
 * DOM/canvas 隔离在本文件；全程 createElement，不做 HTML 字符串注入。
 */
import { DEFAULT_BRICK_COLORS, DEFAULT_COLS, DEFAULT_ROWS } from '../game/core/constants.js';
import type { BrickCell, LevelRuntimeConfig } from '../game/core/types.js';
import {
  DEFAULT_MECHANICS,
  fromBinaryGrid,
  type BinaryGrid,
  type SpaceMode,
} from '../game/levels/LevelGenerators.js';
import {
  toRuntimeConfig,
  decodeRLE,
  type LevelDefinition,
  type LevelMechanicsConfig,
} from '../game/levels/LevelSchema.js';
import { STEP2_DEMO_LEVEL } from '../game/levels/step2DemoLevel.js';
import { getStep3Level } from '../game/levels/step3Levels.js';
import { scoreLevel, type ScoreResult } from '../game/levels/DifficultyScorer.js';
import { rasterizeImageFileToBinary, rasterizeTextToBinary } from './imageRasterize.js';
import {
  clearGrid,
  countTiles,
  createStudioState,
  createStudioStateFromCells,
  paintAt,
  resizeStudioState,
  toDefinition,
  type MirrorMode,
  type StudioState,
  type StudioTool,
} from './studioModel.js';
import {
  createLevelId,
  createLevelRecord,
  suggestLevelName,
  type StudioLevelRecord,
} from './levelLibrary.js';
import { LevelLibraryStore, resolveStorageBackend } from './levelStorage.js';
import {
  challengeCodeFromDocument,
  documentFromState,
  exportDocumentJson,
  importDocumentJson,
  type StudioDocument,
} from './studioTransfer.js';
import { validateStudioDocument, type StudioValidationResult } from './studioValidation.js';

/** 每格显示像素（逻辑网格放大绘制）。 */
const CELL_PX = 12;

/**
 * 工作台可选的网格尺寸（与内置 40 关的五档格宽一致）。
 *
 * 格宽 = `min(ARENA_WIDTH / cols, ARENA_HEIGHT / rows)`：列数越少砖越大。
 */
const STUDIO_GRID_TIERS: readonly { cols: number; rows: number; cell: number }[] = [
  { cols: 28, rows: 24, cell: 24 },
  { cols: 30, rows: 30, cell: 22 },
  { cols: 32, rows: 30, cell: 21 },
  { cols: 33, rows: 33, cell: 20 },
  { cols: 42, rows: 38, cell: 16 },
];
const STUDIO_LEVEL_ID = 'studio-custom';
const STUDIO_LEVEL_NAME = '工作室自定义关卡';

export interface StudioCallbacks {
  /** 一键试玩：把自定义关卡的运行时配置注入游戏。 */
  onPlay: (config: LevelRuntimeConfig) => void;
  /** 关闭工作台。 */
  onClose: () => void;
}

export class StudioController {
  private readonly callbacks: StudioCallbacks;
  private state: StudioState;
  private tool: StudioTool = 'NORMAL';
  private overlay: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private painting = false;
  private scoreOutput: HTMLElement | null = null;
  private tileCounter: HTMLElement | null = null;
  private textInput: HTMLInputElement | null = null;
  private fileInput: HTMLInputElement | null = null;
  private modeSelect: HTMLSelectElement | null = null;
  /** 网格尺寸下拉框（切换后砖块大小随之改变）。 */
  private gridSelect: HTMLSelectElement | null = null;
  /** 本地关卡库（localStorage 不可用时自动降级为仅本次会话）。 */
  private readonly library: LevelLibraryStore;
  /** 当前设计名称（导出 JSON 与保存到关卡库都用它）。 */
  private documentName: string = STUDIO_LEVEL_NAME;
  /** 当前设计的机制配置（导入时按 JSON 里的内容覆盖）。 */
  private documentMechanics: LevelMechanicsConfig = DEFAULT_MECHANICS;
  /** 关卡库列表容器。 */
  private libraryList: HTMLElement | null = null;
  /** 关卡库存储状态提示。 */
  private libraryStatus: HTMLElement | null = null;
  /** 关卡名称输入框（保存 / 导出共用的当前名称）。 */
  private nameInput: HTMLInputElement | null = null;
  /** JSON 粘贴框。 */
  private importArea: HTMLTextAreaElement | null = null;
  /** JSON 文件选择框。 */
  private importFileInput: HTMLInputElement | null = null;
  /** 校验反馈区。 */
  private validationOutput: HTMLElement | null = null;
  /** 挑战码展示框。 */
  private challengeField: HTMLInputElement | null = null;
  /** 挑战码说明。 */
  private challengeHint: HTMLElement | null = null;
  /** 最近一次生成的挑战码（复制按钮用）。 */
  private challengeCode: string | null = null;
  /** 正在重命名的记录 ID（非空时列表里显示重命名输入框）。 */
  private renamingId: string | null = null;
  /** 保存记录时用的序号（保证同毫秒内连存不撞 ID）。 */
  private saveSeq = 0;

  constructor(callbacks: StudioCallbacks) {
    this.callbacks = callbacks;
    this.state = createStudioState(DEFAULT_COLS, DEFAULT_ROWS);
    this.library = new LevelLibraryStore(resolveStorageBackend());
  }

  /** 构建并挂载全屏工作台覆盖层。 */
  open(): void {
    if (this.overlay) return;
    const overlay = el('div', 'studio-overlay');
    const panel = el('div', 'studio-panel');

    panel.appendChild(this.buildHeader());
    const body = el('div', 'studio-body');
    body.appendChild(this.buildEditor());
    body.appendChild(this.buildControls());
    panel.appendChild(body);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    this.overlay = overlay;
    this.redraw();
    this.updateCounter();
  }

  close(): void {
    window.removeEventListener('pointerup', this.onPointerUp);
    if (this.overlay && this.overlay.parentNode) {
      this.overlay.parentNode.removeChild(this.overlay);
    }
    this.overlay = null;
    this.canvas = null;
    this.ctx = null;
    this.painting = false;
  }

  /* ---------------- DOM 构建 ---------------- */

  private buildHeader(): HTMLElement {
    const header = el('div', 'studio-header');
    const title = el('div', 'studio-title');
    title.textContent = 'Level Studio 关卡工作台';
    const closeBtn = el('button', 'studio-btn');
    closeBtn.textContent = '关闭 ✕';
    closeBtn.addEventListener('click', () => {
      this.close();
      this.callbacks.onClose();
    });
    header.appendChild(title);
    header.appendChild(closeBtn);
    return header;
  }

  private buildEditor(): HTMLElement {
    const wrap = el('div', 'studio-editor-wrap');
    const canvas = document.createElement('canvas');
    canvas.className = 'studio-canvas';
    canvas.width = this.state.cols * CELL_PX;
    canvas.height = this.state.rows * CELL_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Studio 无法创建画布上下文');
    this.canvas = canvas;
    this.ctx = ctx;

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', this.onPointerUp);
    wrap.appendChild(canvas);
    return wrap;
  }

  private buildControls(): HTMLElement {
    const controls = el('div', 'studio-controls');

    // 工具选择
    controls.appendChild(section('笔刷工具'));
    const toolRow = el('div', 'studio-row');
    for (const tool of [
      ['NORMAL', '普通砖'],
      ['STEEL', '钢墙'],
      ['ERASE', '橡皮'],
      ['BOMB', '炸弹'],
      ['PRISM', '棱镜'],
      ['CORE', '核心'],
    ] as Array<[StudioTool, string]>) {
      const btn = el('button', 'studio-btn studio-tool') as HTMLButtonElement;
      btn.dataset.tool = tool[0];
      btn.textContent = tool[1];
      btn.addEventListener('click', () => this.selectTool(tool[0], btn));
      toolRow.appendChild(btn);
    }
    controls.appendChild(toolRow);

    // 镜像模式
    controls.appendChild(section('镜像模式'));
    const mirrorRow = el('div', 'studio-row');
    for (const mirror of [
      ['NONE', '不镜像'],
      ['HORIZONTAL', '左右镜像'],
      ['QUAD', '四象限'],
    ] as Array<[MirrorMode, string]>) {
      const btn = el('button', 'studio-btn studio-mirror') as HTMLButtonElement;
      btn.dataset.mirror = mirror[0];
      btn.textContent = mirror[1];
      btn.addEventListener('click', () => this.selectMirror(mirror[0], btn));
      mirrorRow.appendChild(btn);
    }
    controls.appendChild(mirrorRow);

    // 网格尺寸（决定砖块大小：格宽 = min(672/cols, 660/rows)）
    controls.appendChild(section('网格尺寸（砖块大小）'));
    const gridWrap = el('label', 'studio-labeled');
    const gridText = el('span', 'studio-label');
    gridText.textContent = '网格';
    const gridSelect = document.createElement('select');
    gridSelect.className = 'studio-select';
    STUDIO_GRID_TIERS.forEach((tier, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `${tier.cols}×${tier.rows}（砖宽 ${tier.cell}px）`;
      gridSelect.appendChild(opt);
    });
    gridSelect.addEventListener('change', () => {
      const tier = STUDIO_GRID_TIERS[Number(gridSelect.value)];
      if (!tier) return;
      this.state = resizeStudioState(this.state, tier.cols, tier.rows);
      this.resizeCanvas();
      this.redraw();
      this.updateCounter();
      this.flashMessage(`网格已切换为 ${tier.cols}×${tier.rows}（砖宽 ${tier.cell}px）`);
    });
    gridWrap.appendChild(gridText);
    gridWrap.appendChild(gridSelect);
    controls.appendChild(gridWrap);
    this.gridSelect = gridSelect;
    this.syncGridSelect();

    // 血量与颜色
    const propRow = el('div', 'studio-row');
    propRow.appendChild(labeledSelect('血量', ['1', '2', '3', '4'], (v) => {
      this.state.selectedHp = Number(v);
    }));
    const colorOptions = DEFAULT_BRICK_COLORS.map((_, i) => `颜色 ${i + 1}`);
    propRow.appendChild(labeledSelect('颜色', colorOptions, (v) => {
      this.state.selectedColorIndex = Number(v);
    }));
    controls.appendChild(propRow);

    // 汉字导入
    controls.appendChild(section('汉字 / 文本导入'));
    this.textInput = el('input', 'studio-input') as HTMLInputElement;
    this.textInput.type = 'text';
    this.textInput.placeholder = '输入汉字，如：碎砖';
    controls.appendChild(this.textInput);
    controls.appendChild(this.buildImportRow('生成汉字关卡', () => this.importText()));

    // PNG 导入
    controls.appendChild(section('PNG 图片导入'));
    this.fileInput = el('input', 'studio-file') as HTMLInputElement;
    this.fileInput.type = 'file';
    this.fileInput.accept = 'image/png,image/*';
    controls.appendChild(this.fileInput);
    controls.appendChild(this.buildImportRow('生成图片关卡', () => void this.importImage()));

    // 正负空间模式
    this.modeSelect = el('select', 'studio-select') as HTMLSelectElement;
    for (const mode of [
      ['POSITIVE', '正空间（笔画为砖）'],
      ['NEGATIVE', '负空间（镂空成形）'],
    ] as Array<[SpaceMode, string]>) {
      const opt = document.createElement('option');
      opt.value = mode[0];
      opt.textContent = mode[1];
      this.modeSelect.appendChild(opt);
    }
    controls.appendChild(this.modeSelect);

    // 本地关卡库：设计成果的沉淀处（localStorage 不可用时降级为仅本次会话）
    controls.appendChild(section('关卡库（本地保存）'));
    this.libraryStatus = el('div', 'studio-counter');
    this.libraryStatus.textContent = this.library.persistent
      ? '已启用浏览器本地存储：关卡会跨会话保留'
      : '浏览器本地存储不可用：关卡仅在本次会话内有效';
    controls.appendChild(this.libraryStatus);
    this.nameInput = el('input', 'studio-input') as HTMLInputElement;
    this.nameInput.type = 'text';
    this.nameInput.placeholder = '关卡名称，如：碎砖挑战';
    this.nameInput.value = this.documentName;
    controls.appendChild(this.nameInput);
    controls.appendChild(this.buildImportRow('保存当前设计到关卡库', () => this.saveToLibrary()));
    this.libraryList = el('div', 'studio-library');
    controls.appendChild(this.libraryList);
    this.renderLibraryList();

    // JSON 导入 / 导出
    controls.appendChild(section('导入 / 导出 JSON'));
    this.importArea = el('textarea', 'studio-input studio-textarea') as HTMLTextAreaElement;
    this.importArea.rows = 3;
    this.importArea.placeholder = '在此粘贴导出的关卡 JSON';
    controls.appendChild(this.importArea);
    this.importFileInput = el('input', 'studio-file') as HTMLInputElement;
    this.importFileInput.type = 'file';
    this.importFileInput.accept = 'application/json,.json';
    controls.appendChild(this.importFileInput);
    const importRow = el('div', 'studio-row');
    importRow.appendChild(actionButton('导入 JSON（粘贴内容）', () => this.importJsonFromText()));
    importRow.appendChild(actionButton('从 JSON 文件导入', () => void this.importJsonFromFile()));
    controls.appendChild(importRow);

    // 挑战码：Web → 微信端的搬运通道
    controls.appendChild(section('挑战码（分享到微信端）'));
    const challengeRow = el('div', 'studio-row');
    challengeRow.appendChild(actionButton('生成挑战码', () => this.generateChallengeCode()));
    challengeRow.appendChild(actionButton('复制挑战码', () => void this.copyChallengeCode()));
    controls.appendChild(challengeRow);
    this.challengeField = el('input', 'studio-input') as HTMLInputElement;
    this.challengeField.readOnly = true;
    this.challengeField.placeholder = '点击「生成挑战码」后在此显示';
    controls.appendChild(this.challengeField);
    this.challengeHint = el('div', 'studio-counter');
    this.challengeHint.textContent = '挑战码只携带砖块布局，不含配色与机制配置';
    controls.appendChild(this.challengeHint);

    // 评分与操作
    controls.appendChild(section('评分与操作'));
    const actionRow = el('div', 'studio-row studio-actions');
    actionRow.appendChild(actionButton('自动评分', () => this.runScore()));
    actionRow.appendChild(actionButton('清空', () => {
      clearGrid(this.state);
      this.redraw();
      this.updateCounter();
    }));
    actionRow.appendChild(actionButton('一键试玩', () => this.play()));
    actionRow.appendChild(actionButton('导出 JSON', () => this.exportJson()));
    actionRow.appendChild(actionButton('载入 Step2 演示关', () => this.loadStep2Demo()));
    actionRow.appendChild(actionButton('载入 Step3 演示关', () => this.loadStep3Demo()));
    controls.appendChild(actionRow);

    this.tileCounter = el('div', 'studio-counter');
    controls.appendChild(this.tileCounter);
    this.scoreOutput = el('div', 'studio-score');
    controls.appendChild(this.scoreOutput);
    this.validationOutput = el('div', 'studio-score studio-validation');
    controls.appendChild(this.validationOutput);

    this.selectTool('NORMAL', toolRow.querySelector('[data-tool="NORMAL"]') as HTMLButtonElement);
    this.selectMirror('NONE', mirrorRow.querySelector('[data-mirror="NONE"]') as HTMLButtonElement);
    return controls;
  }

  private buildImportRow(label: string, onClick: () => void): HTMLElement {
    const row = el('div', 'studio-row');
    row.appendChild(actionButton(label, onClick));
    return row;
  }

  /* ---------------- 交互 ---------------- */

  private selectTool(tool: StudioTool, btn: HTMLButtonElement): void {
    this.tool = tool;
    this.markActive('.studio-tool', btn);
  }

  private selectMirror(mirror: MirrorMode, btn: HTMLButtonElement): void {
    this.state.mirror = mirror;
    this.markActive('.studio-mirror', btn);
  }

  private markActive(selector: string, active: HTMLButtonElement): void {
    const root = this.overlay;
    if (!root) return;
    root.querySelectorAll(selector).forEach((node) => node.classList.remove('is-active'));
    active.classList.add('is-active');
  }

  private cellFromEvent(e: PointerEvent): { col: number; row: number } | null {
    const canvas = this.canvas;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * this.state.cols);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * this.state.rows);
    if (col < 0 || col >= this.state.cols || row < 0 || row >= this.state.rows) return null;
    return { col, row };
  }

  private onPointerDown(e: PointerEvent): void {
    this.painting = true;
    canvasSetPointerCapture(this.canvas, e);
    const cell = this.cellFromEvent(e);
    if (cell) {
      paintAt(this.state, cell.col, cell.row, this.tool);
      this.redraw();
      this.updateCounter();
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.painting) return;
    const cell = this.cellFromEvent(e);
    if (cell) {
      paintAt(this.state, cell.col, cell.row, this.tool);
      this.redraw();
      this.updateCounter();
    }
  }

  private readonly onPointerUp = (): void => {
    this.painting = false;
  };

  /* ---------------- 导入 / 评分 / 试玩 / 导出 ---------------- */

  private currentSpaceMode(): SpaceMode {
    return (this.modeSelect?.value as SpaceMode) ?? 'POSITIVE';
  }

  private applyBinary(binary: BinaryGrid): void {
    const def = fromBinaryGrid(binary, {
      id: STUDIO_LEVEL_ID,
      name: STUDIO_LEVEL_NAME,
      cols: this.state.cols,
      rows: this.state.rows,
      mode: this.currentSpaceMode(),
      frame: true,
    });
    this.loadDefinition(def);
  }

  private importText(): void {
    const text = this.textInput?.value ?? '';
    try {
      const binary = rasterizeTextToBinary(text, this.state.cols, this.state.rows);
      this.applyBinary(binary);
      this.flashMessage(`已按「${this.currentSpaceMode()}」生成汉字关卡`);
    } catch (err) {
      this.flashMessage((err as Error).message, true);
    }
  }

  private async importImage(): Promise<void> {
    const file = this.fileInput?.files?.[0];
    if (!file) {
      this.flashMessage('请先选择 PNG 图片', true);
      return;
    }
    try {
      const binary = await rasterizeImageFileToBinary(file, this.state.cols, this.state.rows);
      this.applyBinary(binary);
      this.flashMessage(`已按「${this.currentSpaceMode()}」生成图片关卡`);
    } catch (err) {
      this.flashMessage(`图片导入失败: ${(err as Error).message}`, true);
    }
  }

  private loadDefinition(def: LevelDefinition): void {
    // 用生成结果重建编辑状态，保留当前镜像/笔刷设置。
    const runtime = toRuntimeConfig(def);
    const cells = runtime.cells;
    if (!cells) throw new Error('生成关卡缺少 cells 数据');
    const mirror = this.state.mirror;
    const selectedHp = this.state.selectedHp;
    const selectedColorIndex = this.state.selectedColorIndex;
    this.state = {
      cols: def.cols,
      rows: def.rows,
      cells: cells.map((c) => ({ ...c })),
      mirror,
      selectedHp,
      selectedColorIndex,
    };
    this.resizeCanvas();
    this.redraw();
    this.updateCounter();
  }

  private runScore(): void {
    try {
      const def = toDefinition(this.state, STUDIO_LEVEL_ID, this.currentName(), this.documentMechanics);
      const result: ScoreResult = scoreLevel(def);
      const b = result.breakdown;
      this.scoreOutput!.replaceChildren(); // 红线：不用 HTML 字符串注入，统一用 DOM API 清空
      const lines = [
        `综合难度：${result.totalScore}（${result.tier}）`,
        `可破坏砖：${result.breakableCount}　钢墙遮挡：${(result.steelOcclusionRatio * 100).toFixed(1)}%`,
        `20 秒盲测清砖率：${(result.simBreakRate20s * 100).toFixed(1)}%　耗时 ${b.simElapsedMs.toFixed(1)}ms`,
        `死区警告：${result.hasDeadZoneWarning ? '是 ⚠' : '否'}　发球线封死：${b.launchLineBlocked ? '是 ⚠' : '否'}`,
        `死区砖数：${b.deadZoneBrickCount}　底部入口宽：${b.entranceWidth} 格`,
      ];
      for (const line of lines) {
        const div = el('div', result.hasDeadZoneWarning || b.launchLineBlocked ? 'studio-warn' : '');
        div.textContent = line;
        this.scoreOutput!.appendChild(div);
      }
    } catch (err) {
      this.flashMessage(`评分失败: ${(err as Error).message}`, true);
    }
  }

  private play(): void {
    try {
      const def = toDefinition(this.state, STUDIO_LEVEL_ID, this.currentName(), this.documentMechanics);
      const config = toRuntimeConfig(def);
      this.close();
      this.callbacks.onPlay(config);
    } catch (err) {
      this.flashMessage(`无法试玩: ${(err as Error).message}`, true);
    }
  }

  /** 载入 Step 2 特殊砖演示关（炸弹 / 棱镜 / 核心），用于快速体验与教学。 */
  private loadStep2Demo(): void {
    const def = STEP2_DEMO_LEVEL;
    const { cells } = decodeRLE(def.rleGrid, def.cols, def.rows, def.palette);
    const next = createStudioStateFromCells(def.cols, def.rows, cells);
    next.mirror = this.state.mirror;
    this.state = next;
    this.redraw();
    this.updateCounter();
    this.flashMessage('已载入 Step 2 特殊砖演示关');
  }

  /** 载入 Step 3 轻肉鸽演示关（三选一词条 + 掉落砖）。 */
  private loadStep3Demo(): void {
    const def = getStep3Level(0);
    // 走运行时配置（cells 路径）以保留 `dropTag`（三选一掉落标记）。
    const cells = toRuntimeConfig(def).cells ?? [];
    const next = createStudioStateFromCells(def.cols, def.rows, cells);
    next.mirror = this.state.mirror;
    this.state = next;
    this.redraw();
    this.updateCounter();
    this.flashMessage('已载入 Step 3 轻肉鸽演示关');
  }

  private exportJson(): void {
    const doc = this.currentDocument();
    const check = validateStudioDocument(doc);
    this.showValidation(check);
    if (!check.ok) {
      this.flashMessage('导出已阻止：请先修复下方列出的校验错误', true);
      return;
    }
    const result = exportDocumentJson(doc);
    if (!result.ok) {
      this.flashMessage(result.error, true);
      return;
    }
    try {
      const blob = new Blob([result.value], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${safeFileName(this.currentName())}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      this.flashMessage('已导出 JSON 文件');
    } catch (err) {
      this.flashMessage(`导出失败: ${(err as Error).message}`, true);
    }
  }

  /* ---------------- 关卡库（保存 / 列表 / 载入 / 删除 / 重命名） ---------------- */

  /** 当前编辑状态 → 关卡文档（名称取输入框，机制沿用当前文档配置）。 */
  private currentDocument(): StudioDocument {
    return documentFromState(
      this.state,
      STUDIO_LEVEL_ID,
      this.currentName(),
      this.documentMechanics,
    );
  }

  /** 当前关卡名称：输入框优先，其次沿用文档名。 */
  private currentName(): string {
    const typed = (this.nameInput?.value ?? '').trim();
    return typed || this.documentName || STUDIO_LEVEL_NAME;
  }

  /** 保存当前设计到关卡库（校验不通过时阻止保存）。 */
  private saveToLibrary(): void {
    const doc = this.currentDocument();
    const check = validateStudioDocument(doc);
    this.showValidation(check);
    if (!check.ok) {
      this.flashMessage('保存已阻止：请先修复下方列出的校验错误', true);
      return;
    }
    const typed = (this.nameInput?.value ?? '').trim();
    const name = typed || suggestLevelName(this.library.list());
    if (this.nameInput && !typed) this.nameInput.value = name;
    this.documentName = name;
    const savedAt = Date.now();
    this.saveSeq += 1;
    const record = createLevelRecord({
      id: createLevelId(savedAt, this.saveSeq),
      name,
      cols: doc.cols,
      rows: doc.rows,
      cells: doc.cells,
      savedAt,
    });
    const result = this.library.save(record);
    this.renderLibraryList();
    if (!result.persisted) {
      this.flashMessage(result.error ?? '关卡已加入关卡库（仅本次会话有效）', true);
      return;
    }
    this.flashMessage(`已保存关卡「${name}」到关卡库`);
  }

  /** 重绘关卡库列表。 */
  private renderLibraryList(): void {
    const list = this.libraryList;
    if (!list) return;
    list.replaceChildren();
    const records = this.library.list();
    if (records.length === 0) {
      const empty = el('div', 'studio-library-empty');
      empty.textContent = '关卡库为空：设计好一张图后点「保存当前设计到关卡库」';
      list.appendChild(empty);
      return;
    }
    for (const record of records) list.appendChild(this.buildLibraryItem(record));
  }

  /** 关卡库条目（重命名时换成输入框 + 确定/取消）。 */
  private buildLibraryItem(record: StudioLevelRecord): HTMLElement {
    const item = el('div', 'studio-library-item');
    const info = el('div', 'studio-library-info');
    const actions = el('div', 'studio-row studio-library-actions');
    if (record.id === this.renamingId) {
      const input = el('input', 'studio-input studio-rename-input') as HTMLInputElement;
      input.type = 'text';
      input.value = record.name;
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') this.commitRename();
        else if (event.key === 'Escape') this.cancelRename();
      });
      info.appendChild(input);
      actions.appendChild(actionButton('确定', () => this.commitRename()));
      actions.appendChild(actionButton('取消', () => this.cancelRename()));
    } else {
      const name = el('div', 'studio-library-name');
      name.textContent = record.name;
      const meta = el('div', 'studio-library-meta');
      meta.textContent = `${record.cols}×${record.rows}　保存于 ${formatSavedAt(record.savedAt)}`;
      info.appendChild(name);
      info.appendChild(meta);
      actions.appendChild(actionButton('载入', () => this.loadFromLibrary(record.id)));
      actions.appendChild(actionButton('重命名', () => this.startRename(record.id)));
      actions.appendChild(actionButton('删除', () => this.deleteFromLibrary(record.id)));
    }
    item.appendChild(info);
    item.appendChild(actions);
    return item;
  }

  /** 进入重命名态（列表重绘为输入框）。 */
  private startRename(id: string): void {
    this.renamingId = id;
    this.renderLibraryList();
    const input = this.libraryList?.querySelector('.studio-rename-input');
    if (input instanceof HTMLInputElement) input.focus();
  }

  /** 提交重命名。 */
  private commitRename(): void {
    const id = this.renamingId;
    if (!id) return;
    const input = this.libraryList?.querySelector('.studio-rename-input');
    const name = (input instanceof HTMLInputElement ? input.value : '').trim();
    this.renamingId = null;
    if (!name) {
      this.flashMessage('关卡名称不能为空', true);
      this.renderLibraryList();
      return;
    }
    const result = this.library.rename(id, name);
    this.renderLibraryList();
    if (!result.ok) {
      this.flashMessage(result.error, true);
      return;
    }
    this.flashMessage(result.message ?? `已重命名为「${name}」`);
  }

  /** 放弃重命名。 */
  private cancelRename(): void {
    this.renamingId = null;
    this.renderLibraryList();
  }

  /** 删除一条已保存关卡。 */
  private deleteFromLibrary(id: string): void {
    const record = this.library.load(id);
    const result = this.library.remove(id);
    this.renderLibraryList();
    if (!result.persisted) {
      this.flashMessage(result.error ?? '已删除（仅本次会话有效）', true);
      return;
    }
    this.flashMessage(`已删除关卡「${record?.name ?? id}」`);
  }

  /** 从关卡库载入一条关卡到编辑器。 */
  private loadFromLibrary(id: string): void {
    const record = this.library.load(id);
    if (!record) {
      this.flashMessage('该关卡已不存在', true);
      return;
    }
    this.applyCellsToEditor(record.cols, record.rows, record.cells, record.name);
    this.flashMessage(`已载入关卡「${record.name}」`);
  }

  /** 把一份网格载入编辑器（保留笔刷与镜像设置）。 */
  private applyCellsToEditor(
    cols: number,
    rows: number,
    cells: readonly BrickCell[],
    name?: string,
  ): void {
    const next = createStudioStateFromCells(cols, rows, cells);
    next.mirror = this.state.mirror;
    next.selectedHp = this.state.selectedHp;
    next.selectedColorIndex = this.state.selectedColorIndex;
    this.state = next;
    if (name !== undefined) {
      this.documentName = name;
      if (this.nameInput) this.nameInput.value = name;
    }
    this.syncGridSelect();
    this.resizeCanvas();
    this.redraw();
    this.updateCounter();
  }

  /** 让网格下拉框反映当前网格尺寸（载入关卡 / 导入 JSON 后调用）。 */
  private syncGridSelect(): void {
    if (!this.gridSelect) return;
    const index = STUDIO_GRID_TIERS.findIndex(
      (tier) => tier.cols === this.state.cols && tier.rows === this.state.rows,
    );
    this.gridSelect.value = String(index >= 0 ? index : STUDIO_GRID_TIERS.length - 1);
  }

  /* ---------------- JSON 导入 ---------------- */

  /** 从粘贴框导入关卡 JSON。 */
  private importJsonFromText(): void {
    const text = this.importArea?.value ?? '';
    if (!text.trim()) {
      this.flashMessage('请先粘贴要导入的关卡 JSON', true);
      return;
    }
    this.applyImportedJson(text);
  }

  /** 从本地文件导入关卡 JSON。 */
  private async importJsonFromFile(): Promise<void> {
    const file = this.importFileInput?.files?.[0];
    if (!file) {
      this.flashMessage('请先选择 JSON 文件', true);
      return;
    }
    let text = '';
    try {
      text = await file.text();
    } catch (err) {
      this.flashMessage(`读取文件失败：${(err as Error).message}`, true);
      return;
    }
    this.applyImportedJson(text);
  }

  /** 导入关卡 JSON（非法数据给中文原因，不静默失败）。 */
  private applyImportedJson(text: string): void {
    const result = importDocumentJson(text);
    if (!result.ok) {
      this.flashMessage(result.error, true);
      return;
    }
    const doc = result.value;
    this.documentMechanics = doc.mechanics ?? DEFAULT_MECHANICS;
    this.applyCellsToEditor(doc.cols, doc.rows, doc.cells, doc.name);
    this.flashMessage(`已导入关卡「${doc.name}」（${doc.cols}×${doc.rows}）`);
  }

  /* ---------------- 挑战码 ---------------- */

  /** 生成挑战码（设计成果搬到微信端的唯一通道）。 */
  private generateChallengeCode(): void {
    const doc = this.currentDocument();
    const check = validateStudioDocument(doc);
    this.showValidation(check);
    if (!check.ok) {
      this.flashMessage('生成挑战码已阻止：请先修复下方列出的校验错误', true);
      return;
    }
    const result = challengeCodeFromDocument(doc);
    if (!result.ok) {
      this.flashMessage(result.error, true);
      return;
    }
    this.challengeCode = result.value;
    if (this.challengeField) this.challengeField.value = result.value;
    if (this.challengeHint) {
      this.challengeHint.textContent =
        `长度 ${result.value.length} 字符　可用 ?challenge=${result.value} 分享（只携带布局，不含配色与机制）`;
    }
    this.flashMessage('挑战码已生成，点「复制挑战码」带走');
  }

  /** 复制挑战码到剪贴板（不可用时回退为选中文本）。 */
  private async copyChallengeCode(): Promise<void> {
    const code = this.challengeCode ?? this.challengeField?.value ?? '';
    if (!code.trim()) {
      this.flashMessage('请先生成挑战码', true);
      return;
    }
    const scope = globalThis as { navigator?: Navigator };
    const clipboard = scope.navigator?.clipboard;
    if (clipboard && typeof clipboard.writeText === 'function') {
      try {
        await clipboard.writeText(code);
        this.flashMessage('挑战码已复制到剪贴板');
        return;
      } catch {
        // 非安全上下文 / 权限被拒：走下面的选中回退。
      }
    }
    this.challengeField?.select();
    this.flashMessage('剪贴板不可用：已选中挑战码，请按 Ctrl+C / ⌘C 手动复制');
  }

  /* ---------------- 校验反馈 ---------------- */

  /** 展示校验结果（错误列在最前，警告在后）。 */
  private showValidation(result: StudioValidationResult, blockedMessage?: string): void {
    const box = this.validationOutput;
    if (!box) return;
    box.replaceChildren();
    const lines: Array<{ text: string; className: string }> = [];
    if (blockedMessage) lines.push({ text: blockedMessage, className: 'studio-warn' });
    for (const error of result.errors) {
      lines.push({ text: `错误：${error}`, className: 'studio-warn' });
    }
    for (const warning of result.warnings) {
      lines.push({ text: `提示：${warning}`, className: 'studio-warn' });
    }
    if (result.difficulty) {
      lines.push({
        text: `难度评分：${result.difficulty.totalScore}（${result.difficulty.tier}）　可破坏砖 ${result.difficulty.breakableCount}`,
        className: 'studio-info',
      });
    }
    if (lines.length === 0) lines.push({ text: '校验通过', className: 'studio-info' });
    for (const line of lines) {
      const div = el('div', line.className);
      div.textContent = line.text;
      box.appendChild(div);
    }
  }

  /* ---------------- 渲染 ---------------- */

  private resizeCanvas(): void {
    if (!this.canvas) return;
    this.canvas.width = this.state.cols * CELL_PX;
    this.canvas.height = this.state.rows * CELL_PX;
  }

  private redraw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { cols, rows, cells } = this.state;
    ctx.clearRect(0, 0, cols * CELL_PX, rows * CELL_PX);
    // 背景
    ctx.fillStyle = '#0b1538';
    ctx.fillRect(0, 0, cols * CELL_PX, rows * CELL_PX);
    // 网格线
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) {
      ctx.moveTo(c * CELL_PX + 0.5, 0);
      ctx.lineTo(c * CELL_PX + 0.5, rows * CELL_PX);
    }
    for (let r = 0; r <= rows; r++) {
      ctx.moveTo(0, r * CELL_PX + 0.5);
      ctx.lineTo(cols * CELL_PX, r * CELL_PX + 0.5);
    }
    ctx.stroke();
    // 砖块
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = cells[r * cols + c]!;
        if (cell.role === 'EMPTY') continue;
        const x = c * CELL_PX + 1;
        const y = r * CELL_PX + 1;
        const size = CELL_PX - 2;
        if (cell.role === 'STEEL') {
          ctx.fillStyle = '#7d8594';
          ctx.fillRect(x, y, size, size);
        } else if (cell.role === 'BOMB' || cell.role === 'PRISM' || cell.role === 'CORE') {
          // 特殊砖：与普通砖靠「底色 + 徽记」区分，不靠纯色。
          ctx.fillStyle = SPECIAL_BRICK_STUDIO_FILL[cell.role];
          ctx.fillRect(x, y, size, size);
          ctx.fillStyle = SPECIAL_BRICK_STUDIO_MARK[cell.role];
          drawSpecialGlyph(ctx, cell.role, x, y, size);
        } else {
          ctx.fillStyle = DEFAULT_BRICK_COLORS[cell.colorIndex] ?? DEFAULT_BRICK_COLORS[0]!;
          ctx.fillRect(x, y, size, size);
        }
        if (cell.maxHp > 1) {
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(x + 1, y + size - 3, (size - 2) * (cell.hp / cell.maxHp), 2);
        }
      }
    }
  }

  private updateCounter(): void {
    if (!this.tileCounter) return;
    const { breakable, steel } = countTiles(this.state);
    this.tileCounter.textContent = `当前：可破坏砖 ${breakable}　钢墙 ${steel}　网格 ${this.state.cols}×${this.state.rows}`;
    // 设计变了，之前生成的挑战码就不再对应当前图，必须作废（否则会复制到过期的码）。
    this.invalidateChallengeCode();
  }

  /** 作废已生成的挑战码（设计变化后调用）。 */
  private invalidateChallengeCode(): void {
    this.challengeCode = null;
    if (this.challengeField) this.challengeField.value = '';
    if (this.challengeHint) {
      this.challengeHint.textContent = '挑战码只携带砖块布局，不含配色与机制配置';
    }
  }

  private flashMessage(message: string, isError = false): void {
    if (!this.scoreOutput) return;
    this.scoreOutput.replaceChildren();
    const div = el('div', isError ? 'studio-warn' : 'studio-info');
    div.textContent = message;
    this.scoreOutput.appendChild(div);
  }
}

/* ---------------- DOM 小工具（集中管理，禁止用 HTML 字符串注入业务内容） ---------------- */

/** 特殊砖在工作台里的底色（与游戏内贴图徽记风格呼应）。 */
const SPECIAL_BRICK_STUDIO_FILL: Record<'BOMB' | 'PRISM' | 'CORE', string> = {
  BOMB: '#1b1b2f',
  PRISM: '#123a4d',
  CORE: '#5a3a05',
};

/** 特殊砖徽记颜色。 */
const SPECIAL_BRICK_STUDIO_MARK: Record<'BOMB' | 'PRISM' | 'CORE', string> = {
  BOMB: '#ff6b3d',
  PRISM: '#7dd3fc',
  CORE: '#f59e0b',
};

/** 绘制特殊砖徽记（炸弹引信点 / 棱镜三角 / 核心方环）。 */
function drawSpecialGlyph(
  ctx: CanvasRenderingContext2D,
  role: 'BOMB' | 'PRISM' | 'CORE',
  x: number,
  y: number,
  size: number,
): void {
  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  if (role === 'BOMB') {
    ctx.fillRect(cx - 1.5, y + size * 0.18, 3, 3);
    ctx.fillRect(cx - 0.5, cy - 1, 1, size * 0.55);
    return;
  }
  if (role === 'PRISM') {
    ctx.beginPath();
    ctx.moveTo(cx, y + size * 0.2);
    ctx.lineTo(x + size * 0.78, y + size * 0.78);
    ctx.lineTo(x + size * 0.22, y + size * 0.78);
    ctx.closePath();
    ctx.fill();
    return;
  }
  ctx.fillStyle = SPECIAL_BRICK_STUDIO_MARK[role];
  ctx.fillRect(cx - size * 0.26, cy - size * 0.26, size * 0.52, size * 0.52);
  ctx.fillStyle = SPECIAL_BRICK_STUDIO_FILL[role];
  ctx.fillRect(cx - size * 0.12, cy - size * 0.12, size * 0.24, size * 0.24);
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/** 保存时间格式化（浏览器本地时区，避免 toLocaleString 在不同环境下文案漂移）。 */
function formatSavedAt(savedAt: number): string {
  if (!Number.isFinite(savedAt) || savedAt <= 0) return '未知时间';
  const date = new Date(savedAt);
  const pad = (value: number): string => (value < 10 ? `0${value}` : String(value));
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 文件名净化：去掉路径分隔符等危险字符，避免导出文件名被系统改写。 */
function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 60) : STUDIO_LEVEL_ID;
}

function section(title: string): HTMLElement {
  const node = el('div', 'studio-section-title');
  node.textContent = title;
  return node;
}

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = el('button', 'studio-btn studio-action') as HTMLButtonElement;
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function labeledSelect(
  label: string,
  options: readonly string[],
  onChange: (value: string) => void,
): HTMLElement {
  const wrap = el('label', 'studio-labeled');
  const text = el('span', 'studio-label');
  text.textContent = label;
  const select = document.createElement('select');
  select.className = 'studio-select';
  options.forEach((optText, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = optText;
    select.appendChild(opt);
  });
  select.addEventListener('change', () => onChange(select.value));
  wrap.appendChild(text);
  wrap.appendChild(select);
  return wrap;
}

function canvasSetPointerCapture(canvas: HTMLCanvasElement | null, e: PointerEvent): void {
  if (!canvas) return;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // 某些环境不支持 pointer capture，忽略即可，pointerup 仍在 window 上兜底。
  }
}
