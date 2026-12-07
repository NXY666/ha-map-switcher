import type {LngLatBounds, RasterSourceSpecification} from 'maplibre-gl';
import type {Basemap, BasemapFactory, MapProvider} from './map-provider.js';

export type TileGrid = 'wgs84' | 'gcj02' | 'bd09';

export interface TileLayerSpec {
	template: string;
	maxZoom: number;
	minZoom?: number;
}

interface RenderTileLayer extends TileLayerSpec {
	id: string;
}

export interface TileMapSpec {
	grid: TileGrid;
	layers: readonly TileLayerSpec[];
}

const DEG = Math.PI / 180;
const BAIDU_ZOOM_OFFSET = 18 - Math.log2(40075016.6856 / 512);

type Point = [number, number];
type Tile = { x: number; y: number; z: number };
type TileMetadata = { bitmapBounds: [Point, Point, Point, Point] };
type CorrectedGrid = Exclude<TileGrid, 'wgs84'>;

function normalizeLayers(grid: TileGrid, layers: readonly TileLayerSpec[]): RenderTileLayer[] {
	const native = grid === 'wgs84';
	const prefix = native ? 'map-switcher' : 'map-switcher-corrected';
	const baseId = native ? 'map-switcher-tiles' : 'map-switcher-corrected-base';
	return layers.map((layer, index) => {
		if (index === 0) {
			return {...layer, id: baseId};
		}
		if (index === 1) {
			return {...layer, id: `${prefix}-labels`};
		}
		return {...layer, id: `${prefix}-layer-${index}`};
	});
}

function rasterBasemap(tileLayers: readonly RenderTileLayer[]): Basemap {
	const sources: Record<string, RasterSourceSpecification> = {};
	const layers: Basemap['layers'] = [];
	for (const {id, template, maxZoom, minZoom} of tileLayers) {
		const source: RasterSourceSpecification = {type: 'raster', tiles: [template], tileSize: 256, maxzoom: maxZoom};
		if (minZoom !== undefined) {
			source.minzoom = minZoom;
		}
		sources[id] = source;
		layers.push({id, type: 'raster', source: id});
	}
	return {sources, layers};
}

