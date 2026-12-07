import type {TileLayerSpec, TileMapSpec} from './tile-map-provider.js';
import {TileMapProvider} from './tile-map-provider.js';

const TIANDITU_MAP_TYPES = {
	vector: ['vec', 18, 'cva', 18],
	imagery: ['img', 18, 'cia', 18],
	terrain: ['ter', 14, 'cta', 18],
} as const;

interface TiandituTileOptions {
	api_key: string;
	map_type: keyof typeof TIANDITU_MAP_TYPES;
	map_contents?: 'labels'[];
}

function tiandituTileUrl(layer: string, apiKey: string) {
	return `https://t0.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILECOL={x}&TILEROW={y}&tk=${encodeURIComponent(apiKey)}`;
}

export class TiandituTileMapProvider extends TileMapProvider<TiandituTileOptions> {
	override get invertInDarkMode(): boolean {
		return this.settings.map_type !== 'imagery';
	}

	protected override buildSpec({api_key, map_type, map_contents = ['labels']}: TiandituTileOptions): TileMapSpec {
		const [baseLayer, baseMaxZoom, labelLayer, labelMaxZoom] = TIANDITU_MAP_TYPES[map_type];
		const layers: TileLayerSpec[] = [{
			template: tiandituTileUrl(baseLayer, api_key),
			maxZoom: baseMaxZoom,
			minZoom: 1
		}];
		if (map_contents.includes('labels')) {
			layers.push({template: tiandituTileUrl(labelLayer, api_key), maxZoom: labelMaxZoom, minZoom: 1});
		}
		return {grid: 'wgs84', layers};
	}
}