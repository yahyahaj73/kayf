import { cloudApi } from '@/api/endpoints';
import type { KV } from '../kv';

/** «الردود السريعة»: on the account, with a copy here for when there is no internet. */
export class QuickReplies {
  list: string[] = [];

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    this.list = (await this.kv.get<string[]>('quick')) ?? [];
  }

  async refresh() {
    try {
      await this.keep((await cloudApi.quickReplies()).replies);
    } catch {
      /* offline */
    }
  }

  async save(replies: string[]) {
    await this.keep((await cloudApi.saveQuickReplies(replies)).replies);
  }

  private async keep(list: string[]) {
    this.list = list;
    await this.kv.set('quick', list);
    this.changed();
  }
}
