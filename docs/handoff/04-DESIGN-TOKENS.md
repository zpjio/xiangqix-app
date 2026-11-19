# 04. 东方器物美学设计规范与三态主题 Design Tokens

本文档定义「象棋X」移动端的视觉规范、三套护眼主题、三种盘面材质、三种立体棋子工艺色板以及小程序视口布局公式。配套结构化 JSON 文件位于同目录 [`design-tokens.json`](./design-tokens.json)，可直接 `import` 到 Taro 4 与 Canvas 2D 渲染器中使用。

---

## 一、核心设计原则（Anti-Slop 器物美学）

1. **60-30-10 宣纸与宋元器物配色**：
   - **60% 底色画布（`--xq-bg-canvas`）**：默认采用低蓝光温润熟宣纸色（`#E7E0CD`），长时间复盘不刺眼。
   - **30% 表面容器（`--xq-bg-surface` / `--xq-bg-elevated`）**：去重边框、少套娃卡片，列表内部采用 `1px` 极细分割线（`--xq-border-subtle`）。
   - **10% 器物点睛色**：泥金（`#9A6316` 主操作）、竹青翠玉（`#226E50` 引擎正着/好棋）、朱砂印泥（`#A62E28` 将军/绝杀/恶手警报）。
2. **触控热区与零胶囊滥用**：
   - 所有底部主操作栏、导航 Tab、棋盘控制按钮最小触控高度 **$\ge 44\text{px}$**（设置列表项 $\ge 48\text{px}$）。
   - 短按钮文案强制单行不折行（`whitespace-nowrap`），单个控制坞最多并排 4 个动作，次要功能收敛入底部抽屉（`BottomSheetModal`）。

---

## 二、三套主题语义令牌对照表 (`eyecare` / `light` / `dark`)

| 语义 Token 变量名 | 温润护眼 `eyecare` (默认) | 清朗浅色 `light` | 玄檀暗夜 `dark` | 用途说明 |
| :--- | :---: | :---: | :---: | :--- |
| `--xq-bg-canvas` | `#E7E0CD` | `#EFF1ED` | `#141312` | 页面全局背景色 |
| `--xq-bg-surface` | `#F1EBDC` | `#F8F9F6` | `#1C1A18` | 一级面板/区块底色 |
| `--xq-bg-elevated` | `#F8F4EA` | `#FFFFFF` | `#252220` | 浮动抽屉/弹窗/高亮卡片 |
| `--xq-text-primary` | `#2D2821` | `#222622` | `#EBE5DA` | 主标题与正文浓墨色 |
| `--xq-text-secondary` | `#584F42` | `#50554E` | `#B4ACA0` | 次要说明文字 |
| `--xq-text-muted` | `#746959` | `#6C7269` | `#8E877C` | 辅助时间戳/坐标弱化字 |
| `--xq-border-subtle` | `rgba(45,40,33,0.08)` | `rgba(34,38,34,0.08)` | `rgba(235,229,218,0.09)` | 列表与区块极细分割线 |
| `--xq-border-strong` | `rgba(45,40,33,0.17)` | `rgba(34,38,34,0.16)` | `rgba(235,229,218,0.18)` | 激活态或强调边框 |
| `--xq-accent-primary` | `#9A6316` | `#9C6615` | `#D4A148` | 泥金主色（主按钮/选中态） |
| `--xq-accent-jade` | `#226E50` | `#1D7858` | `#33A67C` | 翠玉色（引擎开启/妙手/安全） |
| `--xq-accent-crimson` | `#A62E28` | `#A33029` | `#D65E54` | 朱砂红（红方/将军/绝杀/漏着） |
| `--xq-accent-azure` | `#34628F` | `#3468AE` | `#6194DB` | 青瓷蓝（修业经验/信息提示） |
| `--xq-accent-amber` | `#A6651A` | `#B26A16` | `#E09840` | 琥珀金（缓手提示/连击徽标） |

---

## 三、Canvas 2D 棋盘材质与立体棋子绘制参数

在 Taro 4 的双层 `<Canvas type="2d">` 中绘制棋盘与棋子时，直接使用以下精确色值：

### 1. 三款盘面材质 (`BoardMaterial`)

