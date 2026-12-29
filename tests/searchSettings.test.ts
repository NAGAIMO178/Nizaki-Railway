// Google 検索に出すための設定: Search Console の確認タグ、説明文、サイトマップ(public/sitemap.xml)。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const BASE = 'https://nagaimo178.github.io/Nizaki-Railway/';
const PAGES = fs.readdirSync(path.join(root, 'public', 'official')).filter((f) => f.endsWith('.html'));
const descriptionsOf = (html: string) => [...html.matchAll(/<meta name="description" content="([^"]*)"/g)].map((m) => m[1]);

const ctx: Record<string, unknown> = { window: {} };
vm.createContext(ctx);
vm.runInContext(read('public', 'official', 'site.js'), ctx);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const site = (ctx.window as any).NizakiSite;

describe('検索に出すための設定', () => {
  it('アプリのトップに、Search Console の確認タグがある', () => {
    expect(read('index.html')).toContain('<meta name="google-site-verification" content="iyJNHHbO0UDat8TufWRsfMoDED7_xwhgCspfB_gespI" />');
  });

  it('アプリと公式サイトの全ページに、説明文が1つずつある(同じ文は使わない)', () => {
    const all = [read('index.html'), ...PAGES.map((p) => read('public', 'official', p))].map(descriptionsOf);
    for (const d of all) {
      expect(d).toHaveLength(1);
      expect(d[0]).toContain('架空の鉄道会社');
    }
    expect(new Set(all.map((d) => d[0])).size).toBe(all.length);
  });

  it('サイトマップは、いまのページ・列車・駅と、そろっている(駅や列車を増やしたら、public/sitemap.xml にも足す)', () => {
    const locs = [...read('public', 'sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    const masters = { ...JSON.parse(read('public', 'data', 'dia-2', 'master.json')), ...JSON.parse(read('public', 'data', 'dia-2', 'master-tk.json')) };
    const stations = new Set<string>(site.LINES.flatMap((l: { code: string }) => masters[l.code].stations.map((s: [string, number]) => s[0])));
    const expected = [
      BASE,
      `${BASE}official/`,
      ...PAGES.filter((p) => !['index.html', 'station.html', 'train.html'].includes(p)).map((p) => `${BASE}official/${p}`),
      ...Object.keys(site.TRAINS).map((k) => `${BASE}official/train.html?t=${k}`),
      ...[...stations].map((n) => `${BASE}official/station.html?name=${encodeURIComponent(n)}`),
    ];
    expect([...locs].sort()).toEqual(expected.sort());
  });
});
