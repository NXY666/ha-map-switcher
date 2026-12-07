import type {MapProvider} from '../providers/map-provider.js';
import {AmapTileMapProvider} from '../providers/amap-tile-map-provider.js';
import {ArcgisTileMapProvider} from '../providers/arcgis-tile-map-provider.js';
import {BaiduMapProvider} from '../providers/baidu-map-provider.js';
import {BaiduTileMapProvider} from '../providers/baidu-tile-map-provider.js';
import {CustomTileMapProvider} from '../providers/custom-tile-map-provider.js';
import {TiandituTileMapProvider} from '../providers/tianditu-tile-map-provider.js';

const constructors = {
	baidu_vector_map: BaiduMapProvider,
	baidu_tile_map: BaiduTileMapProvider,
	amap_tile_map: AmapTileMapProvider,
	tianditu_tile_map: TiandituTileMapProvider,
	arcgis_imagery_tile_map: ArcgisTileMapProvider,
	custom_tile_map: CustomTileMapProvider,
};

type Constructors = typeof constructors;
type ProviderId = keyof Constructors;
type OptionsById = { [Id in ProviderId]: ConstructorParameters<Constructors[Id]>[0] };

export type EnabledConfig<Id extends ProviderId = ProviderId> = {
	[Key in Id]: { enabled: true; provider: Key; provider_config: OptionsById[Key] }
}[Id];

export type Config = { enabled: false } | EnabledConfig;

const providers: { [Id in ProviderId]: new (settings: OptionsById[Id]) => MapProvider } = constructors;

export function createProvider<Id extends ProviderId>({
	provider,
	provider_config: settings
}: EnabledConfig<Id>): MapProvider {
	if (!Object.prototype.hasOwnProperty.call(providers, provider)) {
		throw new Error(`Unknown map provider: ${provider}`);
	}
	return new providers[provider](settings);
}