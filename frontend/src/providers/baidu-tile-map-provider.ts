import {TileMapProvider} from './tile-map-provider.js';
import type {TileMapSpec} from './tile-map-provider.js';

interface BaiduTileOptions {
	label_style?: 'hidden' | 'normal' | 'large';
	map_quality?: 'hd' | 'sd';
}

export class BaiduTileMapProvider extends TileMapProvider<BaiduTileOptions> {
	protected override buildSpec(settings: BaiduTileOptions): TileMapSpec {
		const {label_style = 'normal', map_quality = 'hd'} = settings ?? {};
		const largeLabels = label_style === 'large';
		const styles = largeLabels ? 'ph' : 'pl';
		const hd = largeLabels || map_quality === 'hd';
		const scaler = hd ? 2 : 1;
		const showtext = label_style === 'hidden' ? 0 : 1;
		const template = `https://maponline0.bdimg.com/tile/?qt=vtile&x={x}&y={y}&z={z}&styles=${styles}&scaler=${scaler}&showtext=${showtext}`;
		return {grid: 'bd09', layers: [{template, maxZoom: hd ? 19 : 20}]};
	}
}