import type {CustomLayerInterface, Map as MapLibreMap} from 'maplibre-gl';
import {withLoadContext} from '../framework/images.js';
import {afterMainClear} from '../framework/render.js';
import type {BasemapFactory, MapProvider} from './map-provider.js';

type BaiduVectorSettings = { api_key: string; map_contents?: ('poi_icons' | 'buildings')[]; style_id?: string };

const WEB_MERCATOR_WORLD_SIZE = 40075016.68557849;
const ID = 'baidu-map';
const GL_STATE_PARAMETERS = ['CURRENT_PROGRAM', 'VERTEX_ARRAY_BINDING', 'ARRAY_BUFFER_BINDING', 'ELEMENT_ARRAY_BUFFER_BINDING', 'FRAMEBUFFER_BINDING', 'RENDERBUFFER_BINDING', 'VIEWPORT', 'DEPTH_WRITEMASK', 'DEPTH_FUNC', 'DEPTH_RANGE', 'DEPTH_CLEAR_VALUE', 'COLOR_WRITEMASK', 'COLOR_CLEAR_VALUE', 'BLEND_SRC_RGB', 'BLEND_DST_RGB', 'BLEND_SRC_ALPHA', 'BLEND_DST_ALPHA', 'BLEND_EQUATION_RGB', 'BLEND_EQUATION_ALPHA', 'FRONT_FACE', 'CULL_FACE_MODE', 'ACTIVE_TEXTURE', 'STENCIL_CLEAR_VALUE'];
const GL_PIXEL_STORE_PARAMETERS = ['UNPACK_ALIGNMENT', 'UNPACK_FLIP_Y_WEBGL', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL'];
const STENCIL_PARAMETER_SUFFIXES = ['FUNC', 'REF', 'VALUE_MASK', 'WRITEMASK', 'FAIL', 'PASS_DEPTH_FAIL', 'PASS_DEPTH_PASS'];
const GL_RESOURCE_TYPES = ['Buffer', 'Texture', 'Program', 'Shader', 'VertexArray', 'Framebuffer', 'Renderbuffer'];
let sdkPromise: Promise<any> | undefined;

export class BaiduMapProvider implements MapProvider {
	declare settings: BaiduVectorSettings;

	constructor(settings: BaiduVectorSettings) {
		this.settings = settings;
	}

	async prepare(): Promise<BasemapFactory> {
		const settings = this.settings;
		const sdk = await loadBaiduSDK(settings.api_key);
		return map => ({
			sources: {},
			layers: [new BaiduLayer(map, sdk, settings)],
			projection: {type: 'mercator'}
		});
	}
}

function getBaiduView(map: MapLibreMap, sdk: any): { zoom: number; center: [number, number] } {
	const center = map.getCenter();
	const webMercatorCenter = sdk.XYZProjection.transformPointArr([center.lng, center.lat], 'WGS84', 'EPSG3857');
	const baiduPoints = [
		webMercatorCenter,
		[webMercatorCenter[0] + 1, webMercatorCenter[1]],
		[webMercatorCenter[0], webMercatorCenter[1] + 1]
	].map((point) => sdk.XYZProjection.transformPointArr(point, 'EPSG3857', 'BD09LL'))
		.map((point) => new sdk.Point(...point));
	const mercatorProjection = sdk.MercatorProjection;
	const baiduCenter = mercatorProjection.convertLL2MC(baiduPoints[0]);
	const latitude = Math.min(85, Math.abs(baiduPoints[0].lat));
	const coefficients = mercatorProjection.LL2MC[mercatorProjection.LLBAND.findIndex((bound: number) => latitude >= bound)];
	const baiduMercatorPoints = baiduPoints.map((point) => mercatorProjection.convertor(point, coefficients));
	const xUnitsPerMeter = Math.hypot(baiduMercatorPoints[1].lng - baiduMercatorPoints[0].lng, baiduMercatorPoints[1].lat - baiduMercatorPoints[0].lat);
	const yUnitsPerMeter = Math.hypot(baiduMercatorPoints[2].lng - baiduMercatorPoints[0].lng, baiduMercatorPoints[2].lat - baiduMercatorPoints[0].lat);
	const baiduUnitsPerMeter = (xUnitsPerMeter + yUnitsPerMeter) / 2;
	const baiduUnitsPerPixel = baiduUnitsPerMeter * WEB_MERCATOR_WORLD_SIZE / (512 * 2 ** map.getZoom());
	const zoom = 18 - Math.log2(baiduUnitsPerPixel);
	return {zoom, center: [baiduCenter.lng, baiduCenter.lat]};
}

function prepareGL(gl: WebGL2RenderingContext) {
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
	gl.enable(gl.DEPTH_TEST);
	gl.depthMask(true);
	gl.depthFunc(gl.LEQUAL);
	gl.depthRange(0, 1);
	gl.clearDepth(1);
	gl.enable(gl.STENCIL_TEST);
	gl.stencilMask(255);
	gl.stencilFunc(gl.ALWAYS, 0, 255);
	gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
	gl.clearStencil(0);
	gl.enable(gl.CULL_FACE);
	gl.frontFace(gl.CCW);
	gl.cullFace(gl.BACK);
	gl.enable(gl.BLEND);
	gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
	gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.colorMask(true, true, true, true);
}

// 保存 GL 状态，执行绘制后恢复被修改的状态。
function withGLState<T>(gl: any, callback: () => T): T {
	const savedParameters = Object.fromEntries(GL_STATE_PARAMETERS.map((name) => [name, gl.getParameter(gl[name])]));
	const capabilities = [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.STENCIL_TEST];
	const enabledCapabilities = capabilities.map((cap) => gl.isEnabled(cap));
	const savedPixelStore = GL_PIXEL_STORE_PARAMETERS.map((name) => gl.getParameter(gl[name]));
	const savedStencil = STENCIL_PARAMETER_SUFFIXES.map((name) => gl.getParameter(gl[`STENCIL_${name}`]));
	const savedTextures = Array.from({length: 8}, (_, index) => {
		gl.activeTexture(gl.TEXTURE0 + index);
		return gl.getParameter(gl.TEXTURE_BINDING_2D);
	});
	gl.activeTexture(gl.TEXTURE0);
	gl.bindVertexArray(null);
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
	const result = callback();
	gl.useProgram(savedParameters.CURRENT_PROGRAM);
	gl.bindVertexArray(savedParameters.VERTEX_ARRAY_BINDING);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, savedParameters.ELEMENT_ARRAY_BUFFER_BINDING);
	gl.bindBuffer(gl.ARRAY_BUFFER, savedParameters.ARRAY_BUFFER_BINDING);
	gl.bindFramebuffer(gl.FRAMEBUFFER, savedParameters.FRAMEBUFFER_BINDING);
	gl.bindRenderbuffer(gl.RENDERBUFFER, savedParameters.RENDERBUFFER_BINDING);
	gl.viewport(...savedParameters.VIEWPORT);
	gl.depthMask(savedParameters.DEPTH_WRITEMASK);
	gl.depthFunc(savedParameters.DEPTH_FUNC);
	gl.depthRange(...savedParameters.DEPTH_RANGE);
	gl.clearDepth(savedParameters.DEPTH_CLEAR_VALUE);
	gl.colorMask(...savedParameters.COLOR_WRITEMASK);
	gl.clearColor(...savedParameters.COLOR_CLEAR_VALUE);
	gl.blendFuncSeparate(savedParameters.BLEND_SRC_RGB, savedParameters.BLEND_DST_RGB, savedParameters.BLEND_SRC_ALPHA, savedParameters.BLEND_DST_ALPHA);
	gl.blendEquationSeparate(savedParameters.BLEND_EQUATION_RGB, savedParameters.BLEND_EQUATION_ALPHA);
	gl.stencilFunc(...savedStencil.slice(0, 3));
	gl.stencilMask(savedStencil[3]);
	gl.stencilOp(...savedStencil.slice(4));
	gl.clearStencil(savedParameters.STENCIL_CLEAR_VALUE);
	gl.frontFace(savedParameters.FRONT_FACE);
	gl.cullFace(savedParameters.CULL_FACE_MODE);
	savedTextures.forEach((texture, index) => {
		gl.activeTexture(gl.TEXTURE0 + index);
		gl.bindTexture(gl.TEXTURE_2D, texture);
	});
	gl.activeTexture(savedParameters.ACTIVE_TEXTURE);
	GL_PIXEL_STORE_PARAMETERS.forEach((name, index) => gl.pixelStorei(gl[name], savedPixelStore[index]));
	capabilities.forEach((cap, index) => enabledCapabilities[index] ? gl.enable(cap) : gl.disable(cap));
	return result;
}

