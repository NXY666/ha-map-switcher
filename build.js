import {cpSync, readdirSync, rmSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const componentsDir = fileURLToPath(new URL('./custom_components/', import.meta.url));
const integrationDir = join(componentsDir, 'map_switcher');
export const backendDir = fileURLToPath(new URL('./backend/', import.meta.url));
export const viteConfig = fileURLToPath(new URL('./frontend/vite.config.mjs', import.meta.url));

function cleanDirectory(directory, keep) {
	for (const name of readdirSync(directory)) {
		if (name !== keep) {
			rmSync(join(directory, name), {recursive: true, force: true});
		}
	}
}

export function cleanInstall() {
	if (!statSync(join(integrationDir, 'manifest.json')).isFile()) {
		throw new Error('Expected a manifest.json file in the integration directory.');
	}
	cleanDirectory(componentsDir, 'map_switcher');
	cleanDirectory(integrationDir, 'manifest.json');
}

export function copyBackend() {
	cpSync(backendDir, integrationDir, {
		recursive: true,
		filter: path => basename(path) !== '__pycache__',
	});
}

if (import.meta.main) {
	cleanInstall();
	copyBackend();
	const {build} = await import('vite');
	await build({configFile: viteConfig});
}