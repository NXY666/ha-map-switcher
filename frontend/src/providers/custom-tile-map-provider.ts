import type {TileGrid, TileMapSpec} from './tile-map-provider.js';
import {TileMapProvider} from './tile-map-provider.js';

interface CustomTileOptions {
	url_template: string;
	coordinate_system: TileGrid;
	max_zoom: number;
}

export class CustomTileMapProvider extends TileMapProvider<CustomTileOptions> {
	protected override buildSpec({
		url_template: template,
		coordinate_system: grid = 'wgs84',
		max_zoom: maxZoom = 19
	}: CustomTileOptions): TileMapSpec {
		return {grid, layers: template ? [{template, maxZoom}] : []};
	}
}