// 加载官方脚本，不绕过 CSP。
function loadScript(url: string) {
	return new Promise<void>((resolve) => {
		const script = document.createElement('script');
		script.referrerPolicy = 'no-referrer';
		script.onload = () => {
			script.remove();
			resolve();
		};
		script.src = url;
		document.head.append(script);
	});
}

async function overrideMapConstructor(sdk: any) {
	function installSlimMap(sdk: any, CoreMethods: any, WorkerManager: any, FeatureManager: any, JobScheduler: any) {
		function SlimMap(this: any, container: HTMLElement, options: any) {
			Object.getPrototypeOf(SlimMap.prototype).constructor.call(this);
			this.container = container;
			this.width = container.clientWidth;
			this.height = container.clientHeight;
			this._initDate = new Date();
			this.zoomLevel = this._heading = this._tilt = 0;
			this._bounds = new sdk.Bounds();
			this._setConfig(options);
			this._renderType = 'webgl';
			this.mapType = 'B_NORMAL_MAP';
			this.areaCustomLoaded = true;
			this.temp = {};
			Object.assign(this, CoreMethods.prototype, {constructor: CoreMethods});
			this._workerMgr = new WorkerManager(this);
			this._featureMgr = new FeatureManager();
			this.jobScheduler = new JobScheduler(this);
			for (const register of sdk._register) {
				register(this);
			}
		}

		SlimMap.prototype = sdk.Map.prototype;
		SlimMap.prototype.checkResize = function (this: any) {
			const size = this.getContainerSize();
			if (this.width === size.width && this.height === size.height) {
				return;
			}
			this.width = size.width;
			this.height = size.height;
			this.fire(new sdk.Event('onsize_changed'));
		};
		SlimMap.prototype._customLabelMgr = {virtualTiles: {}};
		sdk._register = [sdk._register[4], sdk._register[11]];
		sdk.Map = SlimMap;
	}

	function identify(mapText: string, callbackText: string) {
		const identifier = '[$A-Z_a-z][$\\w]*';
		const manager = (property: string) => mapText.match(new RegExp('this\\s*\\.\\s*' + property + '\\s*=\\s*new\\s+(' + identifier + ')\\s*\\('))![1];
		const core = mapText.match(new RegExp('if\\s*\\(\\s*this\\s*\\.\\s*_renderType\\s*===\\s*["\\x27]webgl["\\x27]\\s*\\)[\\s\\S]*?\\.\\s*extend\\s*\\(\\s*this\\s*,\\s*(' + identifier + ')\\s*\\.\\s*prototype\\s*\\)'))![1];
		const overlay = callbackText.match(new RegExp('(?:^|[;{}])\\s*new\\s+(' + identifier + ')\\s*\\(\\s*(' + identifier + ')\\s*\\)\\s*;'))![1];
		return {
			core,
			worker: manager('_workerMgr'),
			feature: manager('_featureMgr'),
			scheduler: manager('jobScheduler'),
			overlay
		};
	}

	const originalModuleLoad = (window as any)._jsload;
	await new Promise<void>(resolve => {
		(window as any)._jsload = function (this: Window, name: string, source: string) {
			if (name === 'mapgl') {
				source += `\n;(function (sdk) {
					const names = (${identify.toString()})(sdk.Map.toString(), sdk._register[sdk._register.length - 1].toString());
					const expressions = [names.core, names.worker, names.feature, names.scheduler];
					eval(names.overlay + '=function(){};(' + ${JSON.stringify(installSlimMap.toString())} + ')(sdk,' + expressions.join(',') + ');');
				})(window.BMapGL);`;
			}
			const result = originalModuleLoad.call(this, name, source);
			if (name === 'mapgl') {
				(window as any)._jsload = originalModuleLoad;
			}
			return result;
		};
		sdk.Map.prototype._setupWebGLMap.call({_asyncRegister: resolve});
	});
}

