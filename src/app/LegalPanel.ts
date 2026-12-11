/**
 * 《碎砖大裂变》(Brick Fission) — Web 隐私政策 / 帮助与反馈弹窗
 *
 * 一个可复用的模态弹窗，按需渲染「隐私政策」或「帮助与反馈」两种文案：
 *   - 模态语义：遮罩铺满舞台并接管指针事件，底层 HUD 点击全部被挡住
 *     （沿用 `modal-mask` 的既有实现方式，只是换一个更高的层级）；
 *   - 按钮只有一个「关闭」，符合弹窗按钮数 ≤ 3 的约束；
 *   - 全部文案用 `createElement` + `textContent` 渲染，不做任何字符串注入。
 *
 * 文案口径（**必须如实描述本作**）：
 *   - 游戏是纯前端单机小游戏：逻辑、渲染、音效全在浏览器本地跑，
 *     不请求任何网络域名，也没有后端；
 *   - 存档只写浏览器 `localStorage`；
 *   - 不收集个人身份信息，也没有第三方统计 SDK；
 *   - Web 端没有客服接口，因此帮助弹窗只展示玩法说明与常见问题，
 *     **不编造**任何电话 / 邮箱 / 微信号。
 */

/** 弹窗展示哪一种文案。 */
export type LegalPanelKind = 'privacy' | 'help';

/** 一个内容小节：小标题 + 段落 / 条目。 */
interface LegalSection {
  /** 小标题（省略则只有段落）。 */
  heading?: string;
  /** 段落文本（每条一段）。 */
  paragraphs?: readonly string[];
  /** 条目列表（渲染为无序列表）。 */
  items?: readonly string[];
}

/**
 * 隐私政策正文。
 *
 * 逐条对应本作的真实行为，不夸大也不虚构：
 *   1. 除页面自身的静态资源外，运行时不请求任何网络域名、没有后端；
 *   2. 存档只写 `localStorage`，不出设备、不跨浏览器；
 *   3. 不收集个人身份信息，无第三方统计 / 广告 / 埋点 SDK；
 *   4. 只有玩家主动点「分享战绩」才会调用系统分享面板或剪贴板。
 */
const PRIVACY_SECTIONS: readonly LegalSection[] = [
  {
    paragraphs: [
      '《碎砖大裂变》是一款纯前端的小游戏：关卡、物理运算、渲染与音效全部在你的浏览器本地运行。除页面自身的 HTML / CSS / JS 静态资源外，游戏运行时不请求任何网络域名，也没有后端服务器。',
      '游戏进度（已解锁关卡、星级、金币、皮肤与设置开关）只写入浏览器的本地存储 localStorage（键名 brick_fission_save_v1），不会离开你的设备，也不会同步到其它浏览器或设备；清除浏览器数据会一并删除这些记录。',
      '本游戏不收集任何个人身份信息：没有账号体系，不收集姓名、手机号、邮箱或位置信息，也没有接入第三方统计、广告或埋点 SDK。',
      '只有在你主动点击「分享战绩」时，页面才会调用系统分享面板或剪贴板，把挑战链接交给你选定的目标；除此之外不会自动对外通信。',
    ],
  },
];

/**
 * 帮助与反馈正文。
 *
 * 玩法速览 + 常见问题。**不含任何编造的客服联系方式**：
 * Web 端没有客服接口，所以这里只做玩法说明与自检指引。
 */
const HELP_SECTIONS: readonly LegalSection[] = [
  {
    heading: '玩法速览',
    items: [
      '瞄准发球：开局时球停在挡板上并显示瞄准线，按住拖动改变方向、松手发球；发球后按住左右拖动即可移动挡板。',
      '接住胶囊：击碎砖块有概率掉落胶囊，挡板从下方接住即生效。',
      '奖励与惩罚：青色 / 金色胶囊是奖励（护板加宽、球速降低、伤害提升等），绯红 / 紫色胶囊是惩罚（护板变短、球速加快、挡板打滑等），惩罚胶囊尽量躲开。',
      '章节与星级：40 个内置关卡分 4 章（每章 10 关），外加 7 个试炼关（3 个机制演示关 + 4 个裂变试炼关）；每关按通关用时评 1~3 星，星级只升不降。',
    ],
  },
  {
    heading: '常见问题',
    items: [
      '进度会丢吗？进度只保存在当前浏览器的本地存储里，换浏览器或清除浏览器数据后不会保留。',
      '球全掉光了怎么办？结算窗里可以「复活续关」，保留已打碎的砖块进度并补 3 颗球；也可以直接重开本关。',
      '金币有什么用？金币可以在皮肤商店解锁挡板皮肤；未解锁的皮肤也能免费试用 1 局（Web 试玩版这里弹的是 2 秒倒计时的模拟激励窗口，不是真实广告）。',
      '想再玩一次新手引导？在设置里点「重看引导」即可回到第 1 关重新开始引导。',
      '如何反馈问题？当前 Web 试玩版没有接入客服与反馈接口，因此本页不提供任何电话、邮箱或社交账号。',
    ],
  },
];

/** 两种文案对应的弹窗标题。 */
const TITLES: Readonly<Record<LegalPanelKind, string>> = {
  privacy: '隐私政策',
  help: '帮助与反馈',
};

export class LegalPanel {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private current: LegalPanelKind | null = null;

  constructor() {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`说明弹窗缺少必需元素 #${id}`);
      return el as T;
    };
    this.root = $('legal-mask');
    this.title = $('legal-title');
    this.body = $('legal-body');
    this.closeBtn = $<HTMLButtonElement>('btn-legal-close');
    this.closeBtn.addEventListener('click', () => this.close());
  }

  /** 打开弹窗并渲染对应文案（同一时间只有一条内容在场）。 */
  open(kind: LegalPanelKind): void {
    this.current = kind;
    this.title.textContent = TITLES[kind] ?? '';
    this.render(kind === 'privacy' ? PRIVACY_SECTIONS : HELP_SECTIONS);
    this.root.classList.remove('hidden');
  }

  /** 关闭弹窗。 */
  close(): void {
    this.current = null;
    this.root.classList.add('hidden');
  }

  /** 弹窗是否可见。 */
  get isVisible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** 当前展示的文案类型（未打开时为 null）。 */
  get kind(): LegalPanelKind | null {
    return this.current;
  }

  /** 渲染内容小节（全部走 createElement + textContent）。 */
  private render(sections: readonly LegalSection[]): void {
    this.body.replaceChildren();
    for (const section of sections) {
      if (section.heading) {
        const heading = document.createElement('h3');
        heading.className = 'legal-heading';
        heading.textContent = section.heading;
        this.body.appendChild(heading);
      }
      if (section.paragraphs) {
        for (const text of section.paragraphs) {
          const p = document.createElement('p');
          p.className = 'legal-paragraph';
          p.textContent = text;
          this.body.appendChild(p);
        }
      }
      if (section.items) {
        const ul = document.createElement('ul');
        ul.className = 'legal-list';
        for (const item of section.items) {
          const li = document.createElement('li');
          li.textContent = item;
          ul.appendChild(li);
        }
        this.body.appendChild(ul);
      }
    }
  }
}
