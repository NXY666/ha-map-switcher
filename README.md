# Map Switcher

Home Assistant 地图底图切换集成。

作者：[GreatNXY](https://github.com/NXY666)

## 安装

### 通过 HACS 安装

1. 在 HACS 菜单中打开“自定义仓库”。
2. 添加 `https://github.com/NXY666/ha-map-switcher`，类别选择 `Integration`。
3. 搜索并下载 `Map Switcher`。
4. 重启 Home Assistant。

### 手动安装

下载本仓库，将 `custom_components/map_switcher` 文件夹复制到 Home Assistant 的 `config/custom_components/` 下，然后重启 Home Assistant。

## 配置

### 添加和选择底图

1. 进入“设置 > 设备与服务 > 添加集成”，搜索 `地图切换器`，点击后即完成添加。
2. 在集成页点击“添加底图”，选择类型（如“百度地图（矢量）”），填写名称和参数后保存。可以添加多条同类型底图。
3. 点击集成页上的“配置”，在“当前底图”中选择要使用的底图后保存。
4. 刷新浏览器或 App 中的 Home Assistant 页面。

### 修改配置

在集成页可以单独重命名、编辑或删除各条底图。重命名不会改变当前选择，切换底图也不会清除其他底图的配置。修改后需刷新页面生效。

## 许可证

本项目使用 [AGPL-3.0-only](LICENSE) 许可证。