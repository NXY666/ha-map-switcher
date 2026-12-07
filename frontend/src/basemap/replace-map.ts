import type {Map as MapLibreMap, StyleSpecification} from 'maplibre-gl';
import {onMap, onStyle} from '../framework/maps.js';
import {interceptFetch} from '../framework/net.js';
import type {Dispose} from '../framework/types.js';
import type {Basemap, BasemapFactory, MapProvider} from '../providers/map-provider.js';

function removeHABasemap(map: MapLibreMap, style: StyleSpecification) {
	const sources = new Set<string>();
	for (const [id, source] of Object.entries(style.sources)) {
		if (source.type === 'vector' && source.url) {
			const url = new URL(source.url, window.location.href);
			if (url.origin === window.location.origin && url.pathname === '/api/map_tiles/tilejson.json') {
				sources.add(id);
			}
		}
	}
	if (!sources.size) {
		return;
	}
	for (const layer of style.layers) {
		if (('source' in layer && sources.has(layer.source)) || (layer.id === 'background' && layer.type === 'background')) {
			map.removeLayer(layer.id);
		}
	}
	for (const id of sources) {
		map.removeSource(id);
	}
}

function mountBasemap(map: MapLibreMap, basemap: Basemap): () => void {
	const before = map.getStyle()!.layers[0]?.id;
	const originalProjection = basemap.projection ? map.getProjection() : undefined;
	if (basemap.projection) {
		map.setProjection(basemap.projection);
	}
	for (const [id, source] of Object.entries(basemap.sources)) {
		map.addSource(id, source);
	}
	for (const layer of basemap.layers) {
		map.addLayer(layer, before);
	}
	basemap.mount?.();
	return () => {
		basemap.unmount?.();
		for (const {id} of basemap.layers) {
			if (map.getLayer(id)) {
				map.removeLayer(id);
			}
		}
		for (const id of Object.keys(basemap.sources)) {
			if (map.getSource(id)) {
				map.removeSource(id);
			}
		}
		if (basemap.projection) {
			map.setProjection(originalProjection!);
		}
	};
}

export function replaceMap(provider: MapProvider): Dispose {
	const emptyStyle = JSON.stringify({version: 8, sources: {}, layers: []});
	const stopFetch = interceptFetch(url => {
		if (url.origin === window.location.origin && /^\/static\/map\/(?:light|dark)\.json$/.test(url.pathname)) {
			return new Response(emptyStyle, {headers: {'Content-Type': 'application/json'}});
		}
	});

	let preparation: Promise<BasemapFactory> | undefined;
	let factory: BasemapFactory | undefined;
	const stopMaps = onMap(map => {
		let darkStyle: HTMLStyleElement | undefined;
		if (provider.invertInDarkMode !== false) {
			darkStyle = document.createElement('style');
			darkStyle.textContent = '#map.dark .maplibregl-canvas{filter:invert(.9) hue-rotate(170deg) brightness(1.5) contrast(1.2) saturate(.3)}';
			map.getContainer().append(darkStyle);
		}
		const ready = preparation ??= provider.prepare().then(prepared => {
			factory = prepared;
			return prepared;
		});

		let stopped = false;
		let hasStyleRound = false;

		function attach(style: StyleSpecification): Dispose {
			hasStyleRound = true;
			let cancelled = false;
			let disposeBasemap: Dispose | undefined;
			removeHABasemap(map, style);
			if (factory) {
				disposeBasemap = mountBasemap(map, factory(map));
			} else {
				void ready.then(prepared => {
					if (cancelled) {
						return;
					}
					const currentStyle = map.getStyle();
					if (!currentStyle) {
						return;
					}
					removeHABasemap(map, currentStyle);
					const dispose = mountBasemap(map, prepared(map));
					if (cancelled) {
						dispose();
					} else {
						disposeBasemap = dispose;
					}
				});
			}
			return () => {
				cancelled = true;
				hasStyleRound = false;
				disposeBasemap?.();
			};
		}

		let stopStyle = onStyle(map, attach);
		if (!factory) {
			void ready.then(() => {
				if (stopped || hasStyleRound || !map.getStyle()) {
					return;
				}
				stopStyle();
				stopStyle = onStyle(map, attach);
			});
		}
		return () => {
			stopped = true;
			darkStyle?.remove();
			stopStyle();
		};
	});

	return () => {
		stopFetch();
		stopMaps();
	};
}