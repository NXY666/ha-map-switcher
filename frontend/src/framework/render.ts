import {replaceValue} from './internal/restore.js';
import type {Dispose} from './types.js';

type ClearHook = {
	subscriptions: Set<{ notify: () => void }>;
	restore: Dispose;
};

const hooks = new WeakMap<WebGL2RenderingContext, ClearHook>();
const notifying = new WeakSet<WebGL2RenderingContext>();

export function afterMainClear(gl: WebGL2RenderingContext, notify: () => void): Dispose {
	let hook = hooks.get(gl);
	if (!hook) {
		const subscriptions = new Set<{ notify: () => void }>();
		const originalClear = gl.clear;
		const restore = replaceValue(gl, 'clear', function (this: WebGL2RenderingContext, mask: number) {
			const result = originalClear.call(this, mask);
			if (this !== gl || !subscriptions.size || notifying.has(gl) || !(mask & gl.COLOR_BUFFER_BIT)
				|| !(mask & gl.DEPTH_BUFFER_BIT) || gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== null) {
				return result;
			}

			notifying.add(gl);
			try {
				for (const subscription of [...subscriptions]) {
					if (subscriptions.has(subscription)) {
						subscription.notify();
					}
				}
			} finally {
				notifying.delete(gl);
			}
			return result;
		});
		hook = {subscriptions, restore};
		hooks.set(gl, hook);
	}

	const {subscriptions, restore} = hook;
	const subscription = {notify};
	subscriptions.add(subscription);
	return () => {
		if (subscriptions.delete(subscription) && !subscriptions.size) {
			hooks.delete(gl);
			restore();
		}
	};
}