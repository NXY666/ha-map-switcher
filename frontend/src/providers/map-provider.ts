import type {Map} from 'maplibre-gl';

export interface Basemap {
	sources: Record<string, Parameters<Map['addSource']>[1]>;
	layers: Parameters<Map['addLayer']>[0][];
	projection?: Parameters<Map['setProjection']>[0];

	mount?(): void;

	unmount?(): void;
}

export type BasemapFactory = (map: Map) => Basemap;

export interface MapProvider {
	readonly invertInDarkMode?: boolean;

	prepare(): Promise<BasemapFactory>;
}