// 从普通地图实例取得原型，只替换专用容器的绘制与调度入口。
function installRenderBridge(bootstrapMap: any, sdk: any) {
	const painterPrototype = Object.getPrototypeOf(bootstrapMap._webglPainter);
	const scenePrototype = Object.getPrototypeOf(bootstrapMap._webglMapScene);
	const workerManagerPrototype = Object.getPrototypeOf(bootstrapMap._workerMgr);
	const textureAtlasPrototype = Object.getPrototypeOf(bootstrapMap._webglPainter.textureAtlasMarker);
	const originalInitialize = painterPrototype._initialize;
	const originalDraw = painterPrototype.draw;

	Object.assign(painterPrototype, {
		drawOfficial: originalDraw,

		_initCanvas(this: any) {
			const host = this._map.container.__haBaiduHost;
			this._resizeHandler();
			return host.map.getCanvas();
		},

		_getWebGLContext(this: any) { return this._map.container.__haBaiduHost.gl; },

		_resizeHandler(this: any) {
			const size = this._map.getSize();
			this._width = size.width;
			this._height = size.height;
		},

		_updateCanvasSize() {},

		_handleContextStatus() {},

		_initialize(this: any, ...args: any[]) {
			const baiduMap = this._map, host = baiduMap.container.__haBaiduHost;
			originalInitialize.apply(this, args);
			const originalUpdateBackground = this.updateBackground;
			this.updateBackground = (...args: any[]) => host.withBaiduGL(() => originalUpdateBackground.apply(this, args));
			for (const name of ['runJobs', 'runIdleOnlyJobs']) {
				const originalRun = baiduMap.jobScheduler[name];
				baiduMap.jobScheduler[name] = (...args: any[]) => host.withBaiduGL(() => originalRun.apply(baiduMap.jobScheduler, args));
			}
		},

		draw(this: any) {
			this._map.container.__haBaiduHost.requestRepaint();
		}
	});
	Object.assign(scenePrototype, {
		_init(this: any) {
			this._mapStatusIdle = true;
			this._bind();
			this._statusChanged = true;
			this.startRenderThread();
		},

		startRenderThread(this: any) {
			const host = this._map.container.__haBaiduHost;
			if (host.isRemoved || (host.isUpdatingFrame && !this._statusChanged)) {
				return;
			}
			this._mapStatusIdle = false;
			clearTimeout(this.statusIdleTimer);
			this._map.fire(new sdk.Event('onmapstatusbusy_inner'));
			this.statusIdleTimer = setTimeout(() => {
				this._mapStatusIdle = true;
				this._map.fire(new sdk.Event('onmapstatusidle_inner'));
				host.requestRepaint();
			}, 100);
			host.requestRepaint();
		}
	});

	const originalLoadTileData = workerManagerPrototype.loadTileData;
	workerManagerPrototype.loadTileData = function (this: any, ...args: any[]) {
		const host = this.map.container.__haBaiduHost;
		if (host.isRemoved) {
			return;
		}
		for (const worker of this.arrWorker) {
			if (worker.__haBaiduHost) {
				continue;
			}
			const originalPostMessage = worker.postMessage;
			worker.__haBaiduHost = host;
			worker.postMessage = function (this: any, message: any, ...transfer: any[]) {
				if (message.action === 'loadTileData') {
					message.referrer = '';
				}
				return originalPostMessage.call(this, message, ...transfer);
			};
		}
		return originalLoadTileData.apply(this, args);
	};
	for (const name of ['addTexture', 'updateTexture']) {
		const original = textureAtlasPrototype[name];
		textureAtlasPrototype[name] = function (this: any, ...args: any[]) {
			const host = this._gl.__haBaiduHost;
			const result = host.withBaiduGL(() => original.apply(this, args));
			host.needsRepaint = true;
			host.requestRepaint();
			return result;
		};
	}
}