| 材质 ID | 材质名称 | 盘面渐变起点 `paper1` | 盘面渐变终点 `paper2` | 暗夜模式 `paper1 / paper2` | 网格刻线色 `line` | 外框紫檀渐变 `frameBg` |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `xuanpaper` | **温润熟宣** | `#E6D2AB` | `#D8BE8F` | `#DEC79F` / `#CCA978` | `#3C2D20` | `145deg: #4B3224 → #332016 → #24160F` |
| `nanmu` | **金丝楠木** | `#DFB06E` | `#C28A48` | `#C89656` / `#A67338` | `#2F1D0E` | `145deg: #4B3224 → #332016 → #24160F` |
| `qinghua` | **青花素笺** | `#E3EBE8` | `#CBD9D6` | `#C5D2D0` / `#A8B8B8` | `#1E3442` | `145deg: #2C3E4A → #1D2B34 → #141E24` |

### 2. 三款立体棋子工艺 (`PieceCraftStyle`)

每枚棋子在 Canvas 2D 中以 `(cx - 0.18*r, cy - 0.22*r)` 为高光圆心绘制 4 阶径向渐变（`radialGradient`），外加内嵌阴刻圆环与立体投影：

| 工艺 ID | 阵营 | 4 阶径向渐变色 (`stop 0% → 45% → 78% → 100%`) | 汉字阴刻色 `glyphColor` | 内圈描线色 `ringColor` |
| :--- | :---: | :--- | :---: | :---: |
| **`boxwood-ebony`**<br>（黄杨乌木 · 默认） | **红方** | `#F0DEC0 → #DFC397 → #C5A370 → #9E7C4F` | `#9E2623` (朱砂红) | `#9E2623` |
| **`boxwood-ebony`** | **黑方** | `#413A34 → #2C2622 → #1F1B18 → #151210` | `#D4AE54` (泥金字) | `#CFA952` |
| **`ebony-gilt`**<br>（乌木描金） | **红方** | `#522521 → #3B1815 → #290F0D → #1A0908` | `#DF6652` (赤金红) | `#D45F4C` |
| **`ebony-gilt`** | **黑方** | `#413A34 → #2C2622 → #1F1B18 → #151210` | `#D4AE54` (泥金字) | `#CFA952` |
| **`jade-white`**<br>（羊脂白玉） | **红方** | `#F5F1E8 → #E8E1D2 → #D4C9B5 → #B8AB94` | `#9E2623` (朱砂红) | `#9E2623` |
| **`jade-white`** | **黑方** | `#F5F1E8 → #E8E1D2 → #D4C9B5 → #B8AB94` | `#24201C` (徽墨黑) | `#2E2924` |

---

## 四、字体阶梯与棋盘自适应尺寸公式

### 1. 字体族定义
- **UI 界面主字体（Sans）**：`"PingFang SC", "HarmonyOS Sans SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
- **棋子阴刻与古谱标题（Serif）**：`"Noto Serif SC", "Songti SC", "STSong", serif`（小程序端抽取 40 字子集 WOFF2）
- **「吃 / 將軍 / 绝杀」书法呼号（Calligraphy）**：`"Ma Shan Zheng", "Kaiti SC", "STKaiti", serif`
- **棋钟与引擎分值（Mono Tabular）**：`font-variant-numeric: tabular-nums`（强制等宽数字，防止读秒与分值跳动引发水平抖动）

### 2. 小程序一屏不滚动棋盘宽高公式
中国象棋棋盘标准宽高比为 **`9 : 10`**（含外框与上下坐标留白后约为 `0.90`）。在微信小程序中，为确保从 iPhone SE 到全面屏手机**一屏完整呈现「顶部对手栏 + 棋盘 + 底部操控坞 + 底部 Tab」且绝不出现页面级上下滑动冲突**：

$$\text{boardWidth} = \text{clamp}\Big(256,\ \min\big(\text{windowWidth} - 24,\ (\text{windowHeight} - \text{statusBarTop} - 228) \times 0.90\big),\ 520\Big)$$

$$\text{boardHeight} = \frac{\text{boardWidth}}{0.90}$$

---

## 五、动效时长与缓动规范

- **通用弹簧阻尼曲线**：`cubic-bezier(0.16, 1, 0.3, 1)`
- **棋子平移动画时长**：`160ms`
- **吃子水墨扩散 + 墨点飞溅**：`420ms`
- **将军棋盘震颤 (`checkBoardShake`)**：`240ms`，水平位移 `±3px`
- **绝杀重击震动 + 朱砂方印盖章 (`mateSealSlam`)**：`560ms`，印章从 `scale(2.45) rotate(-16deg)` 砸落至 `scale(1) rotate(-3deg)`
- **低端机降级（`isLowEndDevice === true`）**：自动关闭 `backdrop-filter: blur` 毛玻璃，改用 `96%` 不透明度实色背景，确保低端安卓微信容器 60fps 稳定运行。
