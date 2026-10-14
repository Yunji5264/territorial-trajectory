# Territorial Trajectory Visualizer

## Checking the running server

`GET /api/health` identifies the running process (PID, start time, server file,
data root, topology root, and supported capabilities). After editing backend code,
stop the existing server with Ctrl+C and run `npm.cmd start` again. A frontend build
does not reload an already running Node server. `EADDRINUSE` means the old process
still owns the port; starting another server on a different port does not fix that
existing URL.

Check the actual URL used by your browser:

```powershell
Invoke-RestMethod 'http://127.0.0.1:4173/api/health'
Invoke-RestMethod 'http://127.0.0.1:4173/api/trajectory/TRAJ1/scope-context?state=0&display=country'
```

The second response uses `displayScopeLevel = country`, Region context geometry,
and a Département overlay for scope 40. It reads the shard paths from
`ref/ref_spatial_topojson/manifest.json`; no France topology file is needed.
`country`, `COUNTRY`, `france`, and `FRANCE` resolve to the same display level.
Default paths and relative `TRAJECTORY_DATA_ROOT` overrides resolve from the server
directory, regardless of the shell's working directory. Unknown API paths return
`API_ROUTE_NOT_FOUND`; missing files return `LOCAL_RESOURCE_NOT_FOUND` with their
resolved path. An old server returning only `Local file not found` must be restarted.

独立的 JavaScript / D3 可视化工具。Node.js 在本地读取 metadata、Parquet 和空间参考，浏览器呈现两个互补区域。不需要 Power BI，也不连接原服务器。

## 启动

在此目录打开 PowerShell：

```powershell
npm.cmd install
npm.cmd run build
npm.cmd start
```

打开 http://127.0.0.1:4173 。服务默认监听 `0.0.0.0`，因此同一局域网或容器代理也可以通过主机 IP 和端口访问完整 TRAJ1 页面。`0.0.0.0` 是监听地址，不是浏览器访问地址；本机仍使用 `127.0.0.1`。当前工作区已经安装依赖并完成构建，后续直接 `npm.cmd start` 即可。不要直接双击 HTML；数据接口需要本地服务。

默认数据根目录为本项目的父目录，布局：

```text
metadata-capture-datalake/
  catalog.json
  analytical/TRAJ1.metadata.json
  TRAJ1/*.parquet
  ref/ref_spatial_geometry/*_geometry.csv
  ref/ref_spatial/*.csv
  metadata-capture/reference.py
  trajectory-visualizer/
```

也支持 `analytical/TRAJ1/*.parquet`。元数据中的服务器对象路径只用于识别文件名，不会发起远程请求。新增 trajectory 时按相同结构添加 `TRAJ<number>.metadata.json` 和分析文件，重启服务即可。metadata 文件发现与 `catalog.analytical.trajectories` 合并，不需要为测试修改 catalog。

更换数据目录或端口：

```powershell
$env:TRAJECTORY_DATA_ROOT = 'D:\trajectory-data'
$env:PORT = '4174'
$env:HOST = '0.0.0.0'
npm.cmd start
```

如需恢复为仅本机访问，可在启动前设置 `$env:HOST = '127.0.0.1'`。部署到 Render 等平台时保持 `HOST=0.0.0.0`，并使用平台提供的 `PORT`。

## 两个区域

**Dynamic State-based Visualization Zone**

- Natural：上方显示每个 state 的时间范围；保留元数据中的状态顺序。
- Customized：上方显示 state 序列，左侧增加 temporal scope。
- 左侧 D3 地图读取当前 state 的 spatial scope，自动适配边界；支持滚轮缩放、拖动、放大/缩小及 Fit。
- 主题树直接从 `metadata-capture/reference.py` 的 `THEME_FOLDER_STRUCTURE` 读取。仅保留 scope 所涉及节点和祖先路径。不会执行 Python 文件或初始化其中的远程连接。
- 多指标卡片、单/双指标排名、环形图、指标地图，以及原版法国大区/ Landes 地图。可调整 Top N、指标、排序、高亮/过滤，播放整个 state 序列。
- 地图表达 scope；指标地图表达观测值，两者不混淆。完整 state 的派生值不会复制成每个市镇的值。

**Synthetic Trajectory Visualization Zone**

