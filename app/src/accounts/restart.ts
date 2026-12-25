import { reloadAppAsync } from 'expo';

/** Starts the app's JavaScript again (the account was changed). */
export const restart = () => reloadAppAsync('account changed');
