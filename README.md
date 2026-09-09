# LLM-for-djct

现有问答系统之外的新AI平台本地Demo，覆盖多市场行情分析、规则监测、历史回放、受限AI证据解读和报告导出。

项目代码位于 [new-ai-platform](new-ai-platform)，详细功能与验证范围见其[使用说明](new-ai-platform/README.md)。

## 本地运行

需要 Node.js 22.13以上版本及访问公司数据接口、本地LLM的网络。

```powershell
git clone https://github.com/ylv01/LLM-for-djct.git
cd LLM-for-djct/new-ai-platform
npm ci
python -m pip install -r requirements-akshare.txt
Copy-Item secrets/djdata.env.example secrets/djdata.env
# 在 secrets/djdata.env 中填写自己的公司接口令牌
npm run demo
```

打开 http://localhost:3000/ 。没有数据接口令牌时，可切换虚构演示数据模式。

默认使用AKShare期货模式，不需要公司令牌，支持8个商品连续序列的五年日线、成交量、持仓和联合信号；Python由 `AKSHARE_PYTHON` 配置。公司模式继续提供8类市场与历史资讯。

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
