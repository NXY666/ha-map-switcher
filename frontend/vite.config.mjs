import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

export default defineConfig({
	root: fileURLToPath(new URL('.', import.meta.url)),
	publicDir: false,
	resolve: {conditions: ['visgl:webgl-only', 'module', 'browser', 'production']},
	define: {'process.env.NODE_ENV': JSON.stringify('production')},
	build: {
		target: 'es2022',
		outDir: '../custom_components/map_switcher/frontend',
		emptyOutDir: true,
		license: {fileName: 'THIRD-PARTY-LICENSES.md'},
		lib: {entry: 'src/map-switcher.ts', formats: ['es'], fileName: () => 'map-switcher.js'},
		rolldownOptions: {output: {minify: true}},
	},
});