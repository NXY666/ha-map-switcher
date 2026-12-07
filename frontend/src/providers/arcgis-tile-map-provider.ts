import type {TileMapSpec} from './tile-map-provider.js';
import {TileMapProvider} from './tile-map-provider.js';

interface ArcgisTileOptions {
	max_zoom: number;
}

export class ArcgisTileMapProvider extends TileMapProvider<ArcgisTileOptions> {
	override get invertInDarkMode(): boolean {
		return false;
	}

	protected override buildSpec({max_zoom: maxZoom = 19}: ArcgisTileOptions): TileMapSpec {
		const template = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
		return {grid: 'wgs84', layers: [{template, maxZoom}]};
	}
}