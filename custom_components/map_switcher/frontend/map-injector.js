function removeHABasemap(map, style) {
	const sources = new Set();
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
		if (sources.has(layer.source) || (layer.id === 'background' && layer.type === 'background')) {
			map.removeLayer(layer.id);
		}
	}
	for (const id of sources) {
		map.removeSource(id);
	}
}

export function injectMaps(provider) {
	const originalFetch = window.fetch;
	const emptyStyle = JSON.stringify({version: 8, sources: {}, layers: []});
	window.fetch = function (...args) {
		const [input] = args;
		const url = new URL(input instanceof Request ? input.url : input, window.location.href);
		if (url.origin === window.location.origin && /^\/static\/map\/(?:light|dark)\.json$/.test(url.pathname)) {
			return Promise.resolve(new Response(emptyStyle, {headers: {'Content-Type': 'application/json'}}));
		}
		return originalFetch.apply(this, args);
	};

	const connected = new WeakSet();
	let preparation;
	let prepared = false;

	function connect(engine) {
		const map = engine?._map;
		if (typeof map?.getStyle !== 'function' || connected.has(map)) {
			return;
		}
		connected.add(map);
		const darkStyle = document.createElement('style');
		darkStyle.textContent = '#map.dark .maplibregl-canvas{filter:invert(.9) hue-rotate(170deg) brightness(1.5) contrast(1.2) saturate(.3)}';
		map.getContainer().append(darkStyle);
		preparation ??= provider.prepare().then(() => {
			prepared = true;
		});
		const originalSetStyle = map.setStyle;
		const originalDestroy = engine.destroy;
		let basemap, originalProjection;
		let mounting = false;
		let destroyed = false;

		function mount() {
			if (destroyed || engine._map !== map || mounting || basemap) {
				return;
			}
			const style = map.getStyle();
			if (!style) {
				return;
			}
			mounting = true;
			removeHABasemap(map, style);
			if (prepared) {
				basemap = provider.createBasemap(map);
				const before = map.getStyle().layers[0]?.id;
				if (basemap.projection) {
					originalProjection = map.getProjection();
					map.setProjection(basemap.projection);
				}
				for (const [id, source] of Object.entries(basemap.sources)) {
					map.addSource(id, source);
				}
				for (const layer of basemap.layers) {
					map.addLayer(layer, before);
				}
				basemap.mount?.();
			}
			mounting = false;
		}
		function unmount() {
			if (!basemap) {
				return;
			}
			basemap.unmount?.();
			for (const {id} of basemap.layers) {
				if (map.getLayer(id)) map.removeLayer(id);
			}
			for (const id of Object.keys(basemap.sources)) {
				if (map.getSource(id)) map.removeSource(id);
			}
			if (basemap.projection) map.setProjection(originalProjection);
			basemap = originalProjection = undefined;
		}

		map.setStyle = function (...args) {
			map.off('styledata', mount);
			unmount();
			map.once('styledata', mount);
			return originalSetStyle.apply(this, args);
		};
		engine.destroy = function (...args) {
			destroyed = true;
			darkStyle.remove();
			map.off('style.load', mount);
			map.off('styledata', mount);
			unmount();
			map.setStyle = originalSetStyle;
			engine.destroy = originalDestroy;
			connected.delete(map);
			return originalDestroy.apply(this, args);
		};
		map.on('style.load', mount);
		mount();
		if (!prepared) void preparation.then(mount);
	}

	function scan(root) {
		for (const element of root.querySelectorAll('*')) {
			if (element.localName === 'ha-map') connect(element._engine);
			if (element.shadowRoot) scan(element.shadowRoot);
		}
	}
	document.addEventListener('editing-available-changed', event => {
		connect(event.composedPath().find(node => node.localName === 'ha-map')?._engine);
	}, true);
	scan(document);
}