- 汇总 state 数、指标数、空间上下文数和主题数。
- 指标趋势和逐状态对照表；图上点击观测点可定位到 Dynamic 区域的对应 state。
- 只有相邻状态的空间范围、主题范围、时间粒度/期间长度、指标公式、聚合和粒度一致时，才绘制连线及变化率。
- 缺失值不变为零，不跨缺失 state 连线，不自动累计不同范围的值。
- 可导出当前指标的全轨迹比较 CSV，包含空间、主题及来源信息。

## 空间参考

已配置 region、academie、departement、arrondissement_departemental、epci、canton、commune、arrondissement_communal、iris、bassin_vie_2022、zone_emploi_2020、zone_emploi_2010、ept 和 grand_quartier 的边界文件映射。France country 范围可由 region 边界组合。

优先读取 `ref/ref_spatial_topojson/manifest.json` 索引中的压缩 TopoJSON 分片，只解压涉及的分片。未转换的层级仍可从 `ref/ref_spatial_geometry` 按 code 提取 WKT 边界；缺失时使用 trajectory 自带 geometry，或从 `ref_spatial_complet.csv` 的 Geo Shape 按行政代码组合。只有代码和名称、没有任何几何数据时，会明确提示缺少边界。

大型 CSV 采用逐行读取，返回匹配范围，并对显示边界做轻量简化，不修改原文件。首次读取某个层级可能较慢，后续使用服务进程内缓存。下载目录中的 `zone_emploi_2010_geometry.csv` 为空文件，无法据此显示该层级；不能把“已配置层级”理解为所有地区都一定有边界。

### TopoJSON 转换

本地参考数据已完成转换和逐分片解码核验：14 个层级（其中 zone_emploi_2010 为空）、162,445 个要素。原始几何 CSV 共约 5,587.8 MB；压缩几何及 manifest 共约 228.4 MB，空间隶属关系索引约 2.63 MB，总输出约 231.0 MB。原始文件保留。

```powershell
npm.cmd run convert:spatial
```

输出位于 `ref/ref_spatial_topojson/`，包含：

- `manifest.json`：层级、代码、名称、分片位置、数量、源文件大小与转换参数。
- `<level>/<signature>/*.topojson.gz`：有共享边界的 TopoJSON 分片，带 gzip 压缩。
- `hierarchy.json.gz`：不含重复几何的轻量行政隶属关系。

转换按层级顺序执行，并限制每批顶点/要素数量以控制内存。原文件保留；重复运行会跳过源文件与参数未变化的已完成层级。也可指定层级，例如 `npm.cmd run convert:spatial -- commune iris`。转换完成后重启服务，以加载新索引。

默认先建立拓扑，再按三角形面积 `5e-9` 平方度进行显示用简化，并进行 `1e6` 量化；共享弧在分片内共同简化。它是显示用几何，不是测量级无损副本；不同分片独立量化。需要关闭简化时，可设置 `$env:TOPO_MIN_AREA='0'` 后重新转换。压缩目录本身包含名称和空间隶属关系，可作为轻量部署的空间参考；其他 trajectory metadata、Parquet、主题框架仍需保留。

## 右侧数据与工具栏

### Calculated indicators（按视图上下文计算）

点击右侧 `+ Create indicator`，填写名称、公式并勾选公式引用的已有指标。点击 Preview 会创建仅在当前服务会话中可用的临时定义，立即可以放入排行榜、双柱图、地图、KPI 和趋势图；切换 Spatial view、Temporal view、state 或空间筛选后会重新计算。点击 `Save to analytical zone` 才会通过后端写入 `analytical/TRAJ*.metadata.json` 与 `catalog.json`；保存的是定义、依赖和可达能力，不是当前图表数值。页面重载后，同一 ID 会从 metadata 恢复，重复保存不会复制定义。

Window 2 和可视化调用 `trajectory construction/calculated_indicator_service.py` 的同一套公式与能力判定。新定义含 `sourceIndicatorIds`、`sourceFieldReferences`、`lineage`、`finestReachableSpatialLevel`、`finestReachableTemporalLevel`、可用视图层级和持久化状态。Landes 的 département 是 scope；如果所有来源可达 commune，则该定义也能在 commune 显示。跨来源的最细能力取共同可达层级；缺少有效映射时拒绝细分，不复制较粗来源值。比率在当前过滤范围内重新计算分子和分母。

