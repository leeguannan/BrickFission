/* eslint-disable */
/**
 * 本文件由 scripts/generate-builtin-levels.ts 离线生成，请勿手工编辑。
 * 40 关 / 4 章 × 10 关：砖量 48 → 580 单调爬升，格宽 24 → 16 逐章收窄，
 * 机制按章叠加（1 血 → 2 血 → 炸弹 → 棱镜 → 钢墙结构 → 核心 / 3 血）。
 */
import type { LevelDefinition } from './LevelSchema.js';

export const BUILTIN_LEVEL_DATA: readonly LevelDefinition[] = [
  {
    "version": 1,
    "id": "builtin-01",
    "name": "初啼",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|28.|8.12C8.|8.12C8.|8.12B8.|8.12G8.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 12,
      "tier": "EASY",
      "breakableCount": 48,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.9661458333333333,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-02",
    "name": "双翼",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|28.|3.8C6.8C3.|3.8C6.8C3.|3.8B6.8B3.|3.4G14.4G3.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 12,
      "tier": "EASY",
      "breakableCount": 56,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 1,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-03",
    "name": "阶梯",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "10.8C10.|28.|28.|28.|10.8B10.|8.12B8.|6.16G6.|4.20G4.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 12,
      "tier": "EASY",
      "breakableCount": 64,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.984375,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-04",
    "name": "心之裂变",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|7.4C6.4C7.|7.4C6.4C7.|5.8B2.8B5.|5.8B2.8B5.|5.18G5.|5.3G12.3G5.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 13,
      "tier": "EASY",
      "breakableCount": 72,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.9826388888888888,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-05",
    "name": "笑脸",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|9.10C9.|9.10C9.|7.2C10.2C7.|7.2C10.2C7.|5.2B4.2B2.2B4.2B5.|5.2B4.2B2.2B4.2B5.|5.2B14.2B5.|5.2B14.2B5.|5.2G2.2G6.2G2.2G5.|5.2G2.2G6.2G2.2G5.|5.2G4.6G4.2G5.|5.G16.G5.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 13,
      "tier": "EASY",
      "breakableCount": 80,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.9765625,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-06",
    "name": "三叉戟",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|13.2C13.|13.2C13.|11.6C11.|11.6C11.|9.10B9.|9.10B9.|6.16B6.|6.16G6.|5.18G5.|5.G16.G5.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 13,
      "tier": "EASY",
      "breakableCount": 88,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.7982954545454546,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-07",
    "name": "拱门",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "28.|28.|28.|4.8CA2HA8C4.|4.20C4.|4.2C16.2C4.|4.2B16.2B4.|4.2B16.IB4.|4.2B16.2B4.|4.2G16.2G4.|4.20G4.|4.8G4.8G4.|4.S18.S4.|4.S18.S4.|4.S18.S4.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 14,
      "tier": "EASY",
      "breakableCount": 96,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 1,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-08",
    "name": "蜂巢",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "12.4C12.|28.|28.|3.C.C.C.C.C.2C.C.C.C.C.C3.|4.B.B.B.B.B2.B.B.B.B.B4.|3.B.B.B.B.B.2B.B.B.B.B.B3.|4.B.B.B.B.B2.B.B.B.B.B4.|3.B.B.B.B.B.2B.B.B.B.B.B3.|4.G.G.G.G.G2.G.G.G.G.G4.|3.G.G.G.G.G.2G.G.G.G.G.G3.|4.G.G.G.G.G2.G.G.G.G.G4.|3.G.G.G.G.G.2G.G.G.G.G.G3.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 14,
      "tier": "EASY",
      "breakableCount": 104,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.9134615384615384,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-09",
    "name": "星芒",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|13.2C13.|13.2C13.|13.2C13.|13.2C13.|11.6B11.|11.6B11.|5.18B5.|5.18B5.|7.14G7.|3.22G3.|3.10G2.10G3.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 14,
      "tier": "EASY",
      "breakableCount": 112,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.8995535714285714,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-10",
    "name": "守门人",
    "cols": 28,
    "rows": 24,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      }
    },
    "rleGrid": "28.|28.|28.|3.2S18C2S3.|3.2S18C2S3.|3.2C18.2C3.|3.2B3.12B3.2B3.|3.2B3.12B3.2B3.|3.2B3.12B3.2B3.|3.2G3.12G3.2G3.|3.2G3.12G3.2G3.|3.2G18.2G3.|3.2S18.2S3.|3.2S18.2S3.|28.|28.|28.|28.|28.|28.|28.|28.|28.|28.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 18,
      "tier": "EASY",
      "breakableCount": 124,
      "steelOcclusionRatio": 0.5,
      "simBreakRate20s": 0.970766129032258,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-11",
    "name": "晶簇",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      }
    },
    "rleGrid": "30.|30.|30.|5.A18.A5.|4.3C6.4C6.3C4.|3.4CA4.6C4.A4C3.|.9CA8CA9C.|3.PH3P.5P2H5P.3PHP3.|4.2PH16PH2P4.|5.P3.12P3.H5.|10.10B10.|12.6B12.|13.B2.B13.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 14,
      "tier": "EASY",
      "breakableCount": 132,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.7348484848484849,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-12",
    "name": "矿道",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|2.2CA3CAS3CA2HA3CSA3CA2C2.|2.A4CACS2CHA2CAH2CSCA4CA2.|2.3CA3CSHA6CAHS3CA3C2.|9.S10.S9.|9.S10.S9.|2.PI2PE2PSI3P2I3PIS2PE2PIP2.|2.J4BJBS2BJ4BJ2BSBJ2BNBJ2.|2.4BJ2BSBJ6BJBS2BJ4B2.|9.S10.S9.|9.S10.S9.|9.S10.S9.|9.S10.S9.|9.S10.S9.|30.|12S6.12S|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 18,
      "tier": "EASY",
      "breakableCount": 144,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.2673611111111111,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-13",
    "name": "爆裂序曲",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|3.A3CA2CACMA2HAMCA2CA3CA3.|3.CA2CA3CACH2CHCA3CA2CAC3.|3.2CA2CA2CAH4CHA2CA2CA2C3.|3.2PI3PIMEPI2PIPEMI3PI2P3.|3.I2PI2PIE3P2I3PEI2PI2PI3.|3.J3BJBNBJ6BJBNBJ3BJ3.|3.3BJ2B12.2BJ3B3.|30.|12S6.12S|S.S.S.S16.S.S.S.S|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 16,
      "tier": "EASY",
      "breakableCount": 156,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.36538461538461536,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-14",
    "name": "蜂巢矿脉",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|3.A.C.C.M.A.H2.H.A.M.C.C.A3.|2.C.C.C.A.C.C.2C.C.C.A.C.C.C2.|3.A.C.C.C.C.A2.A.C.C.C.C.A3.|2.C.A.C.C.CA6CAC.C.C.A.C2.|3.P.P.P.P.I2P2E2PI.P.P.P.P3.|2.I.M.P.P.I3P2I3PI.P.P.M.I2.|3.P.P.I.P.P.P2.P.P.P.I.P.P3.|2.P.E.P.P.I.P.2P.P.I.P.P.E.P2.|3.B.J.B.B.B.J2.J.B.B.B.J.B3.|2.B.B.B.B.J.B.2B.B.J.B.B.B.B2.|3.B.J.B.B.B.J2.J.B.B.B.J.B3.|2.B.B.B.B.B.B.2B.B.J.B.B.B.B2.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 16,
      "tier": "EASY",
      "breakableCount": 168,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.877232142857143,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-15",
    "name": "双重壁垒",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|2.CA2CACA2CAMA2HAMA2CACA2CAC2.|2.CACA2CA2CACA2CACA2CA2CACAC2.|2.ACA2CACAH2CA2CA2CHACA2CACA2.|2.2PIPMIPI2PI4PI2PIPIMPI2P2.|30.|30.|2.BJBJN2BJ2BJB2JBJ2BJ2BNJBJB2.|2.BJBJ2BJ2BJBJ2BJBJ2BJ2BJBJB2.|2.2BJ2BJBJ2BJB2.BJ2BJBJ5B2.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 17,
      "tier": "EASY",
      "breakableCount": 180,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.4194444444444445,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-16",
    "name": "棱镜回廊",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|2.2C2.AH2.MA2.2I2.AM2.HA2.2C2.|2.2C2.AC2.2C2.2A2.2C2.CA2.2C2.|2.2C2.AC2.2C2.2A2.2C2.CA2.2C2.|2.2C2.AI2.2C2.2A2.2C2.IA2.2C2.|2.2C2.AC2.CA2.2C2.AC2.CA2.2C2.|2.2P2.JP2.PJ2.2P2.JP2.PJ2.2P2.|2.EP2.JP2.PJ2.2P2.JP2.PJ2.PE2.|2.PJ2.2P2.HJ2.2M2.JH2.2P2.JP2.|2.PJ2.2P2.PJ2.2P2.JP2.2P2.JP2.|2.PJ2.2P2.PJ2.2P2.JP2.2P2.JP2.|2.BN2.2B2.QN2.2B2.NB2.2B2.NB2.|2.BN2.2B2.BN2.2B2.NB2.2B2.NB2.|30.|2.3BN2BN3BNB2.BN3BN2BN3B2.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 17,
      "tier": "EASY",
      "breakableCount": 192,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.9713541666666666,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-17",
    "name": "六方晶格",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "A2CACA2CA2CACA2HACA2CA2CACA2CA|A2CA2CACA2CAH4CHA2CACA2CA2CA|10.HCAI2MIACH10.|9.2CA2C2A2CA2C9.|7.2CACA2C2A2CACA2C7.|5.CHCA12.ACHC5.|4.PMJ16.JMP4.|4.PJ7.P2JP7.JP4.|3.JP7.PJ2PJP7.PJ3.|3.PJ5.IEJ4PJEI5.JP3.|3.JP7.PJ2PJP7.PJ3.|4.BN7.3BM7.NB4.|4.2BN16.N2B4.|5.2BQN12.NQ2B5.|7.2BNBN2B2N2BNBN2B7.|9.2BN2B2N5B9.|30.|12S6.12S|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 18,
      "tier": "EASY",
      "breakableCount": 204,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.485906862745098,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-18",
    "name": "潮汐",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "30.|30.|30.|4.ACACHAMAI4.IAMAHCACA4.|6.ACIA2CA4CA2CAICA6.|7.A2CACA4CACA2CA7.|7.2CAICA4CACIA2C7.|5.ACHACMACA2.ACAMCAHCA5.|3.PJPJPEPJP6.PJPEPJPJP3.|.E2PJPJ2PJ4.2P4.J2PJPJ2PE.|.PJ2PJ2PJP4.2J4.PJ2PJ2PJP.|2.2PJEPJ2PJ8.JMHJPEJ2P2.|4.N2BNBN2BN4.N2BNBN2BN4.|6.BN2BN2BN2BNQBN2BNB6.|7.BN2BNBN2BNBN2BNB7.|7.B14.B7.|30.|12S6.12S|S.S.S.S16.S.S.S.S|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 28,
      "tier": "EASY",
      "breakableCount": 216,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.2361111111111111,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-19",
    "name": "熔炉",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "2.2CA2CA3CA2C2A2CA3CA2CA2C2.|30.|30.|3.24S3.|3.2SCA3CACHA2MAHCA3CAC2S3.|3.AC20.CA3.|3.PI3.3PI6PI3P3.IP3.|3.IP3.PIM2PI2PI2PMIP3.PI3.|3.2P3.I2PI6PI2PI3.2P3.|3.IP3.PI3PI2PI3PIP3.PI3.|3.2P3.IPHIM4PMIHPI3.2P3.|3.JB3.2BJ2BJ2BJ2BJ2B3.BJ3.|3.2B3.J3BJ4BJ3BJ3.2B3.|3.JM20.MJ3.|3.2BJ2BJ3BJ4BJ3BJ2BJ2B3.|3.3BJ3BJ2BJ2BJ2BJ3BJ3B3.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 25,
      "tier": "EASY",
      "breakableCount": 228,
      "steelOcclusionRatio": 1,
      "simBreakRate20s": 0.5109649122807017,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-20",
    "name": "晶核守卫",
    "cols": 30,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      }
    },
    "rleGrid": "CA2CACA2CACACA2HACACA2CACA2CAC|5.A2CAHCA2C2A2CACHA2CA5.|30.|13.A2MA13.|12.AC2ICA12.|3.S6.A2CA2CA2CA6.S3.|3.S5.HA2CA2CA2CAH5.S3.|3.S3.MJPJ2PJ2PJ2PJPJM3.S3.|3.S2.JPJ2PJPJ2PJPJ2PJPJ2.S3.|3.SJ2PJPJPJEP2IPEJPJPJ2PJS3.|3.S2.2PJPJMPJ2PJPMJPJ2P2.S3.|3.S3.PJ2PJEP2JPEJ2PJP3.S3.|3.S5.JIJ2P2J2PJIJ5.S3.|3.S6.NBN4BNBN6.S3.|12.NB2MBN12.|13.B2QB13.|30.|6.N2BNBN2B2N2BNBN2BN6.|6.4BN2BN2BN2BNBN2B6.|30.|S.S.S.S.4S6.4S.S.S.S.S|30.|30.|30.|30.|30.|30.|30.|30.|30.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 25,
      "tier": "EASY",
      "breakableCount": 240,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.6765625,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-21",
    "name": "核心苏醒",
    "cols": 32,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "32.|32.|32.|3.2YD2YDYADMHD2IDHMDAYD2YD2Y3.|3.IYD2YD3YD2Y2D2YD3YD2YDYI3.|3.YD3YD2YD2YD2YD2YD2YD3YDY3.|3.YID2YDYMD2YD2YD2YDMYD2YDIY3.|3.OJ2OJ2OJ3OJ2OJ3OJ2OJ2OJO3.|3.2OJ2OJA12SAJ2OJ2O3.|3.OJONOJO12SOJONOJO3.|3.2OJ2OJMOJ2OJ2OJ2OJOMJ2OJ2O3.|3.RQ2RTQ2RQ2RQ2RQ2RQ2RQT2RQR3.|3.RQ2RQ2RQ3RQ2RQ3RQ2RQ2RQR3.|3.3RQ2RQR10.RQ2RQ3R3.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 28,
      "tier": "EASY",
      "breakableCount": 252,
      "steelOcclusionRatio": 1,
      "simBreakRate20s": 0.5714285714285714,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-22",
    "name": "城墙",
    "cols": 32,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "32.|32.|32.|5.AM2.DH2.DI2.ID2.HD2.MA5.|5.2Y2.DY2.YD2.DY2.YD2.2Y5.|5.YI2.DY2.YD2.DY2.YD2.IY5.|5.YD2.2Y2.DY2.YD2.2Y2.DY5.|5.YIYD2YD2YD2YD2YD2YDYIY5.|5.OJ2OJ2OJ2O2J2OJ2OJ2OJO5.|5.2OJ2OJONOJ2MJONOJ2OJ2O5.|5.JN2OJ2OJ2O2J2OJ2OJ2ONJ5.|5.OJ2OJO2.AJ2OJA2.OJ2OJO5.|5.J2ONJO2.OJ2OJO2.OJN2OJ5.|5.Q2RQMR2.Q4RQ2.RMQ2RQ5.|5.2RQRTR2.Q4RQ2.RTRQ2R5.|5.RQ2RQ2RQ2R2Q2RQ2RQ2RQR5.|5.2RQ2RQ2RQR2TRQ2RQ2RQ2R5.|5.2RQ2RQ10.Q2RQ2R5.|32.|32.|2.11S6.11S2.|32.|32.|32.|32.|32.|32.|32.|32.|32.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 40,
      "tier": "MEDIUM",
      "breakableCount": 264,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.21117424242424243,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-23",
    "name": "钢壁迷宫",
    "cols": 32,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "2YDA2YD2YD2YDYD2ADYD2YD2YD2YAD2Y|6.A2YD2YD2Y2D2YD2YD2YA6.|32.|2.YDA2YD2YDHMDI2DIDMHD2YD2YADY2.|2.2YDA2YD2YD2YD2YD2YD2YD2YAD2Y2.|2.11S6.11S2.|32.|2.HJMOJN2OJ2OJO2JOJ2OJ2ONJOMJH2.|2.2OJ2OJN2OJ2OJ2OJ2OJ2ONJ2OJ2O2.|2.11S6.11S2.|32.|2.OJ2OJ2OJN2OJO2JOJ2ONJ2OJ2OJO2.|2.2RQ2RQRMQT2RQ2RQ2RTQMHQ2RQ2R2.|2.11S6.11S2.|32.|2.RQ2RQ2RQ2RQTR2QRTQ2RQ2RQ2RQR2.|2.2RQ2RQ2RQ2RQT2RTQ2RQ2RQ2RQ2R2.|2.11S6.11S2.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 32,
      "tier": "EASY",
      "breakableCount": 276,
      "steelOcclusionRatio": 0.75,
      "simBreakRate20s": 0.25769927536231885,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-24",
    "name": "盾阵",
    "cols": 32,
    "rows": 30,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "2YDYDYDA2YDYDYD2ADYDYD2YADYDYD2Y|2YDYDYAD2YDYDYD2ADYDYD2YDAYDYD2Y|2YDYDAYDYHDMDIA2DAIDMDHYDYADYD2Y|YD2YADYDYD2YDAY2DYAD2YDYDYDA2YDY|YDYAYDHDMD2YADY2DYDA2YDMDHDYAYDY|YDA2YDYDYDYAYDY2DYDYAYDYDID2YADY|3.OJOJNOJ2O3.2J3.2OJONJOJO3.|4.JONJMJO10.OJMJNHJ4.|4.ONJOJ2O10.2OJOJNO4.|5.OJ2OJ12.J2OJO5.|6.NOJ14.JON6.|32.|32.|32.|12.Q2R2Q2RQ12.|12.TRQ2RQRT12.|12.Q2R2Q2RQ12.|12.5RQ2R12.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.|32.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 22,
      "tier": "EASY",
      "breakableCount": 288,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.2925347222222223,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-25",
    "name": "重甲军团",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "33.|33.|33.|2.ADYDYADHDAMDIDADIDMADHDAYDYDA2.|2.YADYDYADYDAYD3YDYADYDAYDYDAY2.|2.DYADYDYADYDAYDYDYADYDAYDYDAYD2.|2.YDHADMDAYDYDA3YADYDYADMDAHDY2.|2.DYDYADYDAYDYDAYADYDYADYDAYDYD2.|2.29S2.|33.|2.JNONOJNONJIN2OJ2ONOJNONJONONJ2.|2.OJNONOJNONJON3ONOJNONJONONJO2.|2.NOJNONJONHNJMNONMJNONOJNONJON2.|2.RQRTQRQTRQRQT3RTQRQRTQRQTRQR2.|2.QRQRTQRQTRQRQTRTQRQRTQRQTRQRQ2.|33.|33.|4.4RT15.TRQ2R4.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 31,
      "tier": "EASY",
      "breakableCount": 300,
      "steelOcclusionRatio": 1,
      "simBreakRate20s": 0.7720833333333332,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-26",
    "name": "十字要塞",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "YDAYD2YDYAD2YDYDADYD2YDAYD2YDYADY|D2YDAYD2YDYAD2YDYD2YDAYD2YDYAD2YD|3.YDYAYD2YDHDAMIMADHD2YDYAYDY3.|13.AYDYDYA13.|13.DYDYDYD13.|10.3SAD3YDA3S10.|10.3SYD3YDY3S10.|3.JOJN2OJOJMNOJOJONMJOJ2ONJOJ3.|3.OJNOJ2OJONHJ3OJHNOJ2OJONJO3.|3.JNOJIMJONJ2OJOJ2OJNOJMIJONJ3.|3.ONJ2OJOJN2OJ3OJ2ONJOJ2OJNO3.|3.NJOJ2OJNHJ2OJOJ2OJONJ2OJOJN3.|10.3SOJM2OJO3S10.|10.3SNOJOJON3S10.|13.2RQRQ2R13.|13.T2RQ2RT13.|13.Q2RQ2RQ13.|13.TQ3RQT13.|13.RQ3RQR13.|13.2RQRQ2R13.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 38,
      "tier": "MEDIUM",
      "breakableCount": 312,
      "steelOcclusionRatio": 0.5,
      "simBreakRate20s": 0.2207532051282051,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-27",
    "name": "双核反应堆",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "2YADYDYDYAYDYDYDADYDYDYAYDYDYDA2Y|DYDYAD2YDYDAYD2YD2YDYADYD2YDAYDYD|AYD2YDYADYDYHDAMIMADHYDYDAYD2YDYA|MYADYDYDYAYDYDYDYDYDYDYAYDYDYDAYM|8.DYDYAD2YD2YDAYDYD8.|5.AYDYDYH.AD3YDA.HYDYDYA5.|4.JOJO.NJ2OJOJOJOJ2OJN.OJOJ4.|3.J2O5.JMJNIOINJMJ5.2OJ3.|3.OJ7.OJONONOJO7.JO3.|2.OJ9.OJNONJO9.JO2.|3.HJ7.ONOJOJONO7.JH3.|3.QRQ5.RQT2RQ2RTQR5.QMQ3.|4.QRTQ.RQ2RQT3RTQ2RQR.QTRQ4.|5.QRQRQRT.RQ3RQR.TRQRQRQ5.|8.R4.QRTRTRQ4.R8.|13.2RQRQ2R13.|33.|2.11S7.11S2.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 37,
      "tier": "MEDIUM",
      "breakableCount": 324,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.21180555555555555,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-28",
    "name": "铁幕",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "DYDADY2DAY2DAY2DA2DYA2DYA2DYDADYD|9.2DAYDYDADYDYA2D9.|33.|2.AYDYA2DHDADMDAIADMDADH2DAYDYA2.|2.A2D3SYA2DY3SD3SY2DAY3S2DA2.|2.JNO3S2NJON3SO3SNOJ2N3SONJ2.|2.JNM3S2NJON3SO3SNOJ2N3SMNJ2.|2.OJN3SNOJ2N3SO3S2NJON3SNJO2.|2.OJN3SNOJNH3SN3SHNJON3SNJO2.|2.NINJNONJNONJNONONJNONJNONJNIN2.|2.Q2TRQ2TRTQTMTQRQTMTQTR2TQR2TQ2.|2.THQ2TRQ2TRTQRTRTRQTR2TQR2TQHT2.|2.Q2TMQ2TRQTRTQTRTQTRTQR2TQM2TQ2.|2.TRQTRTQTRTQTRTRTRTQTRTQTRTQRT2.|2.RTRTQTRTQTRTQTRTQTRTQTRTQTRTR2.|33.|S.S.S.S.S.S.S7.S.S.S.S.S.S.S|S.S.S.S.S.S.S7.S.S.S.S.S.S.S|S.S27.S.S|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 41,
      "tier": "MEDIUM",
      "breakableCount": 336,
      "steelOcclusionRatio": 0.6521739130434783,
      "simBreakRate20s": 0.22507440476190477,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-29",
    "name": "攻城锤",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "YDYA2DYADY2DAY2DA2DYA2DYDAY2DAYDY|DAYDYDADYDAY2DYADAY2DYADYDADYDYAD|A2DYADY2DAH2DAMDIDMA2DHA2DYDAY2DA|5.YDADYDYA2D3Y2DAYDYDADY5.|14.AYDYA14.|12.AMDYDYDMA12.|10.2JNOJOJOJON2J10.|8.2JNHJONJOJNOJHN2J8.|6.JO2JNOJONJOJNOJON2JOJ6.|4.JIJNJOJNO2JONO2JONJOJNJIJ4.|2.JO2JNOJON2JOJNMNJO2JNOJON2JOJ2.|33.|2.RQHQSTQRQTR2QRTR2QRTQRQTSQHQR2.|2.R2QRSTQMQTQR2QT2QRQTQMQTSR2QR2.|2.QR2QSTRQRT2QRQTQR2QTRQRTS2QRQ2.|2.RQRQSTQRQTR2QRTR2QRTQRQTSQRQR2.|33.|S.S.S.S.S.S.S7.S.S.S.S.S.S.S|S.S.S.S.S.S.S7.S.S.S.S.S.S.S|S.S27.S.S|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 42,
      "tier": "MEDIUM",
      "breakableCount": 349,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.19770773638968483,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-30",
    "name": "要塞之心",
    "cols": 33,
    "rows": 33,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 3,
        "color": "#f4b740"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ff7b54"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ff7b54"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "33.|33.|33.|2.YA2DHDAM2DAI2DA2DIA2DMADH2DAY2.|2.YDYA2DYDAY2DAYDYA2DYADY2DAYDY2.|2.DA2.2S17.2S2.AD2.|2.YD2.2SMA2DYDADYDADY2DAM2S2.DY2.|2.YA2.2S2DYADY2DA2DYDAY2D2S2.AY2.|2.2D2.2SIADY2DAYDYA2DYDAI2S2.2D2.|2.DA2.2SDYDHA2DYAY2DAHDYD2S2.AD2.|2.JO2.2SJNJOJMNJOJNMJOJNJ2S2.OJ2.|2.JN2.2SO2JONJOJNJOJNO2JO2S2.NJ2.|2.OJ2.2SJON2JONJOJNO2JNOJ2S2.JO2.|2.JN2.2SOJMJNJOJNJOJNJMJO2S2.NJ2.|2.HJ2.2SIJNJOJNJOJNJOJNJO2S2.JH2.|2.JN2.2S17.2S2.NJ2.|2.R2QTR2QRTQRQTQRQTQRQTR2QRT2QR2.|2.QTRQRT2QMT2QRQTQR2QTM2QTRQRTQ2.|33.|33.|4.QTR2QTRQRT2QR2QTRQRT2QRTQ4.|4.RQRQTQRQTRQ3.QRTQRQTQRQR4.|33.|S.S.S.S.S.S.S7.S.S.S.S.S.S.S|33.|33.|33.|33.|33.|33.|33.|33.|33.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 45,
      "tier": "MEDIUM",
      "breakableCount": 360,
      "steelOcclusionRatio": 0.7586206896551724,
      "simBreakRate20s": 0.2159722222222222,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-31",
    "name": "裂变矩阵",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "AEAPAEAPAEAPAEAPAE2A2E2AEAPAEAPAEAPAEAPAEA|2APE2APE2AEP2AEP2AEP2APE2APE2APE2AEP2AEP2A|17.AHA2EAHA17.|3.APAE2.AIAE2.AMAE4.EAMA2.EAIA2.EAPA3.|3.E2AP2.E2AE2.APAE4.EAPA2.E2AE2.P2AE3.|3.J2NB2.J2NB2.J2NB4.B2NJ2.B2NJ2.B2NJ3.|42.|3.JNBN2.JNBN2.J2NM4.M2NJ2.NBNJ2.NBNJ3.|3.NJBN2.NJBN2.NJIN4.NIJN2.NBJN2.NBJN3.|3.HQ2T2.CQ2T2.CQ2T4.2TQC2.2TQC2.2TQH3.|42.|3.2TQT2.CQ2T2.MQ2T4.2TQM2.2TQC2.TQ2T3.|3.2TQC2.2TQC2.2TQC4.CQ2T2.CQ2T2.CQ2T3.|3.TCQT2.2TQI2.2TQC4.CQ2T2.IQ2T2.TQCT3.|42.|3.URUV2.URUV2.UMVU4.UVMU2.VURU2.VURU3.|3.R2UV2.R2UV2.URUV4.VURU2.V2UR2.V2UR3.|3.R2UV2.R2UV2.R2UV4.V2UR2.V2UR2.V2UR3.|42.|S.S.14S6.14S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 40,
      "tier": "MEDIUM",
      "breakableCount": 380,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.19046052631578947,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-32",
    "name": "星河旋臂",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "EAPE2AE2AEAPE2AE2AEA2EAE2AE2AEPAE2AE2AEPAE|E2AEAPE2AE2AEAPE2AE4AE2AEPAE2AE2AEPAE2AE|EHAE2AE2AEMAE2AE2AEI2AIE2AE2AEAME2AE2AEAHE|E2AEPAE2AE2AEPAE2AE4AE2AEAPE2AE2AEAPE2AE|E2AE2AEAPE2AE2AEAME4AEMAE2AE2AEPAE2AE2AE|J2NJINJ2NJNBJ2NJ2NJN2HNJ2NJ2NJBNJ2NJNIJ2NJ|J2NJ2NJBNJ2NJ2NJMNJ4NJNMJ2NJ2NJNBJ2NJ2NJ|20.2N20.|8.2NJ6.2NJ2BJ2N6.J2N8.|8.NJN5.NJHN2JNHJN5.NJN8.|15.MQT6.TQM15.|15.QT8.TQ15.|8.Q2T4.Q2T6.2TQ4.2TQ8.|8.2TQ5.2TQT2CTQ2T5.Q2T8.|17.QTC2QCTQ17.|11.U2V14.2VU11.|11.U2V14.2VU11.|15.VUV2.2R2.VUV15.|15.RVU2.2V2.UVR15.|42.|18S6.18S|18S6.18S|S.S.S.S.S.S.S.S12.S.S.S.S.S.S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 45,
      "tier": "MEDIUM",
      "breakableCount": 400,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.1784375,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-33",
    "name": "超新星",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "P2APEAPAEAPAEP2AEP2A2E2APE2APEAPAEAPAEP2AP|AP2AEPAPE2APEAPAEAPA2EAPAEAPAEP2AEPAPE2APA|2APAEAPAEP2AEHAME2AI2EI2AEMAHE2APEAPAEAP2A|P2AMEAPAEAPAEP2AEPAP2EPAPE2APEAPAEAPAEM2AP|.H2AEPAPE2APEAPAEAPA2EAPAEAPAEP2AEPAPE2AH.|19.E2AE19.|14.2SBJ2N2B2NJB2S14.|14.2S2NJM2NMJ2N2S14.|13.NBN3.J2BJ3.NBN13.|13.NB4.N2JN4.BN13.|3.JNBNJNBNJB2NJINBJ2NJBNIJ2NBJNBNJNBNJ3.|3.CQ2TCQTCTQTMTQC2T2C2TCQTMTQTCTQC2TQC3.|3.2TQCTCQ2TCQTC2TQH2THQ2TCTQC2TQCTCQ2T3.|13.2T4.Q2CQ4.2T13.|13.TCT3.Q2MQ3.TCT13.|14.TQCTCQ2TQCTCQT14.|16.CTQC2TCQTC16.|19.U2VU19.|19.R2VR19.|19.R2VU19.|19.R2VR19.|19.RV2R19.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 52,
      "tier": "MEDIUM",
      "breakableCount": 420,
      "steelOcclusionRatio": 1,
      "simBreakRate20s": 0.17946428571428572,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-34",
    "name": "黑洞视界",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "EPAEAE2AEAE2AEAE2AEA2EAE2AEAE2AEAE2AEAEAPE|AEPAEAE2AEAE2AEAE2AE2AE2AEAE2AEAE2AEAEAPEA|EAEHAEAE2AEAE2AEAE2A2E2AEAE2AEAE2AEAEAHEAE|AEAEMAEAE2AEAE2AEAE4AEAE2AEAE2AEAEAMEAEA|.AEME2AEAE2AEAE2AEAE2AEAE2AEAE2AEAE2AEMEA.|9.I2JIJI2JIJI2JIJI2JIJI2JI9.|8.JIMJIJ14.JIJMIJ8.|7.I2JI20.I2JI7.|6.2JIJ6.I2JI2JI2JI6.JI2J6.|5.2JIJ6.IHJIJ2IJIJHI6.JI2J5.|5.N2Q6.NQN8.NQN6.2QN5.|5.N2Q6.NQ10.QN6.2QN5.|5.QNT6.QNQ8.QNQ6.TNQ5.|5.QN2Q6.NQN2Q2N2QNQN6.2QNQ5.|6.N2QN6.QN2Q2N2QNQ6.N2QN6.|7.2UVM20.MV2U7.|8.V2UVUV14.VUV2UV8.|9.VMV2UVUV2UV2UV2UVUV2UVMV9.|11.VUV2UVUV4UVUV2UVUV11.|14.TUVUV4UVUVUT14.|42.|18S6.18S|18S6.18S|S.S.S.S.S.S.6S6.6S.S.S.S.S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 59,
      "tier": "HARD",
      "breakableCount": 440,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.11818181818181817,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-35",
    "name": "量子晶格",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "PE2APE2APE2APE2APE2A2E2AEP2AEP2AEP2AEP2AEP|4.2AEP2AEP2AEPAPE4AEPAPE2APE2APE2A4.|42.|3.E.A.A.M.E.A.A.H.E2.E.H.A.A.E.M.A.A.E3.|2.A.A.E.P.A.P.E.A.A.2I.A.A.E.P.A.P.E.A.A2.|3.P.A.A.E.P.A.A.E.P2.P.E.A.A.P.E.A.A.P3.|2.J.N.B.J.J.N.B.J.J.2N.J.J.B.N.J.J.B.N.J2.|3.B.J.J.N.B.J.J.N.M2.M.N.J.J.B.N.J.J.B3.|2.N.B.J.J.N.I.2JNB2J2N2JBN2J.I.N.J.J.B.N2.|3.J.N.J.B.J.NJHJNB4JBNJHJN.J.B.J.N.J3.|2.B.J.J.N.M.J.JNBJNJ2BJNJBNJ.J.M.N.J.J.B2.|3.Q.T.C.T.Q.TCTQC2T2Q2TCQTCT.Q.T.C.T.Q3.|2.T.Q.T.C.T.Q.TITQTC2TCTQTIT.Q.T.C.T.Q.T2.|3.T.C.T.Q.T.MTQTCQT2CTQCTQTM.T.Q.T.C.T3.|2.T.Q.T.H.T.Q.T.C.T.2Q.T.C.T.Q.T.C.T.Q.T2.|3.T.C.Q.T.C.T.Q.T.C2.C.T.Q.T.C.T.Q.C.T3.|2.U.V.V.I.U.V.V.R.U.2V.U.R.V.V.U.I.V.V.U2.|3.R.V.U.V.M.V.U.V.R2.R.V.U.V.M.V.U.V.R3.|2.U.V.V.R.U.V.R.V.U.2V.U.V.R.V.U.R.V.V.U2.|3.R.U.V.V.R.U.V.V.R2.R.V.V.U.R.V.V.U.R3.|2.R.V.R.U.V.V.R.U.V.2V.V.U.R.V.V.U.R.R.R2.|42.|42.|2.15S8.15S2.|42.|S.S.S.S28.S.S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 69,
      "tier": "HARD",
      "breakableCount": 460,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.07255434782608695,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-36",
    "name": "歼星炮",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "AE2AEAPAE2AEAPE2AE2A2E2AE2AEPAE2AEAPAE2AEA|10.2APE2AE2AE2PE2AE2AEP2A10.|42.|15.AHE2A2E2AEHA15.|15.MAE2A2E2AEAM15.|15.AE3A2E3AEA15.|3.SIBJ3IJIBJ2IJ2IJ2NJ2IJ2IJBIJ3IJBIS3.|3.SJ2IJB2IJ2IJMIJ2I2J2IJIMJ2IJ2IBJ2IJS3.|3.SIJ2IJINIJ2IJIBJ4IJBIJ2IJINIJ2IJIS3.|3.SIMJ2IJ2IBJ2IJ2IJ2HJ2IJ2IJB2IJ2IJMIS3.|3.SJ2IJIBJ3IJIBJ2I2J2IJBIJ3IJBIJ2IJS3.|3.SNQ2TQ2TQM2TQ2TQC2TCQ2TQ2TMQ2TQ2TQNS3.|3.S2TQCTQ2TQTCTQ2TQ2TQ2TQTCTQ2TQTCQ2TS3.|3.SQ2TQTMQ2TQ2TCQ2T2Q2TQH2TQ2TQMTQ2TQS3.|15.3TQC2TCQ3T15.|15.2TQCT2QTCQ2T15.|15.TNQ2T2Q2TQNT15.|15.RU3V2U3VUR15.|42.|42.|6.UR2VU2VUMVU2VU2VU2VUVMU2VU2VRU6.|6.R2VR2VUVRU2VU4VU2VURVU2VU2VR6.|42.|18S6.18S|S.S36.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 55,
      "tier": "MEDIUM",
      "breakableCount": 480,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.13854166666666665,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-37",
    "name": "末日方舟",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "I": {
        "symbol": "I",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "J": {
        "symbol": "J",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "N": {
        "symbol": "N",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "20.2E20.|42.|42.|20.2A20.|20.2A20.|20.2E20.|17.AE4AEA17.|17.2HI2JI2H17.|17.I2H2I2HI17.|14.HI2HIM2HMI2HIH14.|14.2HIHNI2HINHI2H14.|14.IHBI2H2I2HIBHI14.|11.HI2HIBHI4HIHBI2HIH11.|11.2HI2HIMHI2HIHMI2HI2H11.|11.CQT3QTCQ2TQCT3QTQC11.|8.T2QTNQT2QT2Q2T2QT2QTQNT2QT8.|8.JT2QT2QTQCT4QTCQT2QT2QTJ8.|8.2QTQMT2QT2QT2QT2QT2QTMQT2Q8.|5.T2QTCQT2QT2QTCQ2TQCT2QT2QTQCT2QT5.|5.T2QTCQT2QT2QTC4QCT2QT2QTQCT2QT5.|5.QTQNT2QT2QTMQT4QTQMT2QT2QTNQTQ5.|2.2UV2UVRUV2UVURV2UV2UV2UVRUV2UVURV2UV2U2.|2.RUV3UVMUV2UV2UVJU2VURV2UV2UVUMV3UVUR2.|2.VUNV2UV2UVRUV2UV2U2V2UV2UVURV2UV2UVNUV2.|5.UV2UVUMVU3.UV4UVU3.UVMUV2UVU5.|5.2UVRUV2UV3.URV2UVRU3.V2UVURV2U5.|5.2RUV2UVRU3.V2U2V2UV3.URV2UV2UR5.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 62,
      "tier": "HARD",
      "breakableCount": 500,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.10700000000000001,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-38",
    "name": "奇点",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "AEP2AEPAPE2APE2APE2A2E2AEP2AEP2AEPAPE2APEA|APAEP2AEPAEAPAEP2AEP2APE2APEAPAEAPE2APEAPA|E2APE2APEAHAEAMAEAIA2EAIAEAMAEAHAEP2AEP2AE|2AEMAPE2APE2APE2APEA2PAEP2AEP2AEP2AEPAME2A|EP2AEPAEAPAEAHAEP2AE2PE2APEAHAEAPAEAPE2APE|3.AME2AIEAPAEAPAEAP2APAEAPAEAPAEI2AEMA3.|6.JBN4.JBN2JBN2JNB2JNBJ4.NBJ6.|5.BNJ3.JHNJ12.JNHJ3.JNB5.|5.BJ3.JNB3.JBN4JNBJ3.BNJ3.JB5.|4.JN4.JB3.JNM2J2N2JMNJ3.BJ4.NJ4.|4.NB3.2J3.NBJ.JN2BNJ.JBN3.2J3.BN4.|4.QT3.QH3.QT2.QC2QCQ2.TQ3.HQ3.TQ4.|4.2Q3.CT3.2QC.TQ2CQT.C2Q3.TC3.2Q4.|4.QC4.TQ3.MT2QI2TI2QTM3.QT4.CQ4.|5.TC3.QCT3.2QCT2QTC2Q3.TCQ3.CT5.|5.C2Q3.TC2Q12.2QCT3.2QC5.|6.MUV4.URUVH2U2V2UHVURU4.VUM6.|7.UVUR4.UVR2U2V2URVU4.RUVU7.|9.RUVUR14.RUVUR9.|11.V2URVURUV2UVURUVR2UV11.|14.RURV2U2R2UVRUR14.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 65,
      "tier": "HARD",
      "breakableCount": 520,
      "steelOcclusionRatio": 0,
      "simBreakRate20s": 0.0920673076923077,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-39",
    "name": "终焉回廊",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "I": {
        "symbol": "I",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "PAE2APE2APE2AEAPAE2A2E2AEAPAE2AEP2AEP2AEAP|APE2AEP2AEAPAE2AEP2A2E2APE2AEAPAE2APE2AEPA|42.|2.P2AEAHE3AEM2AEIAE2AEAIE2AME3AEHAE2AP2.|2.E3AEPAEAPAE2APE2A2E2AEP2AEAPAEAPE3AE2.|42.|2.JNJHJN2JNB2JNJBJNJ2MJNJBJN2JBN2JNJHJNJ2.|2.2JNB2JNJMN2JBN3JN2BN3JNB2JNMJN2JBN2J2.|2.17S4.17S2.|2.NJBN2JBN2JNJBJNJIJ2NJIJNJBJN2JNB2JNBJN2.|2.CQ2TQTCTQTMQ3TQH4THQ3TQMTQTCTQ2TQC2.|42.|2.CTQ2TQC2TQCTQ2TCQ4TQC2TQTCQ2TCQ2TQTC2.|2.C2TQHTQ2TCQ2TQM2TQ2TQ2TMQ2TQC2TQTHQ2TC2.|2.17S4.17S2.|2.U2VRU2VUR2VUVIU3V2U3VUIVU2VRU2VUR2VU2.|2.VUR2VUVRU3VURVUVM2VMVUVRU3VURVU2VRUV2.|42.|2.VRU3VUMVUVRVU2VUH2VHU2VUVRVUVMU3VURV2.|2.2RVUVRVU2VUR2VUVRU2VURVU2VRU2VUVRVR2VR2.|2.17S4.17S2.|42.|S.S.S.S28.S.S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 64,
      "tier": "HARD",
      "breakableCount": 540,
      "steelOcclusionRatio": 0.6181818181818182,
      "simBreakRate20s": 0.125,
      "hasDeadZoneWarning": false
    }
  },
  {
    "version": 1,
    "id": "builtin-40",
    "name": "裂变之王",
    "cols": 42,
    "rows": 38,
    "palette": {
      ".": {
        "symbol": ".",
        "role": "EMPTY",
        "hp": 0,
        "color": "#000000"
      },
      "S": {
        "symbol": "S",
        "role": "STEEL",
        "hp": 9999,
        "color": "#9aa4b2"
      },
      "R": {
        "symbol": "R",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ef1d1d"
      },
      "G": {
        "symbol": "G",
        "role": "NORMAL",
        "hp": 1,
        "color": "#41b06e"
      },
      "B": {
        "symbol": "B",
        "role": "NORMAL",
        "hp": 1,
        "color": "#2f6fed"
      },
      "Y": {
        "symbol": "Y",
        "role": "NORMAL",
        "hp": 1,
        "color": "#f4b740"
      },
      "P": {
        "symbol": "P",
        "role": "NORMAL",
        "hp": 1,
        "color": "#b06ab3"
      },
      "C": {
        "symbol": "C",
        "role": "NORMAL",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "O": {
        "symbol": "O",
        "role": "NORMAL",
        "hp": 1,
        "color": "#ff7b54"
      },
      "D": {
        "symbol": "D",
        "role": "NORMAL",
        "hp": 2,
        "color": "#f4b740"
      },
      "E": {
        "symbol": "E",
        "role": "NORMAL",
        "hp": 3,
        "color": "#b06ab3"
      },
      "F": {
        "symbol": "F",
        "role": "NORMAL",
        "hp": 4,
        "color": "#ff7b54"
      },
      "M": {
        "symbol": "M",
        "role": "BOMB",
        "hp": 1,
        "color": "#111111"
      },
      "L": {
        "symbol": "L",
        "role": "PRISM",
        "hp": 1,
        "color": "#7dd3fc"
      },
      "K": {
        "symbol": "K",
        "role": "CORE",
        "hp": 5,
        "color": "#f59e0b"
      },
      "A": {
        "symbol": "A",
        "role": "NORMAL",
        "hp": 2,
        "color": "#b06ab3"
      },
      "H": {
        "symbol": "H",
        "role": "CORE",
        "hp": 5,
        "color": "#f4b740"
      },
      "I": {
        "symbol": "I",
        "role": "PRISM",
        "hp": 1,
        "color": "#4ecdc4"
      },
      "J": {
        "symbol": "J",
        "role": "NORMAL",
        "hp": 2,
        "color": "#2f6fed"
      },
      "N": {
        "symbol": "N",
        "role": "NORMAL",
        "hp": 3,
        "color": "#2f6fed"
      },
      "Q": {
        "symbol": "Q",
        "role": "NORMAL",
        "hp": 2,
        "color": "#4ecdc4"
      },
      "T": {
        "symbol": "T",
        "role": "NORMAL",
        "hp": 3,
        "color": "#4ecdc4"
      },
      "U": {
        "symbol": "U",
        "role": "NORMAL",
        "hp": 2,
        "color": "#ef1d1d"
      },
      "V": {
        "symbol": "V",
        "role": "NORMAL",
        "hp": 3,
        "color": "#ef1d1d"
      }
    },
    "rleGrid": "42.|42.|2.3SE2AE2AEHAE2AE2A2E2AE2AEAHE2AE2AE3S2.|2.3S6.AEIAE2AEA2MAE2AEAIEA6.3S2.|2.3S6.AEAPE2AE4AE2AEPAEA6.3S2.|2.E8.2AE2AEPAE2AEAPE2AE2A8.E2.|2.A5.E2AEPAE3AEA2MAE3AEAPE2AE5.A2.|2.E5.2AEPAE2AEAIE2AEIAE2AEAPE2A5.E2.|2.J5.NMJN2JNJHJN4JNJHJN2JNJMN5.J2.|2.J2.JBN2JN2JNJBN2JN2JN2JNBJN2JN2JNBJ2.J2.|2.J2.N2JNMJN2JNJIN2J2N2JNIJN2JNJMN2JN2.J2.|2.J2.JN2JNB2JN2JNBJN2JNJBN2JN2JBN2JNJ2.J2.|2.J2.NJHN2JN2J3.NJB2NBJN3.2JN2JNHJN2.J2.|2.Q2.QTIQT2QTQ3.MQT2QTQM3.QT2QTQITQ2.Q2.|2.C2.T2QT2QTCQ3.T2Q2T2QT3.QCT2QT2QT2.C2.|2.Q2.CT2QT2QTQMT3QT2QT3QTMQT2QT2QTC2.Q2.|2.T2.2QTI2QT2QTCQT2Q2T2QTQCT2QT2QIT2Q2.T2.|2.Q2.QTQHT2QT2QTCQT4QTQCT2QT2QTHQTQ2.Q2.|2.T5.2QT3QTMQ3.2T3.QMT3QT2Q5.T2.|2.U5.UVRUV2UVU3.2R3.UV2UVURVU5.U2.|2.V5.3UVUIV2U3.2V3.2UVIUV3U5.V2.|2.U8.RV2UV2UVM2UMV2UV2UVR8.U2.|2.U8.V2UVRUV2U2V2UVURV2UV8.U2.|2.2R34.UR2.|42.|S.S.14S6.14S.S.S|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.|42.",
    "mechanics": {
      "initialSkills": {
        "multiLaunch": 3,
        "tripleSplit": 2
      }
    },
    "difficultyScore": {
      "totalScore": 77,
      "tier": "HARD",
      "breakableCount": 580,
      "steelOcclusionRatio": 0.24,
      "simBreakRate20s": 0.07198275862068966,
      "hasDeadZoneWarning": false
    }
  }
];
