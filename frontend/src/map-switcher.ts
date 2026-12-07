import {replaceMap} from './basemap/replace-map.js';
import type {Config} from './basemap/registry.js';
import {createProvider} from './basemap/registry.js';
import {whenConnected} from './framework/ha.js';

(async () => {
	const {conn} = await whenConnected();
	const config = await conn.sendMessagePromise<Config>({type: 'map_switcher/config'});
	if (!config.enabled) {
		return;
	}
	replaceMap(createProvider(config));
})();
