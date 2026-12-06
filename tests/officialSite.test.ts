// 公式サイト(public/official/): 見た目の決まり(影・角丸・浮いたカード・固定メニューなし)、画面の並び、リンクと画像、断りは1回、運行情報の読み方、ダイヤのデータの読み方。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const json = (f: string) => JSON.parse(read('public', 'data', 'dia-2', f));
const PAGES = ['index.html', 'lines.html', 'trains.html', 'bus.html', 'company.html'];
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
  it('5ページ。断り「神埼鉄道は架空の鉄道です」は、各ページの下の帯の1回だけ', () => {
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      expect(html.match(/架空/g), p).toHaveLength(1);
      expect(html, p).toContain('<p>神埼鉄道は架空の鉄道です</p>');
      expect(html, p).toContain('href="https://lin.ee/TBKmXZ1"');
      expect(html, p).toContain('href="../">神埼線アプリ');
      expect(html, p).toContain('<li><a href="bus.html">バス</a></li>'); // 下の帯
      const nav = html.match(/<nav class="nav">.*<\/nav>/)![0]; // 上の帯は3項目。路線・駅と列車は開くボタン、会社情報はそのまま開く
      expect([...nav.matchAll(/>([^<]+)<\/(?:button|a)>/g)].map((m) => m[1]), p).toEqual(['路線・駅', '列車', '会社情報']);
      expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), p).toEqual(['company.html']);
      expect(html, p).not.toMatch(/準備中|水色/);
    }
  });
  it('上の帯は、白地に社紋。タブのアイコンは、アプリと同じ', () => {
    const png = fs.readFileSync(path.join(root, 'public', 'official', 'img', 'shamon.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([600, 301]);
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      expect(html, p).toContain('<img src="img/shamon.png" alt="神埼鉄道グループ" width="600" height="301">');
      expect(html, p).toContain('<link rel="icon" type="image/png" href="../icon.png">');
      expect(html, p).not.toMatch(/mark-nizaki|nizaki-id/);
    }
    expect(css).not.toMatch(/\.top[^{]*\{[^}]*background/);
  });
  it('画像は、img/ にある物だけを使い、使わない画像・路線図の画像を置かない', () => {
    const used = new Set(PAGES.flatMap((p) => [...read('public', 'official', p).matchAll(/src="img\/([^"]+)"/g)].map((m) => m[1])));
    const files = fs.readdirSync(path.join(root, 'public', 'official', 'img')).filter((f) => !f.startsWith('.'));
    expect(files.sort()).toEqual([...used].sort());
    expect(files.filter((f) => f.startsWith('map'))).toEqual([]);
  });
  it('サイト内のリンクは、行き先のファイルと見出しがある', () => {
    for (const p of PAGES) {
      for (const [, href] of read('public', 'official', p).matchAll(/<a [^>]*href="([^"]+)"/g)) {
        if (href === '../' || href.startsWith('https://')) continue;
        const [file, hash] = href.split('#');
        const target = file || p;
        expect(PAGES, `${p}: ${href}`).toContain(target);
        if (hash) expect(read('public', 'official', target), `${p}: ${href}`).toContain(`id="${hash}"`);
      }
    }
  });
});

describe('上の帯のメニュー', () => {
  it('全ページ: 路線・駅=路線図/駅一覧、列車=特急/各線の列車/種別と停車。閉じた状態で置く', () => {
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      const menus = [...html.matchAll(/<div class="menu" id="([^"]+)" hidden>(.*?)<\/div>/g)].map((m) => [m[1], [...m[2].matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((a) => `${a[2]} ${a[1]}`)]);
      expect(menus, p).toEqual([
        ['menu-lines', ['路線図 lines.html', '駅一覧 lines.html#stations']],
        ['menu-trains', ['特急 trains.html#express', '各線の列車 trains.html#local', '種別と停車 trains.html#stops']],
      ]);
      for (const id of ['menu-lines', 'menu-trains']) expect(html, p).toContain(`<button type="button" aria-expanded="false" aria-controls="${id}"`);
      expect(html, p).toContain('<script src="site.js"></script>');
    }
    expect(js).toContain("e.key === 'Escape'");
  });
});

