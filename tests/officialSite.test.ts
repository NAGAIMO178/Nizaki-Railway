// 公式サイト(public/official/): 見た目の決まり(影・角丸・浮いたカード・固定メニューなし)、画面の並び、リンクと画像、断りは1回、運行情報の読み方、ダイヤのデータの読み方。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { OTHER_LINES_DATABASE } from '../src/components/LocationStationDetailCard';
import { normalizeStationName } from '../src/utils/diaTimetable';
import { buildPickerData } from '../src/utils/stationPicker';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const json = (f: string) => JSON.parse(read('public', 'data', 'dia-2', f));
const PAGES = ['index.html', 'lines.html', 'station.html', 'trains.html', 'bus.html', 'company.html'];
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
  it('6ページ。断り「神埼鉄道は架空の鉄道です」は、各ページの下の帯の1回だけ', () => {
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

// 路線図(map.js)も、ブラウザの代わりで読み込む
vm.runInContext(read('public', 'official', 'map.js'), ctx);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const map = (ctx.window as any).NizakiMap;
const stationNames: string[] = [...new Set(Object.values<{ stations: [string, number][] }>(masters).flatMap((m) => m.stations.map((s) => s[0])))];

describe('路線図', () => {
  it('駅名は、ダイヤのデータと過不足なく一致する', () => {
    expect(Object.keys(map.POS).sort()).toEqual([...stationNames].sort());
  });
  it('5路線の線は、ダイヤの駅の順に通る。埼千環状線は、閉じた環', () => {
    expect(map.PATHS.map((p: { code: string }) => p.code).sort()).toEqual(Object.keys(masters).sort());
    for (const p of map.PATHS) {
      expect(plain(p.path.filter((s: unknown) => typeof s === 'string')), p.code).toEqual(masters[p.code].stations.map((s: [string, number]) => s[0]));
      expect(!!p.loop, p.code).toBe(!!masters[p.code].loop);
    }
  });
  it('駅は重ならず、図の中にある', () => {
    const pts = Object.values<[number, number, string]>(map.POS);
    for (const [x, y, side] of pts) {
      expect(x > map.BOX.x && x < map.BOX.x + map.BOX.w && y > map.BOX.y && y < map.BOX.y + map.BOX.h).toBe(true);
      expect(Object.keys(map.LABEL)).toContain(side);
    }
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])).toBeGreaterThanOrEqual(48);
  });
  // 枠の縦横比(高さ ÷ 幅): スマホは縦長、パソコンは横長
  const ASPECTS = [1.42, 0.75];
  const full = plain(map.BOX);
  const holds = (v: { x: number; y: number; w: number; h: number }, r: typeof full) =>
    v.x <= r.x + 1e-6 && v.y <= r.y + 1e-6 && v.x + v.w >= r.x + r.w - 1e-6 && v.y + v.h >= r.y + r.h - 1e-6;
  it('高さを決めた枠で、開いたときは大宮〜東京の環。駅名が読める大きさ', () => {
    expect(css).toMatch(/\.map \{[^}]*height: 60svh;[^}]*overflow: hidden;/);
    expect(css).not.toMatch(/\.map \{[^}]*aspect-ratio/);
    for (const [fw, aspect] of [[343, 1.42], [640, 0.75]]) {
      const home = map.fit(map.HOME, aspect);
      expect(home.h / home.w).toBeCloseTo(aspect);
      for (const name of ['大宮', '東京', '柏', '北千住', '新宿']) {
        const [x, y] = map.POS[name];
        expect(x > home.x && x < home.x + home.w && y > home.y && y < home.y + home.h, name).toBe(true);
      }
      expect(24 * (fw / home.w)).toBeGreaterThanOrEqual(10); // 駅名の文字(px)
    }
  });
  it('縮小で全体が入り、拡大は図の幅の1/6まで。図の外へは出ない', () => {
    for (const aspect of ASPECTS) {
      const home = map.fit(map.HOME, aspect);
      const all = map.zoomAt(home, 0.01, 0.5, 0.5);
      expect(holds(all, full)).toBe(true);
      expect(Math.min(all.w - full.w, all.h - full.h)).toBeCloseTo(0);
      expect(plain(map.panBy(all, 0.3, 0.3))).toEqual(plain(all)); // 全体が見えているときは、動かない(ページのスクロールになる)
      const near = map.zoomAt(home, 100, 0, 0);
      expect(near.w).toBe(full.w / map.MAX_ZOOM);
      const moved = map.panBy(near, 100, 100);
      expect([moved.x, moved.y]).toEqual([full.x, full.y]);
      const other = map.panBy(near, -100, -100);
      expect(other.x + other.w).toBeCloseTo(full.x + full.w);
      expect(other.y + other.h).toBeCloseTo(full.y + full.h);
    }
    expect(css).toContain('touch-action: pan-x pan-y');
  });
  it('マウスのホイールは、ページのスクロールのまま。トラックパッドの2本指だけ、図を動かす', () => {
    const e = (deltaX: number, deltaY: number, wheelDeltaY?: number, deltaMode = 0) => map.isMouseWheel({ deltaX, deltaY, wheelDeltaY, deltaMode });
    expect(e(0, 100, -120)).toBe(true); // Windows の Chrome
    expect(e(0, 4.000244, -120)).toBe(true); // Mac の Chrome
    expect(e(0, 3, undefined, 1)).toBe(true); // Firefox
    expect(e(0, 3, -9)).toBe(false); // トラックパッド
    expect(e(2, 40, -120)).toBe(false);
    expect(e(0, 2)).toBe(false);
  });
  it('路線・駅ページの一番上に置く。拡大の「＋」「−」がある。路線図の画像は使わない', () => {
    const html = read('public', 'official', 'lines.html');
    expect(html.indexOf('id="map"')).toBeLessThan(html.indexOf('id="linelist"'));
    expect(html).toContain('data-zoom="in" aria-label="拡大">＋<');
    expect(html).toContain('data-zoom="out" aria-label="縮小">−<');
    expect(html.indexOf('map.js')).toBeLessThan(html.indexOf('site.js'));
    expect(read('public', 'official', 'map.js')).not.toMatch(/素材|\.webp|\.png|innerHTML/);
  });
});

