# 余程 RailMargin

**How late can I leave if I might miss any one or two trains, including the backup?** A single offline HTML file computes a branching rail itinerary for a fixed arrival deadline. It also explains why leaving later fails.

如果今晚 21:00 前要到上海虹桥，且可能在始发站或换乘站错过一次车，从安庆西最迟应该计划坐哪一班？

**[下载离线版 RailMargin.html](https://github.com/wangjiajie265-svg/RailMargin/releases/download/v0.2.0/RailMargin.html)** · [查看版本和校验值](https://github.com/wangjiajie265-svg/RailMargin/releases/tag/v0.2.0) · [自动测试](https://github.com/wangjiajie265-svg/RailMargin/actions)

下载之后用现代浏览器打开即可。内置 **2026-12-14** 当天的中国铁路时刻表快照，3,236 站、11,625 趟列车、101,237 次停站。无需安装、注册或联网。所有路线计算都在浏览器本地运行。

![山间列车主题的离线界面，错过首班后改经合肥南](docs/preview.png)

## 为什么要提前 69 分钟？

以快照里的安庆西 → 上海虹桥为例。21:00 前抵达（含），最多换乘两次，同站换乘至少 20 分钟，错过一班后至少 10 分钟才能再次上车。

| 允许错过几次 | 最晚计划发车 | 全部赶上时抵达 | 覆盖全部情形时最迟抵达 |
|---|---:|---:|---:|
| 0 | 16:33 | 20:05 | 20:05 |
| 1 | **15:24** | 19:30 | 19:54 |
| 2 | 14:34 | 19:04 | 19:54 |

15:24 之后，下一班最早 16:27 发车。如果此时错过，最早 16:37 才能重新上车。即使之后不再误车，也已经晚于 16:33 这条界限。换句话说，十分钟的重排要求可能需要提前一个多小时出发。

选择「容许 1 次」，可以逐条核对三种情形。

| 情形 | 具体预案 | 抵达 |
|---|---|---:|
| 全部赶上 | 15:24 G3123 到南京南，再乘 17:55 G1774 | 19:30 |
| 南京南没赶上 G1774 | 18:20 换乘 G467 | 19:26 |
| 安庆西没赶上 G3123 | 16:27 改乘 G8398 到合肥南，再乘 17:58 G462 | 19:54 |

输入其他站名或站码可切换线路。拖动滑块可查看抵达期限放宽时最晚发车时间的跳变。曲线按 5 分钟采样，查询使用实际输入时间。点击「导出全部预案」保存可离线查阅的纯文本。

> **适用边界**　这是固定时刻表上的压力测试。快照不含实时晚点、改签、余票、车票区间限制、站内步行和安检约束。最晚发车时刻也不等于进站时刻。出行前请核对 [12306](https://www.12306.cn/) 及车站公告。

## 计算方法

给定目的站，先对一天内所有出发事件计算可应对最坏情况的抵达时刻，再用二分查找回答任意出发站和抵达期限。错过一班时留在原站，消耗一次误车机会，不消耗一次实际乘车。已经上车后可以原车直达下游任意允许下车的站。发生误车前的决策对同一前缀的所有分支一致，无法提前知道会错过哪一班。

对每个可用乘车次数 r 和剩余误车次数 k，计算两类值。

1. 从每列车的末站向前扫描。对上车成功的分支，比较所有下游下车点。若还要换乘，查下车时刻加换乘等待后的 (r−1, k) 层。
2. 若 k 大于零，再查同站发车时刻加重排等待后的 (r, k−1) 层。将成功和误车两种结果中的较晚时刻作为本次尝试的代价。
3. 对每个站的发车列表从晚到早取后缀最小值，保留上车与下车选择。每层的值随准备就绪时间单调不减，可反查最晚可行发车时间，并重放全部分支。

设总停站数 N，最多乘车 R 次，容许误车 K 次。排好序并建立接续索引后，构建开销为 O(N R (K+1))，存储量同阶。某站有 d 个发车事件时，单次反查为 O(log d)，展开预案另计。具体实现见 [solver.js](web/solver.js)。

相关工作包括 [Connection Scan Algorithm](https://arxiv.org/abs/1703.05997)、[Delay-Robust Journeys in Timetable Networks](https://i11www.iti.kit.edu/extra/publications/dsw-drjtn-14.pdf) 和[备用行程可靠性研究](https://www.sciencedirect.com/science/article/pii/S0377221721007190)。这里选择明确的误车次数预算，把首班与补救班次也纳入，保留每个分支，并解释最晚出发界限。

## 验证与性能

[完整记录](bench/results.json)来自 Windows 11、Core Ultra 9 275HX、Node.js 24.19。以上海虹桥为目的站，取 3,235 个其他站、144 个抵达期限、0/1/2 次误车，固定最多乘三趟车。两套独立实现逐项核对 **1,397,520** 个最晚出发结果，含 222,509 个可行结果，差异为零。

| 同一批查询 | 三轮中位数 |
|---|---:|
| 每个期限独立反向求可行发车界限，只保存站点结果 | 643.06 ms |
| 余程一次计算全日结果，再查询所有期限 | 73.79 ms |

本次批处理约快 **8.71 倍**。计时包括各自的求解和结果收集，不含共同的文件读取、初始索引、页面渲染和展开每棵预案树。两者各预热一轮。单个期限查询使用独立反扫可能更快。没有与外部产品做速度比较。

另有 48 组小型随机时刻表，用前向穷举逐项核对。测试还覆盖同秒发车、跨午夜车次、禁止上下车、换乘时间等于下限、停运例外和输入转义。

## 从原始数据生成

使用 Python 3.11+ 标准库，测试和基准另需 Node.js 22+。下载 [原始 GTFS 快照](https://github.com/wensimehrp/chinese-railway-gtfs/releases/download/gtfs-20261124-112841/output_gtfs.zip) 至项目目录，在项目根目录执行以下命令。

```sh
python build.py output_gtfs.zip --date 2026-12-14 --out dist/RailMargin.html --json dist/day.json
python -m unittest discover -s tests -v
node --test tests/profile.test.js
node bench/compare.js dist/day.json AOH dist/run.json
```

其他日期可替换 --date。使用自己的 GTFS ZIP 时加上 `--credit "数据来源及许可"` 并自行确认使用权限。源码不需要下载时刻表即可运行自动测试。

- 仅支持单一时区、固定时刻、route_type=2 的列车。按服务日和例外日筛选，允许 00:00 至 167:59:59 的原始 GTFS 时间，保留所选自然日内的乘车段。未实现夏令时切换、频率发车、跨站步行、GTFS 专用换乘规则或随叫随停。仅普通上下客标记允许上车或下车。
- 本次纳入 1,021 个此前服务日出发的跨日实例。首站只使用发车字段，末站只使用到达字段。跳过 77 条中途时间异常或站间时序不成立的候选车次记录，计数在按自然日截取前完成。
- 时刻表与页面均为静态文件。修改日期需重新生成。构建会替换指定的输出文件。

## 数据与许可

代码使用 [MIT](LICENSE)。随版本发布的时刻表和示例行程源于 Jeremy Gao (wensimehrp) 的 [Chinese Railway GTFS，2026-11-24 快照](https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261124-112841)，依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 提供。本站按自然日筛选、规范化事件并计算了预案，未复制站点坐标或路线形状。快照由社区整理，项目与铁路运营方无隶属关系。
