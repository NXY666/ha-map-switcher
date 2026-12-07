import {replaceValue} from './internal/restore.js';
import type {Dispose} from './types.js';

type FetchRule = (url: URL) => Response | undefined;

const subscriptions = new Set<{ rule: FetchRule }>();
let restoreFetch: Dispose | undefined;

function parseUrl(input: RequestInfo | URL): URL | undefined {
	try {
		return new URL(input instanceof Request ? input.url : input, window.location.href);
	} catch {
		return;
	}
}

export function interceptFetch(rule: FetchRule): Dispose {
	if (!subscriptions.size) {
		const originalFetch = window.fetch;
		restoreFetch = replaceValue(window, 'fetch', function (this: Window, ...args: Parameters<typeof originalFetch>) {
			const url = parseUrl(args[0]);
			if (url) {
				try {
					for (const subscription of subscriptions) {
						const response = subscription.rule(url);
						if (response !== undefined) {
							return Promise.resolve(response);
						}
					}
				} catch (error) {
					return Promise.reject(error);
				}
			}
			return originalFetch.apply(this, args);
		});
	}

	const subscription = {rule};
	subscriptions.add(subscription);
	return () => {
		if (subscriptions.delete(subscription) && !subscriptions.size) {
			restoreFetch?.();
			restoreFetch = undefined;
		}
	};
}