import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../../core/GameEngine.js';
import { ARENA_HEIGHT, ARENA_WIDTH } from '../../core/constants.js';
import {
  BUILTIN_CHAPTER_DROP_CONFIGS,
  BUILTIN_LEVELS,
  BUILTIN_LEVEL_COUNT,
  getBuiltinLevel,
  getBuiltinRuntimeConfig,
  getChapterDropConfig,
} from '../builtinLevels.js';
import { decodeRLE } from '../LevelSchema.js';
import { CHAPTER_COUNT, LEVELS_PER_CHAPTER, chapterOfLevelIndex } from '../chapters.js';
import { getStep3RuntimeConfig } from '../step3Levels.js';
import { getStep4RuntimeConfig } from '../step4Levels.js';

describe('builtinLevels 内置关卡库（40 关 / 4 章）', () => {
  test('恰好 40 关且 COUNT 常量一致', () => {
    assert.equal(BUILTIN_LEVELS.length, 40);
    assert.equal(BUILTIN_LEVEL_COUNT, 40);
    assert.equal(CHAPTER_COUNT * LEVELS_PER_CHAPTER, BUILTIN_LEVEL_COUNT);
  });

  test('id/name 唯一且按序号命名', () => {
    const ids = new Set<string>();
    const names = new Set<string>();
    BUILTIN_LEVELS.forEach((def, i) => {
      ids.add(def.id);
      names.add(def.name);
      assert.equal(def.id, `builtin-${String(i + 1).padStart(2, '0')}`);
      assert.ok(def.name.length > 0);
      assert.ok(def.difficultyScore, `关卡 ${def.id} 必须内嵌难度评分`);
    });
    assert.equal(ids.size, 40);
    assert.equal(names.size, 40, '关卡名必须互不相同');
  });

  test('砖量逐关递增（难度由易变难）', () => {
    for (let i = 1; i < BUILTIN_LEVEL_COUNT; i += 1) {
      const prev = BUILTIN_LEVELS[i - 1]!.difficultyScore!.breakableCount;
      const cur = BUILTIN_LEVELS[i]!.difficultyScore!.breakableCount;
      assert.ok(cur > prev, `第 ${i + 1} 关砖量 ${cur} 未超过第 ${i} 关 ${prev}`);
    }
  });

  test('格宽逐章收窄（前期砖大而少，后期高密度）', () => {
    const cellSize = (i: number): number => {
      const def = BUILTIN_LEVELS[i]!;
      return Math.min(ARENA_WIDTH / def.cols, ARENA_HEIGHT / def.rows);
    };
    for (let i = 1; i < BUILTIN_LEVEL_COUNT; i += 1) {
      assert.ok(cellSize(i) <= cellSize(i - 1) + 1e-9, `第 ${i + 1} 关格宽变大`);
    }
    assert.ok(cellSize(0) >= 22, '第 1 关应是 22px 以上的大砖');
    assert.ok(cellSize(BUILTIN_LEVEL_COUNT - 1) <= 16.5, '最后一关应是 16px 高密度');
  });

  test('章节平均难度分逐章上升', () => {
    const means: number[] = [];
    for (let c = 0; c < CHAPTER_COUNT; c += 1) {
      let sum = 0;
      for (let i = 0; i < LEVELS_PER_CHAPTER; i += 1) {
        sum += BUILTIN_LEVELS[c * LEVELS_PER_CHAPTER + i]!.difficultyScore!.totalScore;
      }
      means.push(sum / LEVELS_PER_CHAPTER);
    }
    for (let c = 1; c < CHAPTER_COUNT; c += 1) {
      assert.ok(means[c]! > means[c - 1]!, `第 ${c + 1} 章平均分未高于第 ${c} 章`);
    }
  });

  test('机制按章叠加：第 1 章纯 1 血 → 炸弹 → 棱镜 → 核心 / 3 血', () => {
    const stats = BUILTIN_LEVELS.map((def) => {
      const cells = decodeRLE(def.rleGrid, def.cols, def.rows, def.palette).cells;
      let hp2 = 0;
      let hp3 = 0;
      let bomb = 0;
      let prism = 0;
      let core = 0;
      let steel = 0;
      for (const cell of cells) {
        if (cell.role === 'STEEL') steel += 1;
        else if (cell.role === 'BOMB') bomb += 1;
        else if (cell.role === 'PRISM') prism += 1;
        else if (cell.role === 'CORE') core += 1;
        else if (cell.role === 'NORMAL' && cell.maxHp === 2) hp2 += 1;
        else if (cell.role === 'NORMAL' && cell.maxHp >= 3) hp3 += 1;
      }
      return { hp2, hp3, bomb, prism, core, steel };
    });

    // 第 1 章：无特殊砖；前 6 关纯 1 血，第 7~10 关允许极少量多血砖作为「护甲预告」
    for (let i = 0; i < 10; i += 1) {
      const s = stats[i]!;
      assert.equal(s.bomb + s.prism + s.core, 0, `第 ${i + 1} 关不应出现特殊砖`);
      if (i < 6) {
        assert.equal(s.hp2 + s.hp3, 0, `第 ${i + 1} 关应是纯 1 血`);
      } else {
        const bricks = BUILTIN_LEVELS[i]!.difficultyScore!.breakableCount;
        assert.ok(
          s.hp2 + s.hp3 <= bricks * 0.1,
          `第 ${i + 1} 关多血砖占比过高（${s.hp2 + s.hp3}/${bricks}）`,
        );
      }
    }
    const first = (pick: (s: (typeof stats)[number]) => number): number =>
      stats.findIndex((s) => pick(s) > 0) + 1;
    const firstHp2 = first((s) => s.hp2);
    const firstBomb = first((s) => s.bomb);
    const firstPrism = first((s) => s.prism);
    const firstCore = first((s) => s.core);
    const firstHp3 = first((s) => s.hp3);
    assert.ok(firstHp2 >= 7 && firstHp2 <= 20, `2 血砖应在第 7 关之后出现（实际第 ${firstHp2} 关）`);
    assert.ok(firstBomb >= 11 && firstBomb <= 20, `炸弹砖应在第 2 章出现（实际第 ${firstBomb} 关）`);
    assert.ok(firstPrism > firstBomb, '棱镜应晚于炸弹');
    assert.ok(firstCore >= 21, `核心砖应从第 3 章开始（实际第 ${firstCore} 关）`);
    assert.ok(firstHp3 >= 7, `3 血砖不应早于第 7 关（实际第 ${firstHp3} 关）`);
    // 第 3 章起每关都必须有 3 血砖（重甲成为常态）
    for (let i = 20; i < 30; i += 1) {
      assert.ok(stats[i]!.hp3 > 0, `第 ${i + 1} 关应含 3 血砖`);
    }
    // 最后一关：全机制齐备
    const last = stats[BUILTIN_LEVEL_COUNT - 1]!;
    assert.ok(last.bomb > 0 && last.prism > 0 && last.core > 0 && last.hp3 > 0 && last.steel > 0);
  });

  test('tier 与分数带一致', () => {
    for (const def of BUILTIN_LEVELS) {
      const score = def.difficultyScore!.totalScore;
      const expected = score < 35 ? 'EASY' : score < 56 ? 'MEDIUM' : score < 80 ? 'HARD' : 'EXPERT';
      assert.equal(def.difficultyScore!.tier, expected);
    }
  });

  test('全部内嵌评分无死区/封门警告且含可破坏砖', () => {
    for (const def of BUILTIN_LEVELS) {
      const report = def.difficultyScore!;
      assert.equal(report.hasDeadZoneWarning, false, `${def.id} 存在死区`);
      assert.ok(report.breakableCount > 0, `${def.id} 无可破坏砖`);
      assert.ok(report.simBreakRate20s >= 0 && report.simBreakRate20s <= 1);
    }
  });

  test('章节归属：每 10 关一章', () => {
    assert.equal(chapterOfLevelIndex(0), 0);
    assert.equal(chapterOfLevelIndex(9), 0);
    assert.equal(chapterOfLevelIndex(10), 1);
    assert.equal(chapterOfLevelIndex(39), 3);
  });

  test('getBuiltinLevel 越界与非法入参回退第 0 关', () => {
    assert.equal(getBuiltinLevel(0), BUILTIN_LEVELS[0]);
    assert.equal(getBuiltinLevel(39), BUILTIN_LEVELS[39]);
    assert.equal(getBuiltinLevel(40), BUILTIN_LEVELS[0]);
    assert.equal(getBuiltinLevel(-1), BUILTIN_LEVELS[0]);
    assert.equal(getBuiltinLevel(Number.NaN), BUILTIN_LEVELS[0]);
  });

  test('每关 RuntimeConfig 都能被 GameEngine 构造并推进一帧', () => {
    for (let i = 0; i < BUILTIN_LEVEL_COUNT; i += 1) {
      const engine = new GameEngine({ level: getBuiltinRuntimeConfig(i), rng: () => 0.5 });
      assert.equal(engine.grid.totalBreakable, BUILTIN_LEVELS[i]!.difficultyScore!.breakableCount);
      engine.setAimAngle(0);
      engine.releaseBall();
      engine.update(1 / 60);
      assert.equal(engine.currentPhase, 'PLAYING');
      assert.ok(engine.activeBallCount >= 1);
    }
  });
});

