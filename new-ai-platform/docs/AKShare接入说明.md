# AKShare期货缺失字段补充

AKShare现为内部补充来源，界面不再提供独立AKShare模式。公司接口提供主表；仅期货的缺失成交量、持仓在量价核对通过后补齐。完整行为与验收路线见[统一行情与AI分析路线](数据统一与分析路线.md)。

## 运行

本机Python 3.13.9和AKShare 1.18.64已验证可用。其他机器执行 `python -m pip install -r requirements-akshare.txt`；由 `.env` 的 `AKSHARE_PYTHON` 指定解释器，机器专属覆盖写入忽略的 `.env.local`。

## 实现

- `scripts/akshare-worker.py`调用 `futures_zh_daily_sina`，支持已配置商品品种及IF的连续和具体合约。请求有超时限制。
- `server/akshare.mjs`按所需合约取数，使用5分钟缓存。Python进程不继承DJDATA和LLM凭据。
- `server/market-data.mjs`以公司行情为主组织补充。
- `lib/futures-supplement.mjs`按日期和合约映射核对开高低收及已有成交量、持仓，只填空值，记录字段来源。不同值保持原样，不做强制拼接。

没有将AKShare额外历史日期并入主表，也不以AKShare代替股票、指数或公司资讯接口。单位、时间和主连映射可能不同，核对失败的行保持缺失。公司接口的有效0值保留。

[AKShare官方期货文档](https://akshare.akfamily.xyz/data/futures/futures.html)说明日线接口提供volume和hold字段。本轮沿用本机已验证的版本。

## 验证

运行本地服务后执行 `node scripts/verify-unified.mjs`，逐字段对照公司原值与统一结果；`npm test`验证日期、缺失值、合约变化、量价不匹配和联合信号。原独立模式的验证脚本已由统一入口验证取代。

此前独立AKShare模式展示的五年序列和豆粕案例是历史实现记录。统一后分析基于公司日期窗口和核对通过的补充值，不能直接沿用旧窗口的样本数量或验证结论。
