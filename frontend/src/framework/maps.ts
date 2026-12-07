import type {Map as MapLibreMap, StyleSpecification} from 'maplibre-gl';
import {replaceValue} from './internal/restore.js';
import type {Dispose} from './types.js';

type StyleRound = { mounting: boolean };
type StyleSubscription = {
	attach: (style: StyleSpecification) => void | Dispose;
	round?: StyleRound;
	dispose?: void | Dispose;
};

const styleObservers = new WeakMap<MapLibreMap, ReturnType<typeof observeStyle>>();

function observeStyle(map: MapLibreMap) {
	const subscriptions = new Set<StyleSubscription>();
	const originalSetStyle = map.setStyle;
	let round: StyleRound | undefined = {mounting: false};

	function mountSubscription(subscription: StyleSubscription, current: StyleRound, style: StyleSpecification) {
		if (round !== current || !subscriptions.has(subscription) || subscription.round === current) {
			return;
		}
		subscription.round = current;
		const dispose = subscription.attach(style);
		if (round === current && subscriptions.has(subscription)) {
			subscription.dispose = dispose;
		} else {
			dispose?.();
		}
	}

	function mount() {
		const current = round;
		if (!current || current.mounting) {
			return;
		}
		const style = map.getStyle();
		if (!style) {
			return;
		}
		current.mounting = true;
		for (const subscription of [...subscriptions]) {
			mountSubscription(subscription, current, style);
		}
		current.mounting = false;
	}

	function unmountSubscription(subscription: StyleSubscription) {
		const {dispose} = subscription;
		subscription.dispose = undefined;
		dispose?.();
	}

	const restore = replaceValue(map, 'setStyle', function (this: MapLibreMap, ...args: Parameters<MapLibreMap['setStyle']>) {
		map.off('styledata', mount);
		round = undefined;
		for (const subscription of [...subscriptions]) {
			unmountSubscription(subscription);
		}
		if (subscriptions.size) {
			round = {mounting: false};
			map.once('styledata', mount);
		}
		return originalSetStyle.apply(this, args);
	});

	function stop() {
		styleObservers.delete(map);
		map.off('style.load', mount);
		map.off('styledata', mount);
		map.off('remove', stop);
		restore();
		round = undefined;
		const remaining = [...subscriptions];
		subscriptions.clear();
		for (const subscription of remaining) {
			unmountSubscription(subscription);
		}
	}

	map.on('style.load', mount);
	map.on('remove', stop);

	return {
		subscribe(attach: StyleSubscription['attach']): Dispose {
			const subscription: StyleSubscription = {attach};
			subscriptions.add(subscription);
			const current = round;
			if (current) {
				const style = map.getStyle();
				if (style) {
					mountSubscription(subscription, current, style);
				}
			}
			return () => {
				if (!subscriptions.delete(subscription)) {
					return;
				}
				if (!subscriptions.size) {
					stop();
				}
				unmountSubscription(subscription);
			};
		},
		stop,
	};
}

export function onStyle(map: MapLibreMap, attach: (style: StyleSpecification) => void | Dispose): Dispose {
	let observer = styleObservers.get(map);
	if (!observer) {
		observer = observeStyle(map);
		styleObservers.set(map, observer);
	}
	return observer.subscribe(attach);
}

type HAMapEngine = { _map?: MapLibreMap; destroy: (...args: unknown[]) => unknown };
type HAMapElement = Element & { _engine?: HAMapEngine };
type MapSubscription = { attach: (map: MapLibreMap) => void | Dispose };
type ObservedMap = { attachments: Map<MapSubscription, void | Dispose>; restore: Dispose };

const mapSubscriptions = new Set<MapSubscription>();
const observedMaps = new Map<MapLibreMap, ObservedMap>();
const destroyedMaps = new WeakSet<MapLibreMap>();

function attachMap(map: MapLibreMap, observed: ObservedMap, subscription: MapSubscription) {
	const {attachments} = observed;
	if (observedMaps.get(map) !== observed || !mapSubscriptions.has(subscription) || attachments.has(subscription)) {
		return;
	}
	attachments.set(subscription, undefined);
	const dispose = subscription.attach(map);
	if (attachments.has(subscription)) {
		attachments.set(subscription, dispose);
	} else {
		dispose?.();
	}
}

function connect(engine: HAMapEngine | undefined) {
	const map = engine?._map;
	if (!engine || typeof map?.getStyle !== 'function' || !mapSubscriptions.size || destroyedMaps.has(map)) {
		return;
	}
	let observed = observedMaps.get(map);
	if (!observed) {
		const attachments = new Map<MapSubscription, void | Dispose>();
		const originalDestroy = engine.destroy;
		const restore = replaceValue(engine, 'destroy', function (this: HAMapEngine, ...args: unknown[]) {
			destroyedMaps.add(map);
			observedMaps.delete(map);
			const remaining = [...attachments.values()];
			attachments.clear();
			for (const dispose of remaining) {
				dispose?.();
			}
			styleObservers.get(map)?.stop();
			restore();
			return originalDestroy.apply(this, args);
		});
		observed = {attachments, restore};
		observedMaps.set(map, observed);
	}
	for (const subscription of [...mapSubscriptions]) {
		attachMap(map, observed, subscription);
	}
}

function scan(root: Document | ShadowRoot) {
	for (const element of root.querySelectorAll('*')) {
		if (element.localName === 'ha-map') {
			connect((element as HAMapElement)._engine);
		}
		if (element.shadowRoot) {
			scan(element.shadowRoot);
		}
	}
}

function handleEditingAvailable(event: Event) {
	const element = event.composedPath().find(node => (node as Element).localName === 'ha-map') as HAMapElement | undefined;
	connect(element?._engine);
}

export function onMap(attach: (map: MapLibreMap) => void | Dispose): Dispose {
	const subscription: MapSubscription = {attach};
	mapSubscriptions.add(subscription);
	if (mapSubscriptions.size === 1) {
		document.addEventListener('editing-available-changed', handleEditingAvailable, true);
	}
	for (const [map, observed] of [...observedMaps]) {
		attachMap(map, observed, subscription);
	}
	scan(document);
	return () => {
		if (!mapSubscriptions.delete(subscription)) {
			return;
		}
		const disposers: (void | Dispose)[] = [];
		for (const {attachments} of observedMaps.values()) {
			disposers.push(attachments.get(subscription));
			attachments.delete(subscription);
		}
		if (!mapSubscriptions.size) {
			document.removeEventListener('editing-available-changed', handleEditingAvailable, true);
			for (const {restore} of observedMaps.values()) {
				restore();
			}
			observedMaps.clear();
		}
		for (const dispose of disposers) {
			dispose?.();
		}
	};
}