describe('builtinLevels 局内掉落配置（按章递增）', () => {
  test('四章各有一套掉落配置，数值合法', () => {
    assert.equal(BUILTIN_CHAPTER_DROP_CONFIGS.length, CHAPTER_COUNT);
    for (const [chapter, config] of BUILTIN_CHAPTER_DROP_CONFIGS.entries()) {
      assert.ok(config.chance > 0 && config.chance <= 1, `第 ${chapter + 1} 章掉落概率非法`);
      assert.ok(
        config.penaltyRatio >= 0 && config.penaltyRatio <= 1,
        `第 ${chapter + 1} 章惩罚占比非法`,
      );
      assert.ok(config.cooldownSec >= 0, `第 ${chapter + 1} 章冷却非法`);
      assert.ok(config.maxIdleSec > 0, `第 ${chapter + 1} 章保底间隔非法`);
    }
  });

  test('掉落概率逐章递增、惩罚占比逐章递增、冷却逐章收紧', () => {
    for (let c = 1; c < CHAPTER_COUNT; c += 1) {
      const prev = BUILTIN_CHAPTER_DROP_CONFIGS[c - 1]!;
      const cur = BUILTIN_CHAPTER_DROP_CONFIGS[c]!;
      assert.ok(cur.chance > prev.chance, `第 ${c + 1} 章掉落概率未高于第 ${c} 章`);
      assert.ok(
        cur.penaltyRatio > prev.penaltyRatio,
        `第 ${c + 1} 章惩罚占比未高于第 ${c} 章`,
      );
      assert.ok(cur.cooldownSec <= prev.cooldownSec, `第 ${c + 1} 章冷却未收紧`);
      assert.ok(cur.maxIdleSec >= prev.maxIdleSec, `第 ${c + 1} 章保底间隔未变长`);
    }
  });

  test('第 1 章几乎只有奖励，第 4 章奖惩接近各半', () => {
    const first = BUILTIN_CHAPTER_DROP_CONFIGS[0]!;
    const last = BUILTIN_CHAPTER_DROP_CONFIGS[CHAPTER_COUNT - 1]!;
    assert.ok(first.penaltyRatio <= 0.1, `第 1 章惩罚占比应极低，实际 ${first.penaltyRatio}`);
    for (const [c, config] of BUILTIN_CHAPTER_DROP_CONFIGS.entries()) {
      assert.ok(
        config.penaltyRatio >= first.penaltyRatio,
        `第 ${c + 1} 章惩罚占比不应低于第 1 章`,
      );
    }
    assert.ok(
      last.penaltyRatio >= 0.4 && last.penaltyRatio <= 0.5,
      `第 4 章奖惩应接近各半，实际惩罚占比 ${last.penaltyRatio}`,
    );
  });

  test('引擎拿到的每关掉落配置与章节表一致（按章递增）', () => {
    for (let i = 0; i < BUILTIN_LEVEL_COUNT; i += 1) {
      const chapter = chapterOfLevelIndex(i);
      const expected = BUILTIN_CHAPTER_DROP_CONFIGS[chapter]!;
      const drops = getBuiltinRuntimeConfig(i).mechanics?.drops;
      assert.ok(drops, `第 ${i + 1} 关未开启掉落`);
      assert.equal(drops!.chance, expected.chance);
      assert.equal(drops!.penaltyRatio, expected.penaltyRatio);
      assert.equal(drops!.cooldownSec, expected.cooldownSec);
      assert.equal(drops!.maxIdleSec, expected.maxIdleSec);
    }
    // 引擎读到的确实是按章递增的（不是「全部同一档」）
    const chapterPenalty = (chapter: number): number =>
      getBuiltinRuntimeConfig(chapter * LEVELS_PER_CHAPTER).mechanics!.drops!.penaltyRatio;
    for (let c = 1; c < CHAPTER_COUNT; c += 1) {
      assert.ok(chapterPenalty(c) > chapterPenalty(c - 1), '引擎侧的惩罚占比未按章递增');
    }
  });

  test('掉落配置真的生效：引擎的掉落系统被打开', () => {
    const engine = new GameEngine({ level: getBuiltinRuntimeConfig(0), rng: () => 0.5 });
    assert.equal(engine.dropSnapshot.enabled, true, '第 1 关应开启掉落');
  });

  test('越界索引回退第 0 关时，掉落配置也跟着回退（不串章）', () => {
    const first = getBuiltinRuntimeConfig(0).mechanics!.drops!;
    for (const bad of [40, -1, Number.NaN]) {
      const drops = getBuiltinRuntimeConfig(bad).mechanics?.drops;
      assert.equal(drops?.penaltyRatio, first.penaltyRatio, `越界索引 ${bad} 的掉落配置串章了`);
    }
    assert.equal(getChapterDropConfig(40), null);
    assert.equal(getChapterDropConfig(-1), null);
  });

  test('试炼关维持原样：不开掉落', () => {
    for (let i = 0; i < 5; i += 1) {
      assert.equal(getStep3RuntimeConfig(i).mechanics?.drops, undefined, `Step 3 第 ${i + 1} 关不应掉落`);
      assert.equal(getStep4RuntimeConfig(i).mechanics?.drops, undefined, `Step 4 第 ${i + 1} 关不应掉落`);
    }
  });
});
