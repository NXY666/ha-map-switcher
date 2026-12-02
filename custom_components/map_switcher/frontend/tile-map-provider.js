import {MapProvider} from './map-provider.js';
import {correctedBasemap} from './corrected-tiles.js';

const ID = 'map-switcher-tiles';

export class TileMapProvider extends MapProvider {
	constructor(url, maxZoom = 19, coordinateSystem = 'wgs84') {
		super();
		this.url = url;
		this.maxZoom = maxZoom;
		this.coordinateSystem = coordinateSystem;
	}

	createBasemap(map) {
		if (this.coordinateSystem !== 'wgs84') {
			return correctedBasemap(map, this.url, this.maxZoom, this.coordinateSystem === 'bd09');
		}
		return {
			sources: {
				[ID]: {type: 'raster', tiles: [this.url], tileSize: 256, maxzoom: this.maxZoom},
			},
			layers: [{id: ID, type: 'raster', source: ID}],
		};
	}
}

export class BaiduTileMapProvider extends TileMapProvider {
	constructor({senior_mode = false, show_text = true, map_quality = 'hd'} = {}) {
		const styles = senior_mode ? 'ph' : 'pl';
		const hd = senior_mode || map_quality === 'hd';
		const scaler = hd ? 2 : 1;
		const showtext = show_text ? 1 : 0;
		super(`https://maponline0.bdimg.com/tile/?qt=vtile&x={x}&y={y}&z={z}&styles=${styles}&scaler=${scaler}&showtext=${showtext}`, hd ? 19 : 20, 'bd09');
	}
}

const AMAP_CONTENT_BITS = {land: 1, roads: 2, labels: 4, buildings: 8};

function amapTileUrl(style, scale, mask) {
	const url = `https://wprd01.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=${scale}&style=${style}`;
	return mask === undefined ? url : `${url}&ltype=${mask}`;
}

export class AmapTileMapProvider extends TileMapProvider {
	constructor({map_type = 'road', map_contents = Object.keys(AMAP_CONTENT_BITS), map_quality = 'hd'} = {}) {
		if (map_type === 'imagery') {
			super(amapTileUrl(6, 1), 18, 'gcj02');
			return;
		}

		const mask = map_contents.reduce((bits, content) => bits | AMAP_CONTENT_BITS[content], 0);
		const labels = AMAP_CONTENT_BITS.labels;
		const hd = map_quality === 'hd';
		let url;
		if (mask === labels) {
			url = amapTileUrl(8, 1, labels);
		} else if (mask) {
			url = hd ? amapTileUrl(7, 2, mask & ~labels) : amapTileUrl(7, 1, mask);
		}
		super(url, 19, 'gcj02');
		if (hd && mask !== labels && (mask & labels)) this.labelTemplate = amapTileUrl(8, 1, labels);
	}

	createBasemap(map) {
		if (!this.url) return {sources: {}, layers: []};
		if (!this.labelTemplate) return super.createBasemap(map);
		return correctedBasemap(map, this.url, this.maxZoom, false, this.labelTemplate);
	}
}

const TIANDITU_MAP_TYPES = {
	vector: ['vec', 18, 'cva', 18],
	imagery: ['img', 18, 'cia', 18],
	terrain: ['ter', 14, 'cta', 18],
};

export class TiandituTileMapProvider extends TileMapProvider {
	constructor(apiKey, mapType, showLabels = true) {
		const [baseLayer, baseMaxZoom, labelLayer, labelMaxZoom] = TIANDITU_MAP_TYPES[mapType];
		super(TiandituTileMapProvider.generateUrl(baseLayer, apiKey), baseMaxZoom);
		this.labels = showLabels ? new TileMapProvider(TiandituTileMapProvider.generateUrl(labelLayer, apiKey), labelMaxZoom) : null;
	}

	static generateUrl(layer, apiKey) {
		return `https://t0.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILECOL={x}&TILEROW={y}&tk=${encodeURIComponent(apiKey)}`;
	}

	createBasemap() {
		const {sources, layers} = super.createBasemap();
		sources[ID].minzoom = 1;
		if (this.labels) {
			const labelsId = 'map-switcher-labels';
			sources[labelsId] = {...this.labels.createBasemap().sources[ID], minzoom: 1};
			layers.push({id: labelsId, type: 'raster', source: labelsId});
		}
		return {sources, layers};
	}
}