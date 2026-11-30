# 居间 · 开发约定

- 开始业务开发前阅读 [产品需求](docs/PRD.md)、[信息架构](docs/IA.md) 和 [开发顺序](docs/ROADMAP.md)。平台选择及待验证项见 [技术架构](docs/ARCHITECTURE.md)。
- 开发界面沿用[设计规范](design-systems/jujian/DESIGN.md)与 [tokens.css](design-systems/jujian/tokens.css)。黄金样板中的房屋、合同和本机存储键仅供演示。
- 按[数据模型](docs/DATA_MODEL.md)传递房屋 ID 和合同版本 ID。保护已保存的记录、引文出处和人工核实依据；重试同一操作时避免重复写入。
- 现场记录和手动合同核对可独立使用。外发分析前展示发送内容与处理说明，取得用户确认。服务密钥只在服务端使用。
- 将模拟器、真机与真实模型结果按实际环境记录在[可行性文档](docs/FEASIBILITY.md)和 [AI 评测](docs/AI_DESIGN.md)中。两份文档也记录目前尚待补测的项目。
