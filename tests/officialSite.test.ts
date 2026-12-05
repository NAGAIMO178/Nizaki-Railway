// 公式サイト(public/official/): 見た目の決まり(影・角丸・浮いたカード・固定メニューなし)、断りは1回、運行情報の読み方、ダイヤのデータの読み方。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const json = (f: string) => JSON.parse(read('public', 'data', 'dia-2', f));
const PAGES = ['index.html', 'lines.html', 'trains.html', 'company.html'];
const css = read('public', 'official', 'site.css');
const js = read('public', 'official', 'site.js');

// ブラウザの代わり(document が無いので、読み込んでも、画面は始まらない)
const ctx: Record<string, unknown> = { window: {} };
vm.createContext(ctx);
vm.runInContext(js, ctx);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const site = (ctx.window as any).NizakiSite;

const masters = { ...json('master.json'), ...json('master-tk.json') };
const trains = Object.fromEntries(Object.keys(masters).map((c) => [c, json(`${c}_trains.json`)]));
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

describe('地面にくっついた見た目', () => {
  it('影・角丸・ぼかし・グラデーション・固定して付いてくるメニューが無い', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/box-shadow|text-shadow|drop-shadow|backdrop-filter|gradient/);
    expect(rules).not.toMatch(/position:\s*(fixed|sticky)/);
    expect([...rules.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim())).toEqual(['0']);
    for (const p of PAGES) expect(read('public', 'official', p), p).not.toMatch(/style="[^"]*(shadow|radius)/);
  });
});

describe('ページ', () => {
  it('4ページ。断り「神埼鉄道は架空の鉄道です」は、各ページの下の帯の1回だけ', () => {
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      expect(html.match(/架空/g), p).toHaveLength(1);
      expect(html, p).toContain('<p>神埼鉄道は架空の鉄道です</p>');
      expect(html, p).toContain('href="https://lin.ee/TBKmXZ1"');
      expect(html, p).toContain('href="../">神埼線アプリ');
      expect(html, p).not.toMatch(/準備中|水色/);
    }
  });
  it('写真は img/meguri.jpg を置くだけで出る(背景に指定。無いあいだは紫のまま・壊れた画像は出ない)', () => {
    expect(read('public', 'official', 'index.html')).toContain('data-photo="img/meguri.jpg"');
    expect(js).toContain("photo: 'img/meguri.jpg'");
    expect(css).toContain('.hero-photo { display: none;');
    for (const p of PAGES) expect(read('public', 'official', p), p).not.toContain('<img src="img/meguri');
  });
  it('上の帯の印は、神埼の N(薄紫の流線)を背景透明で切り出したもの。タブのアイコンは、アプリと同じ', () => {
    const png = fs.readFileSync(path.join(root, 'public', 'official', 'img', 'mark-nizaki.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([127, 96, 6]); // 大きさと、透明あり(RGBA)
    expect(fs.readdirSync(path.join(root, 'public', 'official', 'img')).filter((f) => f.startsWith('mark'))).toEqual(['mark-nizaki.png']);
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      expect(html, p).toContain('<img src="img/mark-nizaki.png" alt="" width="127" height="96">');
      expect(html, p).toContain('<link rel="icon" type="image/png" href="../icon.png">');
      expect(html, p).not.toMatch(/mark-(white|purple)|nizaki-id/);
    }
  });
});

describe('運行情報', () => {
  const now = Date.parse('2026-12-06T09:00:00+09:00');
  const keys = (code: string) => site.LINES.find((l: { code: string }) => l.code === code).keys;
  it('路線の印: Y=kanzaki・NI=kanzaki_kosoku・SC=saichi(saichi_loop も)・TC=tsuchiura・TK=takamiya', () => {
    expect(plain(site.LINES.map((l: { code: string; keys: string[] }) => [l.code, l.keys]))).toEqual([
      ['NI', ['kanzaki_kosoku']], ['Y', ['kanzaki']], ['SC', ['saichi', 'saichi_loop']], ['TC', ['tsuchiura']], ['TK', ['takamiya']],
    ]);
  });
  it('平常 ○ / 遅延・一部運休 ! / 運転見合わせ ×。自動解除を過ぎたものは平常', () => {
    const of = (d: object, code = 'Y') => site.statusOf(d, keys(code), now);
    expect(of({})).toBe('ok');
    expect(of({ kanzaki: { statusType: 'normal' } })).toBe('ok');
    expect(of({ kanzaki: { statusType: 'delay' } })).toBe('warn');
    expect(of({ kanzaki: { statusType: 'partially_suspended' } })).toBe('warn');
    expect(of({ kanzaki: { statusType: 'suspended' } })).toBe('stop');
    expect(of({ kanzaki: { statusType: 'suspended', expiresAtTimestamp: now - 1 } })).toBe('ok');
    expect(of({ saichi_loop: { statusType: 'delay' } }, 'SC')).toBe('warn');
    expect(of({ saichi: { statusType: 'delay' }, saichi_loop: { statusType: 'suspended' } }, 'SC')).toBe('stop');
  });
  it('GAS への送信は、getDisruptions を読むだけ。アプリと同じ URL', () => {
    const url = /GAS_ACCOUNT_API_URL = '([^']+)'/.exec(read('src', 'utils', 'accountApi.ts'))![1];
    expect(js).toContain(`'${url}'`);
    expect(js.match(/action: '([A-Za-z]+)'/g)).toEqual(["action: 'getDisruptions'"]);
    expect(js).toContain("'Content-Type': 'text/plain;charset=utf-8'");
    expect(js).toContain('運行情報を取得できませんでした');
    expect(js).not.toMatch(/setInterval|localStorage|innerHTML/);
  });
});

describe('ダイヤのデータから読む', () => {
  it('営業キロ: データの最後の駅。環状線の一周は、アプリと同じ値', () => {
    const km = Object.fromEntries(Object.keys(masters).map((c) => [c, site.lineKm(c, masters[c])]));
    expect(km).toEqual({ NI: 28.7, Y: 125.1, SC: 108.1, TC: 124.2, TK: 127.8 });
    expect(read('src', 'utils', 'diaTimetable.ts')).toContain(`SC: ${site.LOOP_KM.SC}`);
  });
  it('特急の区間と停車駅', () => {
    const stops = Object.fromEntries(site.EXPRESS.map((x: { name: string }) => [x.name, plain(site.expressStops(x, masters, trains))]));
    expect(stops).toEqual({
      特急めぐり: ['東京', '北千住', '松戸', '柏', '土浦', 'ひたちなか海浜公園', '日立'],
      特急すみかぜ: ['大宮', '古河', '宇都宮', '高根沢'],
      特急あやみ: ['東京', '北千住', '松戸', '柏', '春日部', '大宮', '池袋', '新宿', '東京'],
      特急Nライナー: ['東京', '北千住', '越谷レイクタウン', '大宮', 'ひばりヶ丘', '調布', '溝の口', '新横浜', '横浜'],
    });
  });
  it('種別と停車: 路線ごとの種別', () => {
    const types = Object.fromEntries(Object.keys(masters).map((c) => [c, plain(site.stopPattern(masters[c], trains[c]).map((p: { type: string }) => p.type))]));
    expect(types).toEqual({
      NI: ['普通', '急行'],
      Y: ['各停', '急行', '特急Nライナー'],
      SC: ['各停', '急行', '通勤特快', '特別快速', '特急あやみ', '特急めぐり'],
      TC: ['各停', '区間快速', '快速', '通勤特快', '特別快速', '特急めぐり'],
      TK: ['各停', '快速', '特急すみかぜ'],
    });
  });
});
