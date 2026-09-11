# LLM-for-djct

现有问答系统之外的新AI平台本地Demo，覆盖多市场行情分析、自动研究结果流、风险分级、历史条件概率、事件资金关联、预警跟踪、多步推演和报告导出。

项目代码位于 [new-ai-platform](new-ai-platform)，详细功能与验证范围见其[使用说明](new-ai-platform/README.md)。

后续需求解释、公司LLM的历史测试及实施调整原则见[后续实现约定与本机核验](new-ai-platform/docs/后续实现约定与本机核验.md)。此前五步路线继续作为实施起点，公司需求可结合实际条件调整。当前新增功能见[自动研究结果流](new-ai-platform/docs/自动研究结果流.md)。

## 本地运行

需要 Node.js 22.13以上版本及访问公司数据接口、本地LLM的网络。

```powershell
git clone --branch feature/automatic-market-research https://github.com/ylv01/LLM-for-djct.git
cd LLM-for-djct/new-ai-platform
npm ci
python -m pip install -r requirements-akshare.txt
Copy-Item secrets/djdata.env.example secrets/djdata.env
# 在 secrets/djdata.env 中填写自己的公司接口令牌
npm run demo
```

打开 http://localhost:3000/ 。平台统一展示行情，不再提供公司/AKShare/演示模式选择。公司接口是主数据源；AKShare仅补期货缺失的成交量和持仓，Python由 `AKSHARE_PYTHON` 配置。使用前需填写有效的公司接口令牌。具体规则与后续分析路线见[统一数据说明](new-ai-platform/docs/数据统一与分析路线.md)。

## 配置分层

| 文件 | 是否提交 | 内容 |
| --- | --- | --- |
| `new-ai-platform/.env` | 是 | 共用LLM地址、模型名、LLM key和公司数据接口地址 |
| `new-ai-platform/.env.example` | 是 | 共用配置格式示例 |
| `new-ai-platform/secrets/djdata.env` | 否 | 每个人自己的Access-Token和Refresh-Token，仅后端读取 |
| `new-ai-platform/secrets/djdata.env.example` | 是 | 个人令牌填写模板，不含真实令牌 |
| `new-ai-platform/.env.local` | 否 | 可选的机器专属配置覆盖，例如另一台机器的LLM地址 |

系统环境变量优先于本地文件，适合将来在服务器或CI中注入配置。共享LLM key按本项目约定提交；个人数据令牌不进入版本库。

原始接口压缩包、参考Word文档、数据缓存、运行日志与生成报告保留在本地，不随代码提交。

当前功能方案见 [平台补充方案](new-ai-platform/docs/平台补充方案.md)，真实闭环验证见 [研究闭环验证记录](new-ai-platform/docs/研究闭环验证记录.md)。
