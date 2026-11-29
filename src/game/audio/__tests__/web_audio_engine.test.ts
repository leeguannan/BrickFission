/**
 * 《碎砖大裂变》(Brick Fission) — WebAudio 引擎单测
 *
 * 重点覆盖 **iOS 17.5+ / 微信 WebAudio 的非标准音频状态**：
 * 来电打断或切前后台后，`AudioContext.state` 可能是 `'interrupted'`
 * 而不是标准的 `'suspended'`。若引擎只判断 `=== 'suspended'`，
 * 打断结束后上下文永远不会被 `resume()`，表现为「回前台后一直静音」。
 *
 * 本文件不依赖浏览器：注入一个假的 `AudioContext`（工厂注入位
 * `new WebAudioEngine({ contextFactory })`），直接断言恢复行为。
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { WebAudioEngine } from '../WebAudioEngine.js';

/* ------------------------------------------------------------------ */
/* 伪 AudioContext                                                    */
/* ------------------------------------------------------------------ */

type FakeState = 'running' | 'suspended' | 'interrupted' | 'closed';

interface FakeParam {
  value: number;
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number): void;
  exponentialRampToValueAtTime(v: number): void;
  setTargetAtTime(v: number): void;
  cancelScheduledValues(): void;
}

function createParam(initial: number): FakeParam {
  return {
    value: initial,
    setValueAtTime(v: number): void {
      this.value = v;
    },
    linearRampToValueAtTime(v: number): void {
      this.value = v;
    },
    exponentialRampToValueAtTime(v: number): void {
      this.value = v;
    },
    setTargetAtTime(v: number): void {
      this.value = v;
    },
    cancelScheduledValues(): void {
      /* no-op */
    },
  };
}

interface FakeNode {
  connect(): unknown;
  disconnect(): void;
}

interface FakeSourceNode extends FakeNode {
  start(): void;
  stop(): void;
  onended: (() => void) | null;
}

function createNode(extra: Record<string, unknown> = {}): FakeNode {
  return {
    connect(): unknown {
      return undefined;
    },
    disconnect(): void {
      /* no-op */
    },
    ...extra,
  };
}

function createSourceNode(extra: Record<string, unknown> = {}): FakeSourceNode {
  return {
    connect(): unknown {
      return undefined;
    },
    disconnect(): void {
      /* no-op */
    },
    start(): void {
      /* no-op */
    },
    stop(): void {
      /* no-op */
    },
    onended: null,
    ...extra,
  };
}

interface FakeAudioContext {
  state: FakeState;
  currentTime: number;
  sampleRate: number;
  destination: FakeNode;
  createGain(): FakeNode;
  createBiquadFilter(): FakeNode;
  createDynamicsCompressor(): FakeNode;
  createOscillator(): FakeNode;
  createBufferSource(): FakeNode;
  createBuffer(channels: number, length: number, sampleRate: number): unknown;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  resumeCount: number;
  suspendCount: number;
}

function createFakeAudioContext(initialState: FakeState = 'suspended'): FakeAudioContext {
  const ctx: FakeAudioContext = {
    state: initialState,
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    resumeCount: 0,
    suspendCount: 0,
    createGain: () => createNode({ gain: createParam(1) }),
    createBiquadFilter: () =>
      createNode({
        type: 'lowpass',
        frequency: createParam(350),
        Q: createParam(1),
        gain: createParam(0),
        detune: createParam(0),
      }),
    createDynamicsCompressor: () =>
      createNode({
        threshold: createParam(-24),
        knee: createParam(30),
        ratio: createParam(12),
        attack: createParam(0.003),
        release: createParam(0.25),
        reduction: 0,
      }),
    createOscillator: () =>
      createSourceNode({ type: 'sine', frequency: createParam(440), detune: createParam(0) }),
    createBufferSource: () =>
      createSourceNode({ buffer: null, loop: false, playbackRate: createParam(1) }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => new Float32Array(length),
    }),
    resume: () => {
      ctx.state = 'running';
      ctx.resumeCount += 1;
      return Promise.resolve();
    },
    suspend: () => {
      ctx.state = 'suspended';
      ctx.suspendCount += 1;
      return Promise.resolve();
    },
    close: () => {
      ctx.state = 'closed';
      return Promise.resolve();
    },
  };
  return ctx;
}

/* ------------------------------------------------------------------ */
/* 测试                                                                */
/* ------------------------------------------------------------------ */

describe('WebAudio 引擎（iOS interrupted 状态兼容）', () => {
  it('首次 unlock 会创建上下文并 resume', async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();
    assert.equal(engine.isAvailable, true);
    assert.equal(ctx.resumeCount, 1);
    assert.equal(ctx.state, 'running');
  });

  it("setBackground(false) 能把 iOS 的 'interrupted' 恢复成 running", async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();

    // 来电 / 切后台：iOS 把状态置为非标准的 'interrupted'。
    ctx.state = 'interrupted';
    engine.setBackground(false);

    assert.equal(ctx.resumeCount, 2, 'interrupted 状态必须触发 resume');
    assert.equal(ctx.state, 'running');
  });

  it("setBackground(false) 对标准 'suspended' 仍然恢复（回归）", async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();

    ctx.state = 'suspended';
    engine.setBackground(false);
    assert.equal(ctx.resumeCount, 2);
    assert.equal(ctx.state, 'running');
  });

  it('setBackground(true) 会挂起上下文（interrupted 也会挂起）', async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();

    ctx.state = 'interrupted';
    engine.setBackground(true);
    assert.equal(ctx.suspendCount, 1);
    assert.equal(ctx.state, 'suspended');
  });

  it('unlock() 在已有上下文且状态为 interrupted 时会恢复', async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();
    const before = ctx.resumeCount;

    ctx.state = 'interrupted';
    await engine.unlock();
    assert.equal(ctx.resumeCount, before + 1);
    assert.equal(ctx.state, 'running');
  });

  it('处于后台时 unlock 不会恢复上下文（保持挂起）', async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();
    const before = ctx.resumeCount;

    engine.setBackground(true);
    ctx.state = 'interrupted';
    await engine.unlock();
    assert.equal(ctx.resumeCount, before, '后台状态下不应 resume');
  });

  it('上下文已关闭时不尝试 resume，且不抛异常', async () => {
    const ctx = createFakeAudioContext('suspended');
    const engine = new WebAudioEngine({ contextFactory: () => ctx as unknown as AudioContext });
    await engine.unlock();
    const before = ctx.resumeCount;

    ctx.state = 'closed';
    engine.setBackground(false);
    await engine.unlock();
    assert.equal(ctx.resumeCount, before);
  });
});
