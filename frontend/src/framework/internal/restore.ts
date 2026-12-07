import type {Dispose} from '../types.js';

export function replaceValue<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): Dispose {
	const original = Object.getOwnPropertyDescriptor(target, key);
	const replacement = {
		value,
		configurable: original?.configurable ?? true,
		enumerable: original?.enumerable ?? true,
		writable: original?.writable ?? true,
	};
	Object.defineProperty(target, key, replacement);

	let disposed = false;
	return () => {
		if (disposed) {
			return;
		}
		disposed = true;
		const current = Object.getOwnPropertyDescriptor(target, key);
		if (!current || !Object.hasOwn(current, 'value') || !Object.is(current.value, value)
			|| current.configurable !== replacement.configurable || current.enumerable !== replacement.enumerable
			|| current.writable !== replacement.writable) {
			return;
		}
		if (original) {
			Object.defineProperty(target, key, original);
		} else {
			Reflect.deleteProperty(target, key);
		}
	};
}