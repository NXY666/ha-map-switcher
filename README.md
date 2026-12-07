# Map Switcher

Home Assistant 地图切换集成。

作者：[GreatNXY](https://github.com/NXY666)

## 安装

### 通过 HACS 安装

[![在 Home Assistant 中打开 Map Switcher 仓库](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=NXY666&repository=ha-map-switcher&category=integration)

1. 在 HACS 菜单中打开“自定义仓库”。
2. 添加 `https://github.com/NXY666/ha-map-switcher`，类别选择 `Integration`。
3. 搜索并下载 `Map Switcher`。
4. 重启 Home Assistant。

### 手动安装

从 [GitHub Releases](https://github.com/NXY666/ha-map-switcher/releases) 下载发布版本附件中的 `map_switcher.zip`。

将 ZIP 内容解压到 Home Assistant 的 `config/custom_components/map_switcher/`，确保 `manifest.json` 直接位于该目录下，然后重启 Home Assistant。

## 配置

### 添加集成

1. 进入“设置 > 设备与服务”，点击右下角的“添加集成”。
2. 搜索并点击 `地图切换器`，即完成添加。

### 添加地图

1. 在集成页点击“添加地图”。
2. 选择地图类型，填写名称和参数后保存。可以添加多个地图，同一种类型也能添加多个。

### 切换地图

1. 点击集成页上的“配置”。
2. 在“当前地图”中选择要使用的地图；选择“不启用”可暂时恢复 Home Assistant 默认地图。
3. 保存后，刷新浏览器或 App 中的 Home Assistant 页面即可生效。

### 支持的地图提供商

| 提供商 | 类型 | 个性化 | 密钥 |
| --- | --- | --- | --- |
| 百度地图（矢量） | 路网地图 | 支持完整的自定义样式 | 需要 |
| 百度地图（瓦片） | 路网地图 | 支持较少的自定义样式 | 不需要 |
| 高德地图（瓦片） | 路网地图、卫星影像 | 支持有限的自定义样式 | 不需要 |
| 天地图（瓦片） | 路网地图、卫星影像 | 支持较少的自定义样式 | 需要 |
| ArcGIS（瓦片） | 卫星影像 | 不支持自定义样式 | 不需要 |
| 自定义（瓦片） | 通用标准瓦片 | - | - |

## 许可证

本项目使用 [AGPL-3.0-only](LICENSE) 许可证。