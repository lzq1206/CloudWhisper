# CloudWhisper

东亚卫星云图与 ECMWF IFS、NOAA GFS 分层云量预报对比。

https://lzq1206.github.io/CloudWhisper/

## 数据和计算

- 覆盖 90°E–150°E、10°N–55°N，页面显示北京时间，后台按 UTC 选择时次。每 3 小时更新一次。历史窗口含两个端点共 17 帧，未来预报间隔为 3 或 6 小时。
- [JMA Himawari-9 / NOAA AWS](https://registry.opendata.aws/noaa-himawari/) 的 AHI B07、B13、B15 原始计数经文件头标定转换为亮温。用 10.4–12.4 μm、10.4–3.9 μm 亮温差及 10.4 μm 亮温增强云图。NOAA CMSK 判云，CHGT 有效云顶气压按 440、680 hPa 分层。底图取自 [Natural Earth](https://www.naturalearthdata.com/)。
- [ECMWF IFS 开放数据](https://www.ecmwf.int/en/forecasts/datasets/open-data)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）与 [NOAA GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/) 均取 0.25° 瞬时分层云量。本站提取、裁剪、重采样并计算误差。历史统一取提前 12、15、18 或 21 小时的 00/12 UTC 预报。未来取预留 8 小时发布时间的最近一轮 00/12 UTC 预报。
- 逐格采用 5×5 个等经纬子样本，剔除反演无效和上层遮挡像元，可比较样本少于 60% 则跳过该层该格。每层计算按纬度余弦加权的平均绝对误差（百分点），对三层等权平均，再对双模式均有效的时次等权平均。结果只代表此区域、此时间窗与可见云顶的一致性。模式的垂直分层定义不同，卫星存在视差及遮挡，不能直接验证所有云层。

## 运行

Pages 来源设为 GitHub Actions。工作流在推送、手动运行和每 3 小时第 42 分钟触发。首轮下载约 20 GB，后续复用压缩缓存。数据源不完整时保留时间轴缺口，若没有配对检验或没有双模式预报，工作流停止发布以保留上一版。

本地使用 Python 3.12，在仓库根目录运行以下命令。

```sh
python -m pip install -r requirements.txt
python -m unittest
python build.py
python -m http.server 3000 --directory site
```

`cache/` 存放可复用的分时次产品，`site/data/` 为发布时生成的文件。每个 .bin 文件为低、中、高三层的 uint8 云量百分数，各层 181 行 × 241 列，由北向南、由西向东，255 表示无可用观测。
