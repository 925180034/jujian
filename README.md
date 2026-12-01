# 居间

「居间」为租客整理看房、签约和空间布置中的决策与记录。当前可在同一台设备上完成首次看房、离场决策和再次看房。响应式 Web 应用使用 **Modern Living Archive · 现代居住档案 V0.1.0** 设计系统。

## 运行看房应用

使用 Node.js 22.18 或以上版本，在仓库根目录执行：

```sh
npm ci
npm run dev
```

打开终端显示的本地地址，点「开始看房」，用自定义房源名建立第一份档案。观察、承诺和照片保存在当前浏览器的 IndexedDB。下次用同一浏览器和地址打开可继续填写，清理该站点数据会移除记录。

看完房点「结束本次看房」，勾选准备追问的事项，再选「安排复看」「继续谈」或「放弃此房」。在「复看待办」里可以追加房东答复、标记完成或重新打开，也能回看历次到访。再次到场时点「开始复看」，自定义检查项会带入新清单，各项从「未查」开始。放弃的房屋可从「房屋档案」底部展开并恢复。

使用 `npm run build` 和 `npm run preview` 可操作生产构建。生产版首次在线打开并完成应用文件缓存后，可以在同一地址离线重开。部署或手机调试时使用 HTTPS，本机可使用 localhost。

运行 `npm test` 验证本机存储规则。浏览器端流程使用 `npx playwright install chromium` 安装测试浏览器后运行 `npm run test:e2e`，或设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指向已安装的 Chrome 可执行文件。

## 项目文档

- **[产品设计与交付流程](docs/产品设计流程.md)** · 从视觉定稿到上线的七个阶段、当前进度、每阶段交付物与完成条件。
- [产品需求文档（v0.1）](docs/PRD.md) · 已定稿。首版服务哪些租客，现场记录如何用于复看和签约前的合同核对。
- [信息架构与业务流程](docs/IA.md) · 已定稿。首版导航、多房隔离、看房到合同核对的主流程、状态机与异常回退。
- [技术可行性验证](docs/FEASIBILITY.md) · 第四阶段待补测项，以及没有安卓手机时的验证办法。
- [合同分析 AI 设计与评测](docs/AI_DESIGN.md) · 已记录本地脱敏和引文校验结果，真实模型评测后补。
- **[技术架构](docs/ARCHITECTURE.md) · [数据模型](docs/DATA_MODEL.md) · [开发顺序](docs/ROADMAP.md)** · 第五阶段 v0.1 已定稿。第六阶段已实现现场记录、离场与复看，下一项为合同与手动核对。仓库级约定见 [AGENTS.md](AGENTS.md)。

## 预览样板

克隆仓库后，用浏览器打开下表中的本地 HTML 即可操作，无需安装依赖。在线浏览仓库时，可通过 PNG 查看完整页面。

| 样板 | 交互入口 | 完整截图 |
| --- | --- | --- |
| 任务首页 | [打开首页](design-systems/jujian/reference/home/index.html) | [查看首页](design-systems/jujian/reference/home/full.png) |
| 合同分析 | [打开合同分析](design-systems/jujian/reference/contract/index.html) | [查看条款批注](design-systems/jujian/reference/contract/full.png) |
| 空间布置 | [打开工作台](design-systems/jujian/reference/workspace/index.html) | [二维平面](design-systems/jujian/reference/workspace/full.png) · [三维视图](design-systems/jujian/reference/workspace/3d.png) |

合同、户型和价格均为样本。可在页面中勾选清单、核实条款或保存布局，操作记录保存在当前浏览器。

## 复用设计系统

正式设计包位于 [design-systems/jujian](design-systems/jujian/)。在 OpenDesign 中从本地安装这个目录，之后可在新项目中选择「居间 · 现代居住档案」。

开发页面时，先读 [DESIGN.md](design-systems/jujian/DESIGN.md)，再加载 [tokens.css](design-systems/jujian/tokens.css)。复制设计包时，请一并保留 [assets](design-systems/jujian/assets/) 和 [reference](design-systems/jujian/reference/) 的相对位置。示例照片的作者、来源及许可见 [素材说明](design-systems/jujian/assets/media/credits.json)。

## 设计历史

[原始选型板](居间视觉探索/index.html) 保留 A、B、C、D 四个方向。[D 方案精修对照](居间视觉探索/预览/D精修对照/index.html) 可逐页比较确定设计基线前后的变化。
