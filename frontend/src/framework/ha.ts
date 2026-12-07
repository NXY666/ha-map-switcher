import {replaceValue} from './internal/restore.js';

export interface HassConnection {
	conn: { sendMessagePromise<Result>(message: { type: string }): Promise<Result> };
}

interface HassWindow {
	hassConnection?: HassConnection | Promise<HassConnection>;
	hassConnectionReady?: (this: unknown, connection: HassConnection) => void;
}

let pendingConnection: Promise<HassConnection> | undefined;

export function whenConnected(): Promise<HassConnection> {
	if (pendingConnection) {
		return pendingConnection;
	}
	const page = window as unknown as HassWindow;
	const connection = page.hassConnection;
	if (connection) {
		return Promise.resolve(connection);
	}

	const previousReady = page.hassConnectionReady;
	pendingConnection = new Promise<HassConnection>(resolve => {
		const restoreReady = replaceValue(page, 'hassConnectionReady', function (this: unknown, readyConnection: HassConnection) {
			restoreReady();
			resolve(readyConnection);
			previousReady?.call(this, readyConnection);
		});
	}).finally(() => {
		pendingConnection = undefined;
	});
	return pendingConnection;
}