async function prepareCorrectedBasemap(grid: CorrectedGrid, layers: readonly RenderTileLayer[]): Promise<BasemapFactory> {
	const [{TileLayer, _Tileset2D}, BitmapLayer, MapLibreOverlay, gcoord] = await Promise.all([
		import('@deck.gl/geo-layers').then(({TileLayer, _Tileset2D}) => ({TileLayer, _Tileset2D})),
		import('@deck.gl/layers').then(({BitmapLayer}) => BitmapLayer),
		import('@deck.gl/maplibre').then(({MapLibreOverlay}) => MapLibreOverlay),
		import('gcoord').then(({default: gcoord}) => gcoord),
	]);

	function gridPoint(lng: number, lat: number, zoom: number): Point {
		if (grid === 'bd09') {
			const span = 256 * 2 ** (18 - zoom);
			const mc = gcoord.transform([lng, lat], gcoord.WGS84, gcoord.BD09MC);
			return [mc[0] / span, mc[1] / span];
		}
		const [lon, latitude] = gcoord.transform([lng, lat], gcoord.WGS84, gcoord.GCJ02);
		return [(lon + 180) / 360 * 2 ** zoom, (1 - Math.asinh(Math.tan(latitude * DEG)) / Math.PI) / 2 * 2 ** zoom];
	}

	function tileCorner(column: number, row: number, zoom: number): Point {
		let gcj: Point;
		if (grid === 'bd09') {
			const span = 256 * 2 ** (18 - zoom);
			gcj = gcoord.transform([column * span, row * span], gcoord.BD09MC, gcoord.GCJ02);
		} else {
			gcj = [column / 2 ** zoom * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * row / 2 ** zoom))) / DEG];
		}
		let point = gcj;
		for (let step = 0; step < 4; step++) {
			const forward = gcoord.transform(point, gcoord.WGS84, gcoord.GCJ02);
			const dx = gcj[0] - forward[0], dy = gcj[1] - forward[1];
			if (Math.max(Math.abs(dx), Math.abs(dy)) < 1e-8) {
				break;
			}
			point = [point[0] + dx, point[1] + dy];
		}
		return point;
	}

	function ranges(bounds: LngLatBounds, zoom: number) {
		const limit = grid === 'bd09' ? 74 : 85.05112878;
		const south = Math.max(-limit, bounds.getSouth()), north = Math.min(limit, bounds.getNorth());
		if (north < south) {
			return [];
		}
		const west = bounds.getWest(), east = bounds.getEast() + (bounds.getEast() < west ? 360 : 0);
		const start = ((west + 180) % 360 + 360) % 360 - 180;
		const end = start + east - west;
		const intervals = east - west >= 360 ? [[-180, 180]] : end > 180 ? [[start, 180], [-180, end - 360]] : [[start, end]];
		return intervals.map(([left, right]) => {
			const corners = [[left, south], [right, south], [right, north], [left, north]].map(([lng, lat]) => gridPoint(lng, lat, zoom));
			const columns = corners.map(point => point[0]), rows = corners.map(point => point[1]);
			let xmin = Math.floor(Math.min(...columns)) - 1, xmax = Math.floor(Math.max(...columns)) + 1;
			let ymin = Math.floor(Math.min(...rows)) - 1, ymax = Math.floor(Math.max(...rows)) + 1;
			if (grid === 'gcj02') {
				xmin = Math.max(0, xmin);
				xmax = Math.min(2 ** zoom - 1, xmax);
				ymin = Math.max(0, ymin);
				ymax = Math.min(2 ** zoom - 1, ymax);
			} else {
				const span = 256 * 2 ** (18 - zoom);
				const lastColumn = Math.floor(20037726.37 / span), lastRow = Math.floor(12474104.17 / span);
				xmin = Math.max(-lastColumn - 1, xmin);
				xmax = Math.min(lastColumn, xmax);
				ymin = Math.max(-lastRow - 1, ymin);
				ymax = Math.min(lastRow, ymax);
			}
			return {xmin, xmax, ymin, ymax};
		});
	}

	function visibleTiles(bounds: LngLatBounds, viewZoom: number, maxZoom: number) {
		const minZoom = grid === 'bd09' ? 3 : 0;
		let zoom = Math.min(maxZoom, Math.max(minZoom, Math.round(viewZoom + (grid === 'bd09' ? BAIDU_ZOOM_OFFSET : 1))));
		let boxes = ranges(bounds, zoom);
		while (zoom > minZoom && boxes.reduce((sum, box) => sum + (box.xmax - box.xmin + 1) * (box.ymax - box.ymin + 1), 0) > 160) {
			boxes = ranges(bounds, --zoom);
		}
		const tiles: Tile[] = [];
		const seen = new Set<string>();
		for (const {xmin, xmax, ymin, ymax} of boxes) {
			for (let column = xmin; column <= xmax; column++) {
				for (let row = ymin; row <= ymax; row++) {
					const key = `${column},${row}`;
					if (seen.has(key)) {
						continue;
					}
					seen.add(key);
					tiles.push({x: column, y: row, z: zoom});
				}
			}
		}
		return tiles;
	}

	function tileCoordinates({z: zoom, x: column, y: row}: Tile): TileMetadata['bitmapBounds'] {
		const top = grid === 'bd09' ? row + 1 : row, bottom = grid === 'bd09' ? row : row + 1;
		return [
			tileCorner(column, bottom, zoom),
			tileCorner(column, top, zoom),
			tileCorner(column + 1, top, zoom),
			tileCorner(column + 1, bottom, zoom),
		];
	}

	return map => {
		let overlay: InstanceType<typeof MapLibreOverlay> | undefined;

		function imageLayer({id, template, maxZoom}: RenderTileLayer, beforeId: string | undefined) {
			class CorrectedTileset extends _Tileset2D {
				override getTileIndices() {
					return visibleTiles(map.getBounds(), map.getZoom(), maxZoom);
				}

				override getTileMetadata(index: Tile) {
					const bitmapBounds = tileCoordinates(index);
					const longitudes = bitmapBounds.map(([lng]) => lng), latitudes = bitmapBounds.map(([, lat]) => lat);
					return {
						bitmapBounds, bbox: {
							west: Math.min(...longitudes), south: Math.min(...latitudes),
							east: Math.max(...longitudes), north: Math.max(...latitudes),
						}
					};
				}
			}

			return new TileLayer<ImageBitmap | null, { beforeId?: string }>({
				id, beforeId, TilesetClass: CorrectedTileset, minZoom: grid === 'bd09' ? 3 : 0,
				refinementStrategy: 'no-overlap', maxRequests: 12,
				async getTileData({index: {x, y, z}, signal}) {
					const url = template.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
					const response = await fetch(url, {signal});
					if (!response.ok) {
						throw new Error(`${id} tile ${z}/${x}/${y}: HTTP ${response.status}`);
					}
					const bitmap = await createImageBitmap(await response.blob(), {premultiplyAlpha: 'none'});
					if (!signal?.aborted) {
						return bitmap;
					}
					bitmap.close();
					return null;
				},
				onTileUnload: tile => tile.content?.close(),
				renderSubLayers: ({id: sublayerId, data, tile}) => data && new BitmapLayer({
					id: `${sublayerId}-bitmap`, image: data, bounds: (tile as typeof tile & TileMetadata).bitmapBounds,
					parameters: {depthWriteEnabled: false, depthCompare: 'always'},
				}),
			});
		}

		return {
			sources: {}, layers: [],
			mount() {
				const beforeId = map.getLayersOrder()[0];
				overlay = new MapLibreOverlay({
					interleaved: true,
					layers: layers.map(layer => imageLayer(layer, beforeId))
				});
				map.addControl(overlay);
			},
			unmount() {
				if (overlay) {
					map.removeControl(overlay);
				}
				overlay = undefined;
			},
		};
	};
}

export abstract class TileMapProvider<Options> implements MapProvider {
	declare protected readonly settings: Options;

	constructor(settings: Options) {
		this.settings = settings;
	}

	get invertInDarkMode(): boolean {
		return true;
	}

	async prepare(): Promise<BasemapFactory> {
		const {grid, layers} = this.buildSpec(this.settings);
		if (!layers.length) {
			return () => ({sources: {}, layers: []});
		}
		const renderLayers = normalizeLayers(grid, layers);
		if (grid === 'wgs84') {
			return () => rasterBasemap(renderLayers);
		}
		return prepareCorrectedBasemap(grid, renderLayers);
	}

	protected abstract buildSpec(settings: Options): TileMapSpec;
}