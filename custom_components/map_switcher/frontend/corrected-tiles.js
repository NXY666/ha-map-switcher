import gcoord from './vendor/gcoord-1.0.7/gcoord.js';

const DEG = Math.PI / 180;
const BAIDU_ZOOM_OFFSET = 18 - Math.log2(40075016.6856 / 512);

function gridPoint(lng, lat, zoom, baidu) {
	if (baidu) {
		const span = 256 * 2 ** (18 - zoom);
		const mc = gcoord.transform([lng, lat], gcoord.WGS84, gcoord.BD09MC);
		return [mc[0] / span, mc[1] / span];
	}
	const [lon, latitude] = gcoord.transform([lng, lat], gcoord.WGS84, gcoord.GCJ02);
	return [(lon + 180) / 360 * 2 ** zoom, (1 - Math.asinh(Math.tan(latitude * DEG)) / Math.PI) / 2 * 2 ** zoom];
}

function tileCorner(column, row, zoom, baidu) {
	let gcj;
	if (baidu) {
		const span = 256 * 2 ** (18 - zoom);
		gcj = gcoord.transform([column * span, row * span], gcoord.BD09MC, gcoord.GCJ02);
	} else {
		gcj = [column / 2 ** zoom * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * row / 2 ** zoom))) / DEG];
	}
	let point = gcj;
	for (let step = 0; step < 4; step++) {
		const forward = gcoord.transform(point, gcoord.WGS84, gcoord.GCJ02);
		const dx = gcj[0] - forward[0], dy = gcj[1] - forward[1];
		if (Math.max(Math.abs(dx), Math.abs(dy)) < 1e-8) break;
		point = [point[0] + dx, point[1] + dy];
	}
	return point;
}

function ranges(bounds, zoom, baidu) {
	const limit = baidu ? 74 : 85.05112878;
	const south = Math.max(-limit, bounds.getSouth()), north = Math.min(limit, bounds.getNorth());
	if (north < south) return [];
	const west = bounds.getWest(), east = bounds.getEast() + (bounds.getEast() < west ? 360 : 0);
	const start = ((west + 180) % 360 + 360) % 360 - 180;
	const end = start + east - west;
	const intervals = east - west >= 360 ? [[-180, 180]] : end > 180 ? [[start, 180], [-180, end - 360]] : [[start, end]];
	return intervals.map(([left, right]) => {
		const corners = [[left, south], [right, south], [right, north], [left, north]].map(([lng, lat]) => gridPoint(lng, lat, zoom, baidu));
		const columns = corners.map(point => point[0]), rows = corners.map(point => point[1]);
		let xmin = Math.floor(Math.min(...columns)) - 1, xmax = Math.floor(Math.max(...columns)) + 1;
		let ymin = Math.floor(Math.min(...rows)) - 1, ymax = Math.floor(Math.max(...rows)) + 1;
		if (!baidu) {
			xmin = Math.max(0, xmin); xmax = Math.min(2 ** zoom - 1, xmax);
			ymin = Math.max(0, ymin); ymax = Math.min(2 ** zoom - 1, ymax);
		} else {
			const span = 256 * 2 ** (18 - zoom);
			const lastColumn = Math.floor(20037726.37 / span), lastRow = Math.floor(12474104.17 / span);
			xmin = Math.max(-lastColumn - 1, xmin); xmax = Math.min(lastColumn, xmax);
			ymin = Math.max(-lastRow - 1, ymin); ymax = Math.min(lastRow, ymax);
		}
		return {xmin, xmax, ymin, ymax};
	});
}

