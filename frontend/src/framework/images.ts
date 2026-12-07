import {replaceValue} from './internal/restore.js';

type RunLoad = (invoke: () => void) => void;
type LoadListener = HTMLImageElement['onload'];

let context: { runLoad: RunLoad | undefined } | undefined;

function wrapLoad(image: HTMLImageElement, runLoad: RunLoad) {
	const {get, set, enumerable} = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onload')!;
	let listener: LoadListener = null;
	let wrapped: LoadListener = null;
	Object.defineProperty(image, 'onload', {
		configurable: true,
		enumerable,
		get(this: HTMLImageElement) {
			const current = get!.call(this);
			return current === wrapped ? listener : current;
		},
		set(this: HTMLImageElement, next: LoadListener) {
			if (typeof next !== 'function') {
				set!.call(this, next);
				listener = wrapped = null;
				return;
			}
			const handler = function (this: GlobalEventHandlers, event: Event) {
				runLoad(() => next.call(this, event));
			};
			set!.call(this, handler);
			listener = next;
			wrapped = handler;
		},
	});
}

export function withLoadContext<Result>(runLoad: RunLoad, work: () => Result): Result {
	const scope = context ?? {runLoad: undefined};
	const previous = scope.runLoad;
	const restore = context ? undefined : replaceValue(window, 'Image', new Proxy(window.Image, {
		construct(target, args, newTarget) {
			const image: HTMLImageElement = Reflect.construct(target, args, newTarget);
			if (scope.runLoad) {
				wrapLoad(image, scope.runLoad);
			}
			return image;
		},
	}));
	context = scope;
	scope.runLoad = runLoad;
	try {
		return work();
	} finally {
		scope.runLoad = previous;
		if (restore) {
			context = undefined;
			restore();
		}
	}
}