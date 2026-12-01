# 居间

「居间」为租客整理看房、签约和空间布置中的决策与记录。当前可在同一台设备上完成看房、离场、复看，以及签约前的合同核对。本机可选择启用自动分析。响应式 Web 应用使用 **Modern Living Archive · 现代居住档案 V0.1.0** 设计系统。

## 运行看房应用

使用 Node.js 22.18 或以上版本，在仓库根目录执行：

```sh
npm ci
npm run dev
```

打开终端显示的本地地址，点「开始看房」，用自定义房源名建立第一份档案。观察、承诺和照片保存在当前浏览器的 IndexedDB。下次用同一浏览器和地址打开可继续填写，清理该站点数据会移除记录。

看完房点「结束本次看房」，勾选准备追问的事项，再选「安排复看」「继续谈」或「放弃此房」。在「复看待办」里可以追加房东答复、标记完成或重新打开，也能回看历次到访。再次到场时点「开始复看」，自定义检查项会带入新清单，各项从「未查」开始。放弃的房屋可从「房屋档案」底部展开并恢复。

### 删除一套房的本机资料

从「房屋档案」找到目标房屋，点「删除此房」。先核对房源名、照片张数、合同版本和待办等数量，再决定是否永久删除。现场照片、合同原件与引文、核实记录和本机草稿均随房屋清理；已发送给模型的材料适用发送时展示的服务商留存说明。仅想把房屋移出当前计划时，可在离场回顾选择「放弃此房」，日后仍可从档案找回。

### 签约前核对合同

1. 从首页或房屋档案点「核对合同」。只有合同也可以开始，仅需先给这套房起个简称。
2. 粘贴合同全文或节选，或选择文字型 PDF。核对页显示本次能读到的段落或页码。遇到扫描页可核对其余可读页，或者改为粘贴。
3. 给现场承诺关联原句，或从租金押金、额外费用、维修责任、提前退租中选一类，新建要问的问题。准备下次问的事可以加入复看待办。已经收到房东答复时，可在问题下直接点「记录沟通答复」。修改问法后，先前的答复仍可追溯到当时的问题与引文。
4. 点「标记已核实」记录依据。合同原文、补充约定与口头答复会分别标明。收到修订稿时导入新版本，旧版原句与核实历史仍可查阅，新版独立核对。

手动核对在当前设备运行。合同文件、粘贴的文字和核实依据保存在这个浏览器。

### 试用可选自动分析

在合同核对页点「准备自动分析」，选择要核对的段落和现场承诺。可以额外遮盖姓名或地址，再逐段查看「本次发送内容」。点「确认发送分析」才会外发。返回的候选能定位到本机合同原句，点「采纳为待处理项」后可以记录答复、加入复看清单。核实依据仍由租客填写。

自动分析当前用于本机试用。在项目根目录的 `.env.local` 中设置 `LLM_API_KEY`，也可使用服务端环境变量 `OPENAI_API_KEY`。默认模型为 `gpt-4o-mini`，可用 `LLM_MODEL` 指定账户可用且支持 JSON 输出的模型。重启 `npm run dev` 或 `npm run preview`，通过终端显示的 localhost 地址使用。服务直连 OpenAI 官方 API。缺少密钥、纯静态托管或从手机访问电脑的局域网地址时，均可手动核对。配置文件已加入 Git 忽略规则。

在同一目录运行 `npm run eval:live` 可使用五份合成合同测量效果、耗时与用量。计价参数、指标及当前结果见 [AI 评测记录](docs/AI_DESIGN.md)。

使用 `npm run build` 和 `npm run preview` 可操作生产构建。生产版首次在线打开并完成应用文件缓存后，可以在同一地址离线重开。部署或手机调试时使用 HTTPS，本机可使用 localhost。

运行 `npm test` 验证本机存储规则。浏览器端流程使用 `npx playwright install chromium` 安装测试浏览器后运行 `npm run test:e2e`，或设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指向已安装的 Chrome 可执行文件。

## 项目文档

- **[产品设计与交付流程](docs/产品设计流程.md)** · 从视觉定稿到上线的七个阶段、当前进度、每阶段交付物与完成条件。
- [产品需求文档（v0.1）](docs/PRD.md) · 已定稿。首版服务哪些租客，现场记录如何用于复看和签约前的合同核对。
- [信息架构与业务流程](docs/IA.md) · 已定稿。首版导航、多房隔离、看房到合同核对的主流程、状态机与异常回退。
- **[首版发布评估](docs/EVALUATION.md)** · 当前可试用的功能、验收证据和仍需租客或设备验证的项目。
- [技术可行性验证](docs/FEASIBILITY.md) · 第四阶段待补测项，以及没有安卓手机时的验证办法。
- [合同分析 AI 设计与评测](docs/AI_DESIGN.md) · 已记录本地脱敏和引文校验结果，真实模型评测后补。
- **[技术架构](docs/ARCHITECTURE.md) · [数据模型](docs/DATA_MODEL.md) · [开发顺序](docs/ROADMAP.md)** · 第六阶段已接通单房删除，发布范围与未测项见首版发布评估。仓库级约定见 [AGENTS.md](AGENTS.md)。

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
