import {BaiduMapProvider} from './baidu-map-provider.js';
import {injectMaps} from './map-injector.js';
import {AmapTileMapProvider, BaiduTileMapProvider, TiandituTileMapProvider, TileMapProvider} from './tile-map-provider.js';

(async () => {
	let connection;
	if (!window.hassConnection) {
		const previousReady = window.hassConnectionReady;
		connection = await new Promise(resolve => {
			window.hassConnectionReady = (connection) => {
				previousReady?.(connection);
				resolve(connection);
			};
		});
	} else {
		connection = await window.hassConnection;
	}
	const {conn} = connection;
	const config = await conn.sendMessagePromise({type: 'map_switcher/config'});
	if (!config.enabled) {
		return;
	}
	const settings = config.provider_config;
	switch (config.provider) {
		case 'baidu_vector_map':
			injectMaps(new BaiduMapProvider(settings));
			break;
		case 'tianditu_tile_map':
			injectMaps(new TiandituTileMapProvider(settings.api_key, settings.map_type, settings.show_labels));
			break;
		case 'arcgis_imagery_tile_map':
			injectMaps(new TileMapProvider('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', settings.tile_max_zoom));
			break;
		case 'custom_tile_map':
			injectMaps(new TileMapProvider(settings.tile_url, settings.tile_max_zoom, settings.coordinate_system));
			break;
		case 'amap_tile_map':
			injectMaps(new AmapTileMapProvider(settings));
			break;
		case 'baidu_tile_map':
			injectMaps(new BaiduTileMapProvider(settings));
			break;
		default:
			throw new Error(`Unknown map provider: ${config.provider}`);
	}
})();
