/**
 * 《碎砖大裂变》(Brick Fission) — 微信打包配置（`game.json`）与守门校验单测
 *
 * 回归背景：微信开发者工具 2.02（基础库 3.18.2）真机预检拦截报错
 *   `[ game.json 文件内容错误 ] game.json: ["openDataContext"] 不能为 ''`
 * 根因：`game.json` 声明了**未使用的空占位字段**（`workers: ""` / `openDataContext: ""`）。
 * 本文件钉死两条规则：
 *   1. 产出的 `game.json` 只含实际使用的字段，不含空占位；
 *   2. 守门校验能发现任意层级上的空字符串字段（与空 `subpackages` 占位）。
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  collectGameJsonViolations,
  findEmptyStringFields,
  FORBIDDEN_EMPTY_PLACEHOLDER_KEYS,
  WECHAT_GAME_JSON,
} from '../wechatPackConfig.js';

describe('微信打包配置 / game.json 字段口径', () => {
  it('只保留实际使用的三个字段', () => {
    assert.deepEqual(Object.keys(WECHAT_GAME_JSON).sort(), [
      'deviceOrientation',
      'networkTimeout',
      'showStatusBar',
    ]);
  });

  it('不含任何空占位字段', () => {
    const record = WECHAT_GAME_JSON as Record<string, unknown>;
    for (const key of FORBIDDEN_EMPTY_PLACEHOLDER_KEYS) {
      assert.equal(key in record, false, `game.json 不应声明 ${key}`);
    }
    assert.equal('workers' in record, false);
    assert.equal('openDataContext' in record, false);
    assert.equal('subpackages' in record, false);
  });

  it('字段取值符合竖屏自绘预期', () => {
    assert.equal(WECHAT_GAME_JSON.deviceOrientation, 'portrait');
    assert.equal(WECHAT_GAME_JSON.showStatusBar, false);
    assert.equal(WECHAT_GAME_JSON.networkTimeout.request, 10000);
  });

  it('当前配置能序列化成合法 JSON（可被开发者工具解析）', () => {
    const text = JSON.stringify(WECHAT_GAME_JSON, null, 2);
    const parsed = JSON.parse(text) as unknown;
    assert.deepEqual(parsed, {
      deviceOrientation: 'portrait',
      showStatusBar: false,
      networkTimeout: { request: 10000 },
    });
  });
});

describe('微信打包配置 / 空字符串字段检测', () => {
  it('顶层空字符串被命中', () => {
    assert.deepEqual(findEmptyStringFields({ workers: '' }), ['workers']);
    assert.deepEqual(findEmptyStringFields({ openDataContext: '' }), ['openDataContext']);
  });

  it('嵌套空字符串被命中并给出路径', () => {
    assert.deepEqual(findEmptyStringFields({ networkTimeout: { request: '' } }), [
      'networkTimeout.request',
    ]);
    assert.deepEqual(findEmptyStringFields({ a: { b: { c: '' } } }), ['a.b.c']);
  });

  it('数组元素里的空字符串被命中', () => {
    assert.deepEqual(findEmptyStringFields({ list: [''] }), ['list[0]']);
    assert.deepEqual(findEmptyStringFields(['', 'x']), ['[0]']);
  });

  it('非空字符串与其它类型不误报', () => {
    assert.deepEqual(
      findEmptyStringFields({
        deviceOrientation: 'portrait',
        showStatusBar: false,
        networkTimeout: { request: 10000 },
      }),
      [],
    );
    assert.deepEqual(findEmptyStringFields({ a: null, b: 0, c: undefined }), []);
  });
});

describe('微信打包配置 / 守门违规原因', () => {
  it('当前 game.json 通过守门（无违规）', () => {
    assert.deepEqual(collectGameJsonViolations(WECHAT_GAME_JSON), []);
  });

  it('空字符串字段给出可定位的原因', () => {
    const violations = collectGameJsonViolations({ openDataContext: '' });
    assert.equal(violations.length, 1);
    assert.ok(violations[0]?.includes('openDataContext'));
    assert.ok(violations[0]?.includes('不能为'));
  });

  it('空 subpackages 占位被单独提示', () => {
    const violations = collectGameJsonViolations({ subpackages: [] });
    assert.equal(violations.length, 1);
    assert.ok(violations[0]?.includes('subpackages'));
    assert.ok(violations[0]?.includes('删除'));
  });

  it('非空 subpackages 不算违规', () => {
    assert.deepEqual(collectGameJsonViolations({ subpackages: [{ root: 'p' }] }), []);
  });
});