describe('駅のページ', () => {
  const others = JSON.parse(read('public', 'official', 'other-lines.json'));
  const info = (name: string) => plain(site.stationInfo(name, masters, trains));

  it('他社線と改札の案内は、アプリの OTHER_LINES_DATABASE と同じ(違えば、アプリの内容から other-lines.json を作り直す)', () => {
    const app = Object.fromEntries(Object.entries(OTHER_LINES_DATABASE).map(([k, v]) => [k, v.map((l) => (l.gateNotice ? { name: l.name, gate: l.gateNotice } : { name: l.name }))]));
    expect(others).toEqual(app);
    // どの駅の分も、駅のページから引ける
    for (const key of Object.keys(others)) {
      const name = normalizeStationName(key);
      expect(stationNames, key).toContain(name);
      expect(plain(site.otherLinesOf(name, others)), key).toEqual(others[key]);
    }
    expect(plain(site.otherLinesOf('羽貫', others))).toEqual([]);
  });
  it('駅番号は、アプリと同じ', () => {
    const lines = Object.entries<{ name: string; stations: [string, number][] }>(masters).map(([code, m]) => ({ code, name: m.name, stations: m.stations.map((s) => s[0]) }));
    const app = buildPickerData(lines as never, stationNames).all;
    for (const s of app) {
      expect(info(s.name).lines.map((l: { number: string }) => l.number).sort(), s.name).toEqual(s.lines.map((l) => l.stationCode).sort());
    }
  });
  it('通っている路線・停まる種別・となりの駅(環状線は、つながる)', () => {
    const rows = (name: string) => info(name).lines.map((x: { line: { name: string }; number: string; types: string[]; prev: string; next: string }) => [x.line.name, x.number, x.types.join('・'), x.prev, x.next]);
    expect(rows('大宮')).toEqual([
      ['神埼線', 'Y12', '各停・急行・特急Nライナー', '丸山', '朝霞台'],
      ['埼千環状線', 'SC11', '各停・急行・特急あやみ', '大宮公園', 'さいたま新都心'],
      ['高宮線', 'TK01', '各停・快速・特急すみかぜ', '', '羽貫'],
    ]);
    expect(rows('東京')[2].slice(3)).toEqual(['新宿', '南千住']);
    expect(rows('日立')).toEqual([['土浦線', 'TC22', '各停・区間快速・快速・特急めぐり', '会瀬', '']]);
  });
  it('無い駅の名前では、駅一覧へのリンクを出す。設備・時刻表は載せない', () => {
    expect(site.stationInfo('どこでもない', masters, trains)).toBeNull();
    expect(site.stationInfo('', masters, trains)).toBeNull();
    expect(js).toContain("el('a', { href: 'lines.html#stations', text: '駅一覧' })");
    expect(js).not.toMatch(/窓口|ロッカー|エレベーター|時刻表を/);
    expect(site.stationHref('大宮')).toBe('station.html?name=%E5%A4%A7%E5%AE%AE');
  });
});