// 加载真实 v4 SDK 及其默认样式，通过普通地图初始化运行时模块。
function loadBaiduSDK(apiKey: string) {
	return sdkPromise ??= (async () => {
		const url = new URL('https://api.map.baidu.com/getscript');
		url.searchParams.set('v', '4.0');
		url.searchParams.set('ak', apiKey);
		const sdk: any = (window as any).BMapGL = {};
		Object.defineProperty(sdk, 'verify', {value() {}});
		await loadScript(url.href);
		await overrideMapConstructor(sdk);
		await Promise.all(sdk.MapConfig.getMapStyleFiles('default').map(loadScript));
		const bootstrapContainer = document.createElement('div');
		bootstrapContainer.style.cssText = 'position:fixed;left:-100000px;top:0;width:256px;height:256px;visibility:hidden;pointer-events:none;';
		document.body.append(bootstrapContainer);
		const bootstrapMap = new sdk.Map(bootstrapContainer, {
			displayOptions: {indoor: false}, webgl2: true
		});
		bootstrapMap.centerAndZoom(new sdk.Point(116.404, 39.915), 12);
		installRenderBridge(bootstrapMap, sdk);
		bootstrapMap.destroy();
		bootstrapContainer.remove();
		return sdk;
	})();
}

class BaiduLayer implements CustomLayerInterface {
	declare id: string;

