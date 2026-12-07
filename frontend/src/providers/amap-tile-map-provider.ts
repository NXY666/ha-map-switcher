import type {TileLayerSpec, TileMapSpec} from './tile-map-provider.js';
import {TileMapProvider} from './tile-map-provider.js';

const AMAP_CONTENT_BITS = {land: 1, roads: 2, labels: 4, buildings: 8};
const AMAP_LABEL_MAX_ZOOM = 18;

interface AmapTileOptions {
	map_type: 'road' | 'imagery';
	map_contents?: (keyof typeof AMAP_CONTENT_BITS)[];
	map_quality?: 'hd' | 'sd';
}

function amapTileUrl(style: number, scale: number, mask?: number) {
	const url = `https://wprd01.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=${scale}&style=${style}`;
	return mask === undefined ? url : `${url}&ltype=${mask}`;
}

export class AmapTileMapProvider extends TileMapProvider<AmapTileOptions> {
	override get invertInDarkMode(): boolean {
		return this.settings?.map_type !== 'imagery';
	}

	protected override buildSpec({
		map_type = 'road',
		map_contents = Object.keys(AMAP_CONTENT_BITS) as (keyof typeof AMAP_CONTENT_BITS)[],
		map_quality = 'hd'
	}: Partial<AmapTileOptions> = {}): TileMapSpec {
		const grid = 'gcj02';
		if (map_type === 'imagery') {
			return {grid, layers: [{template: amapTileUrl(6, 1), maxZoom: 18}]};
		}

		const mask = map_contents.reduce((bits, content) => bits | AMAP_CONTENT_BITS[content], 0);
		const labels = AMAP_CONTENT_BITS.labels;
		if (!mask) {
			return {grid, layers: []};
		}
		if (mask === labels) {
			return {grid, layers: [{template: amapTileUrl(8, 1, labels), maxZoom: AMAP_LABEL_MAX_ZOOM}]};
		}

		const hd = map_quality === 'hd';
		const template = hd ? amapTileUrl(7, 2, mask & ~labels) : amapTileUrl(7, 1, mask);
		const layers: TileLayerSpec[] = [{template, maxZoom: 19}];
		if (hd && (mask & labels)) {
			layers.push({template: amapTileUrl(8, 1, labels), maxZoom: AMAP_LABEL_MAX_ZOOM});
		}
		return {grid, layers};
	}
}