import {watch} from 'node:fs';
import {build} from 'vite';
import {backendDir, copyBackend, viteConfig} from './build.js';

copyBackend();
await build({configFile: viteConfig, build: {emptyOutDir: false, watch: {}}});

let copyTimer;
watch(backendDir, {recursive: true}, (_event, filename) => {
	if (filename?.split(/[\\/]/).includes('__pycache__')) {
		return;
	}
	clearTimeout(copyTimer);
	copyTimer = setTimeout(copyBackend, 75);
});