	declare type: 'custom';

	declare renderingMode: '3d';

	declare map: MapLibreMap;

	declare sdk: any;

	declare settings: BaiduVectorSettings;

	declare glResources: Map<string, Set<unknown>>;

	declare requestRepaint: () => void;

	declare onViewChange: () => void;

	declare viewChanged: boolean;

	declare gl: any;

	declare stopAfterMainClear: () => void;

	declare previousMinZoom: number;

	declare previousFieldOfView: number;

	declare baiduContainer: HTMLDivElement & { __haBaiduHost?: BaiduLayer };

	declare baiduMap: any;

	declare isRemoved: boolean | undefined;

	declare isUpdatingFrame: boolean | undefined;

	declare needsRepaint: boolean | undefined;

	declare isGuardingGL: boolean | undefined;

	// 初始化 MapLibre 百度图层状态。
	constructor(map: MapLibreMap, sdk: any, settings: BaiduVectorSettings) {
		this.id = ID;
		this.type = 'custom';
		this.renderingMode = '3d';
		this.map = map;
		this.sdk = sdk;
		this.settings = settings;
		this.glResources = new Map(GL_RESOURCE_TYPES
			.map((name) => [name, new Set()]));
		this.requestRepaint = () => {
			if (!this.isRemoved && !this.isUpdatingFrame) {
				this.map.triggerRepaint();
			}
		};
		this.onViewChange = () => {
			this.viewChanged = true;
			this.requestRepaint();
		};
	}