describe('画面の並び', () => {
  const top = read('public', 'official', 'index.html');
  const trainsPage = read('public', 'official', 'trains.html');
  const srcs = (html: string) => [...html.matchAll(/src="img\/([^"]+)"/g)].map((m) => m[1]);

  it('トップ: 神埼線の写真1枚 → 運行情報 → 電車 → バス → アプリ → お知らせ → ロゴ5つ', () => {
    expect([...top.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])).toEqual(['運行情報', '電車', 'バス', 'アプリ', 'お知らせ', '列車']);
    expect(srcs(top)).toEqual([
      'shamon.png', 'kanzaki-line.jpg', 'sumikaze.jpg', 'bus-erga-ev.jpg',
      'logo-meguri.png', 'logo-ayami.png', 'logo-sumikaze.png', 'logo-meguseat.png', 'logo-ayami-plus.png',
    ]);
    expect(top).toContain('<a href="bus.html">神埼バス エルガEV</a>');
    expect(top).not.toContain('もっと知る');
    expect(js).not.toMatch(/setTimeout|setInterval/); // 写真は、自動で切り替えない
  });
  it('列車: 特急4つは同じ並び(枠・名前・説明2つ・ロゴの段)。あやみは枠にロゴ、Nライナーは名前だけ', () => {
    const cards = [...trainsPage.matchAll(/<li data-express="([^"]+)">([\s\S]*?)<\/li>/g)];
    expect(cards.map((m) => m[1])).toEqual(plain(site.EXPRESS.map((x: { name: string }) => x.name)));
    for (const [, name, body] of cards) {
      expect(body.replace(/>[^<]*</g, '><').match(/<(div class="(?:box|row)"|h2|p data-[a-z]+)/g), name).toEqual(['<div class="box"', '<h2', '<p data-section', '<p data-stops', '<div class="row"']);
    }
    expect(cards.map((m) => srcs(m[2]))).toEqual([
      ['meguri.jpg', 'logo-meguri.png', 'logo-meguseat.png'],
      ['sumikaze.jpg', 'logo-sumikaze.png'],
      ['logo-ayami.png', 'logo-ayami-plus.png'],
      [],
    ]);
    expect(trainsPage).toContain('<div class="box"><b>Nライナー</b></div>');
    expect(trainsPage).toContain('id="express"');
    expect(trainsPage).not.toMatch(/<h2[^>]*>特急<\/h2>/);
    for (const href of ['#express', '#local', '#stops']) expect(trainsPage).toContain(`<a href="${href}">`);
  });
  it('特急の説明の2文は、ダイヤのデータから作る', () => {
    const text = site.EXPRESS.map((x: object) => plain(site.expressText(x, site.expressStops(x, masters, trains))));
    expect(text).toEqual([
      ['東京と日立を結ぶ特急です。', '停車駅は東京・北千住・松戸・柏・土浦・ひたちなか海浜公園・日立です。'],
      ['大宮と高根沢を結ぶ特急です。', '停車駅は大宮・古河・宇都宮・高根沢です。'],
      ['埼千環状線を一周する特急です。', '停車駅は東京・北千住・松戸・柏・春日部・大宮・池袋・新宿・東京です。'],
      ['神埼線で東京と横浜を結ぶ特急です。', '停車駅は東京・北千住・越谷レイクタウン・大宮・ひばりヶ丘・調布・溝の口・新横浜・横浜です。'],
    ]);
  });
  it('路線の順は、どこでも 神埼高速線→神埼線→埼千環状線→土浦線→高宮線', () => {
    expect(plain(site.LINES.map((l: { name: string }) => l.name))).toEqual(['神埼高速線', '神埼線', '埼千環状線', '土浦線', '高宮線']);
    expect(js).not.toContain('LOCAL_ORDER');
  });
  it('神埼バス: 写真と項目の表だけ。決まっていないことは載せない', () => {
    const main = /<main[\s\S]*<\/main>/.exec(read('public', 'official', 'bus.html'))![0];
    expect(srcs(main)).toEqual(['bus-erga-ev.jpg']);
    const rows = [...main.matchAll(/<th scope="row">([^<]+)<\/th><td>(.*?)<\/td>/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([
      ['車両', 'いすゞ エルガEV(電気バス)'],
      ['行先表示器', 'フルカラーLED'],
      ['起点・終点', '北千住駅(循環)'],
      ['距離', '約13.5km'],
      ['停留所', '32'],
      ['乗り換え', '北千住駅(神埼線・埼千環状線)<br>町屋駅'],
      ['主な経由地', '都立大学荒川キャンパス<br>あらかわ遊園<br>東尾久六丁目防災広場'],
    ]);
    // 車体の色・アプリや決済の連携・充電・時刻表・運行情報・路線の図は、載せない
    expect(main).not.toMatch(/ホワイト|ブルー|アプリ|決済|充電|時刻|運行|<svg|<ul|<p/);
  });
  it('会社情報の事業に、バスがある', () => {
    expect(read('public', 'official', 'company.html')).toContain('<td>鉄道<br>バス<br>車内デリバリー<br>N-POINT</td>');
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