function visibleTiles(map, maxZoom, baidu) {
	const bounds = map.getBounds();
	let zoom = Math.min(maxZoom, Math.max(baidu ? 3 : 0, Math.round(map.getZoom() + (baidu ? BAIDU_ZOOM_OFFSET : 1))));
	let boxes = ranges(bounds, zoom, baidu);
	while (zoom > (baidu ? 3 : 0) && boxes.reduce((sum, box) => sum + (box.xmax - box.xmin + 1) * (box.ymax - box.ymin + 1), 0) > 160) {
		boxes = ranges(bounds, --zoom, baidu);
	}
	const tiles = new Map();
	for (const {xmin, xmax, ymin, ymax} of boxes) {
		for (let column = xmin; column <= xmax; column++) {
			for (let row = ymin; row <= ymax; row++) {
				const id = `map-switcher-${zoom}-${column}-${row}`;
				tiles.set(id, {zoom, column, row});
			}
		}
	}
	return tiles;
}

function tileCoordinates({zoom, column, row}, baidu) {
	const top = baidu ? row + 1 : row, bottom = baidu ? row : row + 1;
	return [[column, top], [column + 1, top], [column + 1, bottom], [column, bottom]].map(([col, line]) => tileCorner(col, line, zoom, baidu));
}

function imageSource(template, {zoom, column, row}, coordinates) {
	return {
		type: 'image',
		url: template.replaceAll('{z}', zoom).replaceAll('{x}', column).replaceAll('{y}', row),
		coordinates,
	};
}

export function correctedBasemap(map, template, maxZoom, baidu, labelTemplate) {
	const active = new Map();
	const pending = new Set();
	let displayedZoom;
	let frame;

	function settleImage(event) {
		if (event.sourceDataType !== 'content' && event.type !== 'error') return;
		if (pending.delete(event.target.id)) schedule();
	}
	function add(id, source, before, staged) {
		map.addSource(id, source);
		if (staged) {
			pending.add(id);
			const image = map.getSource(id);
			image.on('data', settleImage);
			image.on('error', settleImage);
		}
		map.addLayer({
			id, type: 'raster', source: id,
			layout: {visibility: staged ? 'none' : 'visible'},
			paint: {'raster-fade-duration': 0},
		}, before);
	}
	function removeImage(id) {
		pending.delete(id);
		const image = map.getSource(id);
		image.off('data', settleImage);
		image.off('error', settleImage);
		map.removeLayer(id);
		map.removeSource(id);
	}
	function remove(id) {
		if (labelTemplate) removeImage(`${id}-labels`);
		removeImage(id);
		active.delete(id);
	}
	function update() {
		frame = undefined;
		const tiles = visibleTiles(map, maxZoom, baidu);
		const targetZoom = tiles.values().next().value?.zoom;
		const staged = displayedZoom !== undefined && targetZoom !== undefined && displayedZoom !== targetZoom;
		for (const [id, zoom] of active) {
			if (!tiles.has(id) && !(staged && zoom === displayedZoom)) remove(id);
		}
		const before = map.getStyle().layers[0]?.id;
		for (const [id, tile] of tiles) {
			if (active.has(id)) continue;
			const coordinates = tileCoordinates(tile, baidu);
			add(id, imageSource(template, tile, coordinates), before, staged);
			if (labelTemplate) add(`${id}-labels`, imageSource(labelTemplate, tile, coordinates), before, staged);
			active.set(id, tile.zoom);
		}
		if (staged) {
			if (pending.size) return;
			for (const id of tiles.keys()) {
				map.setLayoutProperty(id, 'visibility', 'visible');
				if (labelTemplate) map.setLayoutProperty(`${id}-labels`, 'visibility', 'visible');
			}
			for (const [id, zoom] of active) {
				if (zoom === displayedZoom) remove(id);
			}
		}
		displayedZoom = targetZoom;
	}
	function schedule() {
		frame ??= requestAnimationFrame(update);
	}
	return {
		sources: {}, layers: [],
		mount() {
			update();
			map.on('move', schedule);
			map.on('resize', schedule);
		},
		unmount() {
			map.off('move', schedule);
			map.off('resize', schedule);
			cancelAnimationFrame(frame);
			frame = undefined;
			for (const id of active.keys()) remove(id);
			displayedZoom = undefined;
		},
	};
}