后端运行该服务需要 Python 3.12+ 与 pandas。可用 `TRAJECTORY_PYTHON` 指定解释器路径；此工作区已有隔离测试运行时 `.test-runtime/python/python.exe`。公式仅支持 SUM / AVERAGE / AVG / MIN / MAX / COUNT、CALCULATE 的条件和 DIVIDE 等现有受限语法。地图要求一次只表达一个时间周期；若把全年 state 切到月度视图并产生多个周期，先回到 state 时间层级再使用地图。旧 TRAJ1 的历史 derived 值仍按其原始 metadata 的存储值显示并提示重算差异；新建指标使用 contextual 定义。

右侧工作区采用图表工具、字段槽和数据列表组织：

1. 选择 Dynamic 或 Synthetic 目标区域。
2. 点击 Ranking、Dual bars、Ring、Map、KPI 或 Trend 工具；历史变体仍可通过 View 下拉框选择。
3. 在 Data 中按名称/指标 ID 搜索。指标按候选数据源和派生指标分组。
4. 选择赋值角色后点击指标，或直接拖到 Primary / Secondary / Synthetic 字段槽。

字段列表标记当前绑定，未关联当前 state 的指标显示为淡色；仍允许选择这些指标，以便沿轨迹观察其可用性。选择新 state 时，所选图表与指标绑定保留，当前值及范围更新。

## 双 racing bar 的数轴

v3 两个变体均提供 Auto / Shared / Independent：

- Auto 比较当前可见条形的两个正最大值，比例小于 10 时使用统一数轴，否则使用独立数轴；仅一个正最大值时使用统一轴。
- Shared 强制相同 domain，并只显示一条刻度轴。Independent 各自计算 domain。
- 每次渲染按当前最大值重新计算，过滤、前进和后退均可缩小上限，不累计历史最大值。
- 步长选取接近 `最大值 / 20` 的 1/2/5 数列值。上限为**严格大于最大值的最小步长倍数**。
- 例如 `980 → 1002 → 980` 使用步长 50，上限为 `1000 → 1050 → 1000`。最大值恰为 1000 时，因为严格大于的规则，上限为 1050。
- 末端刻度明确显示 domain 上限，使用足够精度区分 `1k` 和 `1.05k`。排序切换不改变数轴绑定的指标。

明细通过字段元数据和常见代码字段匹配空间范围；commune 到 département 支持行政代码关系，其他常见父级可通过 `ref_spatial_complet.csv` 建立关系。无法确定匹配、或需要把粗粒度观测拆分到细粒度时，不进行猜测聚合。

## 数据语义和当前 TRAJ1

- 同时支持 state 内嵌指标和 schema v3 的 `indicatorIds` / `attributeIds` 引用。
- 指标仅在其关联 state 中使用；候选数据同时受状态关联、空间范围和时间范围约束。
- sum / mean / average / avg / min / max / count 按定义执行。未定义或不支持的聚合显示缺失。
- 空派生值可使用受限公式解析器重算，支持 SUM / AVERAGE / MIN / MAX / COUNT、CALCULATE 的单表条件和 DIVIDE；不执行 `eval`，不声称支持完整 DAX。
- 有存储值时保留该值；如果受支持公式在本地重算结果不同，明确显示差异。
- 当前 TRAJ1：2018–2022，共 5 个 Natural states、69 个不同指标；2018 不关联学校数据。
- 核验样例：2018 人口总量约 410355；11–14 岁人口重算约 19446.2384；2019 学生总量 19351。
- 下载的入学率存储值为 0，而 2019 本地公式校验约 0.9933725。页面保留 0 并提示差异；未修改源数据。

## 原组件迁移范围

`legacy/` 保存来自原 SPAM 工作区的 12 个组件目录及样式。构建后运行不依赖原 SPAM 路径。

界面提供 racingbar 原始多指标版本、v1/v2 的两个变体、v3 双指标的两个变体、anneau、franceGeo、communeGeo、territorialvisual 的图表入口。原时间轴源码保留；主导航使用新的统一轴，以支持任意 state 顺序及 Customized trajectory。

Power BI 的 DataView、SelectionManager 和筛选调用由独立数据适配器与页面状态替代。页面保留原绘图组件，宿主布局与新 scope 地图按本次需求实现；未验证与 Power BI 报表逐像素一致。原 `PowerBI-visuals-BarChartRace-master` 为历史第三方参考工程，不作为本工具的运行组件。

## 验证与维护

```powershell
npm.cmd test
node scripts/browser-check.mjs
node scripts/customized-browser-check.mjs
node scripts/workbench-browser-check.mjs
node scripts/measure-smoke.mjs
node scripts/calculated-browser-check.mjs
node scripts/verify-spatial.mjs
& '..\.test-runtime\python\python.exe' -s '..\trajectory construction\tests\test_derived_storage.py' -v
```

