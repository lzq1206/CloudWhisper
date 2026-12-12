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

本地使用 Python 3.12 和 Node.js 24，在仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run build
python -m pip install -r requirements.txt
python -m unittest
python build.py
python publish.py
python -m http.server 3000 --directory dist
```

`cache/` 存放可复用的分时次产品，`site/data/` 为发布时生成的文件。每个 .bin 文件为低、中、高三层的 uint8 云量百分数，各层 181 行 × 241 列，由北向南、由西向东，255 表示无可用观测。

## 真彩色与区域检验

真彩色用葵花 9 号 B03、B02、B01 构成 RGB，在 2 km 红外像元范围平均可见光计数，经 HSD 系数转换为反射率，按太阳高度校正并调整伽马。晨昏渐变到灰度红外，夜间无可见光。可见光文件缺失时保留红外，并标注回退。冷启动还需下载可见光原始分段文件。

省级和地级边界来自[阿里云 DataV](https://datav.aliyun.com/portal/school/atlas/area_selector)，仅作简化示意。site/areas.json 中 rings 使用 1200×900 画布坐标，cells 是原始行政区内 0.25° 格点中心的行优先索引。无可用地市边界时优先使用省级范围，范围外可用就近 5×5 格点。行政区跨越地图边缘时只统计图内部分。

regional.py 逐时分层按有效格点面积加权计算绝对误差，再平均最近 48 小时的配对时次。区域综合值对三层的时间平均等权，遮挡导致每层有效时次数可能不同，每个参与比较的层不足 3 个时次时不排名。regions.json 和 nearby.dat 每条记录按 EC 三层、GFS 三层、配对时次三层排列，误差以 0.1 个百分点计，附近格点文件为小端 uint16。


## 弱网与移动端

`publish.py` 生成 dist 目录。首页按顺序内置静态预览、最新分层图、格点、首个未来预报、行政区检验以及最近白天的可见光合成。浏览器只需能访问本站，不直接访问气象源站。其余时次按需请求，超时重试，单个模式失败不影响可用卫星图。若网络无法连接 GitHub Pages，页面也无法首次加载。可提前下载 offline.html，文件内含本次构建的全部时次，离线时不更新。

发布版以 gzip 压缩的原始字节传输云层类别，避免浏览器的灰度色彩转换改变类别。显示副本仅对周围 8 点中至少 6 点有云的晴空小孔填入邻域主类颜色，缺测点不填。后台评分及格点观测仍基于未经平滑的原始分类。解压采用随页面打包的 fflate 0.8.2，授权见 vendor/fflate.LICENSE。


## 界面与视频

React、Vite 和 Tailwind CSS 负责构建页脚和 Lucide 图标，发布脚本将预渲染内容、字体及静态封面写入首页。页脚进入视口后才加载播放器。本站 HLS 短片基于 2026 年 12 月 12 日 03 UTC 的葵花 9 号云图纹理渲染，地球弧面、光照和运动为装饰效果，不作为气象观测使用。浏览器启用省流量或减少动态效果时，以及使用离线版时，保留静态封面。字体 Barlow 和 Instrument Serif 的 OFL 授权随站点发布。