	// 创建有实际尺寸的离屏数据容器，绘图仅使用宿主 canvas。
	onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
		this.gl = gl;
		this.previousMinZoom = map.getMinZoom();
		map.setMinZoom(Math.max(2, this.previousMinZoom));
		this.previousFieldOfView = map.getVerticalFieldOfView();
		map.setVerticalFieldOfView(35);
		// 宿主主帧清屏后先绘制底图，业务图层继续使用原绘制顺序。
		const host = this;
		this.stopAfterMainClear = afterMainClear(gl as WebGL2RenderingContext, () => {
			if (!host.isGuardingGL) {
				host.drawBaseMap();
			}
		});
		(gl as any).__haBaiduHost = this;
		(gl as any).extVertexArrayObject = {
			createVertexArrayOES: () => (gl as WebGL2RenderingContext).createVertexArray(),
			bindVertexArrayOES: (vao: WebGLVertexArrayObject | null) => (gl as WebGL2RenderingContext).bindVertexArray(vao),
			deleteVertexArrayOES: (vao: WebGLVertexArrayObject | null) => (gl as WebGL2RenderingContext).deleteVertexArray(vao)
		};
		const baiduContainer: BaiduLayer['baiduContainer'] = this.baiduContainer = document.createElement('div');
		baiduContainer.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;';
		baiduContainer.__haBaiduHost = this;
		this.resizeContainer();
		document.body.append(baiduContainer);
		const {map_contents: contents = ['poi_icons', 'buildings'], style_id: styleId} = this.settings;
		this.withBaiduGL(() => {
			this.baiduMap = new this.sdk.Map(baiduContainer, {
				enableAdaptiveMinZoom: false,
				displayOptions: {
					poiIcon: contents.includes('poi_icons'),
					building: contents.includes('buildings'),
					indoor: false
				},
				restrictCenter: false,
				...(styleId ? {style: {styleId}} : {})
			});
		});
		for (const event of ['iconupdate', 'tilesloaded', 'style_loaded']) {
			this.baiduMap.on(event, this.requestRepaint);
		}
		map.on('move', this.onViewChange);
		map.on('resize', this.onViewChange);
		this.onViewChange();
	}

	render() {}

	// 官方销毁保留其 worker 清理，但不允许丢失宿主上下文。
	onRemove() {
		this.map.off('move', this.onViewChange);
		this.map.off('resize', this.onViewChange);
		const scene = this.baiduMap._webglMapScene;
		clearTimeout(scene.statusIdleTimer);
		const originalGetExtension = this.gl.getExtension;
		this.gl.getExtension = (name: string) => name === 'WEBGL_lose_context' ? null : originalGetExtension.call(this.gl, name);
		this.withBaiduGL(() => this.baiduMap.destroy());
		delete this.gl.getExtension;
		this.isRemoved = true;
		for (const [name, objects] of this.glResources) {
			for (const resource of objects) {
				this.gl['delete' + name](resource);
			}
			objects.clear();
		}
		this.baiduContainer.remove();
		for (const name of ['extVertexArrayObject', '__haBaiduHost']) {
			delete this.gl[name];
		}
		this.stopAfterMainClear();
		this.map.setMinZoom(this.previousMinZoom);
		this.map.setVerticalFieldOfView(this.previousFieldOfView);
	}

	// 同步中心、连续缩放及姿态到官方 Map。
	syncView() {
		const baiduView = getBaiduView(this.map, this.sdk);
		this.resizeContainer();
		const heading = -this.map.getBearing(), tilt = this.map.getPitch();
		const pixelRatio = this.gl.drawingBufferWidth / this.map.getCanvas().clientWidth;
		this.baiduMap.config.ratio = pixelRatio;
		this.baiduMap.checkResize();
		this.baiduMap.centerAndZoomIn(new this.sdk.Point(...baiduView.center), baiduView.zoom, {noAnimation: true});
		this.baiduMap.setHeading(heading, {noAnimation: true});
		this.baiduMap.setTilt(tilt, {noAnimation: true});
	}

	resizeContainer() {
		const canvas = this.map.getCanvas();
		this.baiduContainer.style.width = `${canvas.clientWidth}px`;
		this.baiduContainer.style.height = `${canvas.clientHeight}px`;
	}

	// 仅在 MapLibre 帧内更新官方相机并提交完整室外绘制。
	drawBaseMap() {
		const baiduMap = this.baiduMap, scene = baiduMap._webglMapScene, painter = baiduMap._webglPainter;
		this.needsRepaint = false;
		this.withBaiduGL(() => {
			if (this.viewChanged) {
				this.viewChanged = false;
				this.syncView();
			}
			const started = performance.now();
			if (scene._statusChanged) {
				scene._statusChanged = false;
				const event = new this.sdk.Event('onupdate');
				event.changedStatus = scene._changedStatus;
				scene._changedStatus = {};
				baiduMap._webglMapCamera.update(event);
				baiduMap.fire(event);
			}
			painter._state.invalidate();
			painter.programMgr.currentProgram = null;
			painter.drawOfficial({idle: scene._mapStatusIdle});
			const event = new this.sdk.Event('onupdateframe');
			event.frameTime = performance.now() - started;
			baiduMap.fire(event);
			baiduMap.fire(new this.sdk.Event('onmapglidle'));
			const gl = this.gl;
			gl.depthMask(true);
			gl.stencilMask(255);
			gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
		}, true);
		if (this.needsRepaint || this.viewChanged || scene._statusChanged) {
			this.requestRepaint();
		}
	}

	// 仅记录官方隔离调用创建的对象，不接管宿主帧外的资源。
	withBaiduGL<T>(callback: () => T, isFrame = false): T | undefined {
		if (this.isGuardingGL) {
			return callback();
		}
		if (this.isRemoved) {
			return;
		}
		this.isGuardingGL = true;
		this.isUpdatingFrame = isFrame;
		const gl = this.gl, host = this;
		try {
			return this.runBaiduGL(callback);
		} finally {
			for (const name of host.glResources.keys()) {
				delete gl['create' + name];
				delete gl['delete' + name];
			}
			this.isGuardingGL = false;
			this.isUpdatingFrame = false;
		}
	}

	runBaiduGL<T>(callback: () => T): T {
		const gl = this.gl;
		// 受控绘制创建的图片在加载完成时恢复同一 GL 隔离环境。
		return withLoadContext((invoke) => this.withBaiduGL(invoke), () => {
			for (const [name, objects] of this.glResources) {
				for (const action of ['create', 'delete']) {
					const method = action + name, original = gl[method];
					gl[method] = function (this: WebGL2RenderingContext, ...args: any[]) {
						const result = original.apply(this, args);
						if (action === 'create') {
							objects.add(result);
						} else {
							objects.delete(args[0]);
						}
						return result;
					};
				}
			}
			if (this.isUpdatingFrame) {
				const painter = this.map.painter;
				const context = painter.context;
				context.setCustomLayerDefaults();
				try {
					prepareGL(gl);
					return callback();
				} finally {
					context.setDirty();
					painter.setBaseState();
					context.bindFramebuffer.set(null);
				}
			}
			return withGLState(gl, () => {
				prepareGL(gl);
				return callback();
			});
		});
	}
}