浏览器脚本需要先启动服务，并使用本机 Microsoft Edge。测试覆盖实际 TRAJ1 的数值/空值、状态过滤、主题树、几何解析与浏览器交互；Customized UI 使用明确标记的合成测试 fixture 加真实参考边界，不会新增或修改下载的 metadata。

关键代码：`lib/data.mjs` 数据适配；`lib/spatial.mjs` 空间参考；`lib/model.mjs` 比较语义；`src/scope-map.js` 新 D3 地图；`src/app.js` 页面交互。`scripts/import-visuals.mjs` 可从原 SPAM 重新复制源码，会覆盖 `legacy/`，日常构建无需执行。

实现参考：[D3 zoom](https://d3js.org/d3-zoom)、[D3 geographic projections](https://d3js.org/d3-geo/projection)、[hyparquet](https://github.com/hyparam/hyparquet)。原组件作者及来源保留在 `legacy/` 源文件中。


### Indicator display aliases and Synthetic KPIs

Select a Dynamic visual and edit Primary display name (or Secondary display name for Dual bars) next to its indicator binding. The optional primaryLabelOverride/secondaryLabelOverride belongs to the visual instance. Clearing it restores the canonical name; changing the indicator clears the corresponding old alias. Compatible chart-type, playback, spatial, filter and layout changes retain the alias. These presentation edits never write analytical metadata, formulas or catalog entries.

Synthetic coverage uses dashboard.dynamicIndicators, deduplicated by stable indicator ID across full Dynamic visuals and Dynamic KPI bindings. An unambiguous explicit Dynamic alias is reused for Synthetic headings and KPI labels. Conflicting aliases use the canonical indicator name; selecting a different visual never changes that policy.

Trajectory overview contains structural counts. Indicator KPI Summary is a separate bounded, vertically scrollable card grid. Each indicator uses the last finite value in the same full-trajectory series as its Synthetic line. The range identifies the first and last available observations. Changes require at least two observations with compatible comparison keys and units; missing values are never zero-filled. A zero baseline permits absolute change but no percentage. Colors/arrows encode mathematical direction only. Customized ranges show ordered state positions, without assuming regular time. Min/max require comparable contexts; temporal averages and annual growth are not inferred without explicit semantics. Calculated series use the shared contextual evaluation service at each state's scope, independently of a visual's local grain or playback position.

Browser verification: node scripts/synthetic-kpi-alias-browser-check.mjs (application running on port 4173). Fixtures test Natural/Customized trajectories and contextual evaluation without writing analytical data.

### Calculated KPI comparison and visualization creation modes

Dynamic KPI comparison calls the same contextual calculated-indicator endpoint for the current ordered state and its immediately preceding state. Both requests retain the visual's supported spatial/temporal level and filter selection. Their evaluated metrics receive comparison keys derived from the actual state scope, formula, aggregation, granularity and unit. Only compatible keys produce a delta. Missing dependencies remain unavailable. A zero preceding value shows the absolute direction and reports the percentage as unavailable.

The visualization inspector has an explicit `edit` or `create` editor mode. `+ Add visualization` only enters Create mode; it creates no visual, clears type highlighting and hides instance-specific fields. Choosing a type creates exactly one new visual or KPI, selects it and returns to Edit mode. Cancel or selecting an existing card leaves the prior visual unchanged. Browser verification: `node scripts/calculated-kpi-create-browser-check.mjs`.

### Dashboard ordering

In the Dynamic zone, KPI cards and full visualization cards have separate ordered arrays in `lib/dashboard-model.mjs`. Drag the six-dot header handle in Grid mode. It is the only visible reorder control; there are no header reorder arrows. For keyboard access, focus the handle and use Left/Up to move earlier or Right/Down to move later, including across page boundaries. Pagination is recalculated from the global order. Focus and Compare keep the Grid order and disable full-visual reordering. A completed move is one Undo/Redo action. Chart marks and map pan remain independent of the drag handle. KPI value-change arrows remain part of the analytical content.

Synthetic indicator order is derived from the visible Dynamic section order: Dynamic KPI cards first, then full visualizations, with a Dual bar's primary binding before its secondary binding. Stable indicator IDs are deduplicated at first occurrence. Synthetic KPI and trend cards follow this same sequence. Synthetic indicator cards cannot be independently reordered because that would conflict with the Dynamic-derived sequence. `node scripts/dashboard-reorder-browser-check.mjs` verifies pointer movement, keyboard actions on the handle, ordering, Map lifecycle and history.

### Dynamic video export

Use **Export video** in the Dynamic zone header. The browser records the current Dynamic layout (including timeline, context, KPI cards and visible charts) across the real ordered trajectory states and downloads `<trajectory>_dynamic_visualization.webm`. The page header, editing sidebar and Synthetic zone are excluded. Grid pagination, Focus/Compare, aliases and spatial selection are retained. Export restores the original state, configuration and map viewport on completion, cancellation or failure; its internal navigation does not enter Undo/Redo history.

The exporter calls the same state/context and calculated-indicator pipeline as normal playback. A render coordinator waits for outstanding data/render work; the recorder captures the live HTML/SVG composition through an inline-styled SVG foreignObject and canvas. Canvas capture targets 24 fps with supported WebM VP9/VP8 codecs. Each state is held for at least the selected playback duration; rendering and data-loading time can extend the recording. During loading the last complete frame remains visible. Large dashboards can reduce the actual frame rate. Keep the browser tab visible during export. Capture is local and does not use an external video service.

Verified with Microsoft Edge; other browsers require working SVG foreignObject rasterization, canvas.captureStream and MediaRecorder WebM support. Unsupported APIs and render failures produce a visible error. Cancel (or Escape) stops the export and restores the dashboard.

Browser checks: `node scripts/video-export-browser-check.mjs` uses real TRAJ1 data, Dax selection, no-data/data maps, playback of the downloaded file and cancellation. `node scripts/video-export-customized-browser-check.mjs` uses a Customized controller fixture over real TRAJ1 observations, Compare layout and an unsupported-recorder check.

### Indicator map geometry

Indicator maps request geometry by trajectory state scope and visual level. The Spatial Reference hierarchy supplies all in-scope members, independently of observations and selections. Canonical codes join values afterward. Finite numeric values (including zero) enter the quantitative scale; missing values use `#d9dee2`. Shared selection changes outlines/emphasis without removing geometry. An unchanged spatial scope and level reuse topology across temporal states. The left Spatial scope locator retains its broader contextual semantics.

After updating backend source, restart the Node server as well as rebuilding/reloading the frontend. The map response includes an `analytical-scope` contract marker so a stale server reports a restart instruction instead of falsely reporting missing boundaries.

The Indicator Map legend now draws a vertical gradient from the same quantitative scale as the map (maximum above minimum), with a separate gray No data swatch. An all-missing state has no numeric gradient or stale extrema. The main and additional Ring visuals share outside value/percentage labels, callout lines and a complete category legend; compact cards place the legend below the donut, while wide cards place it beside the donut. Browser verification: `node scripts/map-ring-legend-browser-check.mjs`.

### GitHub / Render demo data

`../demo-data` is the self-contained, Git-tracked TRAJ1 deployment package. It contains the analytical Parquet tables, geometry-free trajectory metadata, the public thematic tree, France Region/Département context boundaries, Landes commune boundaries and the reduced hierarchy required by the dashboard. Regenerate it from the unchanged full local sources with `npm run build:demo-data`.

When this package is present, `server.mjs` uses it by default. The complete local workspace remains supported explicitly:

```powershell
$env:TRAJECTORY_DATA_ROOT = '..'
npm.cmd start
```

Render uses the repository-root `Dockerfile` and `render.yaml`; the browser never downloads data from GitHub Raw. Render clones the repository, the container reads `/app/demo-data`, and all data access still passes through the application API. The Docker context excludes the full local `TRAJ1`, `analytical` and `ref` directories.

The demo package also includes prepared scope-context geometry for France,
Nouvelle-Aquitaine and Landes. These boundaries are exactly the existing scope
resolver's output, generated during packaging to avoid expanding detailed
France topology at runtime. Indicator-map detail and analytical observations
are unchanged. Unprepared scopes retain the normal hierarchy/topology resolver.

Calculated-indicator requests share one Python worker queue, with at most one
subprocess running at a time. A bounded per-loaded-trajectory cache coalesces
identical requests across Dynamic and Synthetic views, keyed by definition,
state, spatial/temporal grain and selected members. Failures are not cached;
metadata reloads invalidate results. Formulas are still evaluated in context.
The Docker build runs the bundled-data/API tests (including school coverage for
2019–2022) in the actual Linux/Python environment before publishing the image.
School coverage is unavailable in 2018 because its student source is absent.
