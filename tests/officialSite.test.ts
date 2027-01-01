// 公式サイト(public/official/): 見た目の決まり(上の帯と見出しは全ページ同じ。影・固定メニューなし)、画面の並び、リンクと画像、断りは1回、運行情報の読み方、ダイヤのデータの読み方。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { LINE_BUBBLE_PATH } from '../src/components/LineIcon';
import { OTHER_LINES_DATABASE } from '../src/components/LocationStationDetailCard';
import { CANCEL_FEE_YEN, CANCEL_PENALTY_RATE } from '../src/utils/cancelPenalty';
import { normalizeStationName } from '../src/utils/diaTimetable';
import { RANKS } from '../src/utils/mileage';
import { RESERVATION_POINT_MIN } from '../src/utils/points';
import { buildPickerData } from '../src/utils/stationPicker';
import { SUMIKAZE, SUMIKAZE_TOTAL_SEATS } from '../src/utils/sumikaze';
import { raster, readQr } from './helpers/raster';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const json = (f: string) => JSON.parse(read('public', 'data', 'dia-2', f));
const PAGES = ['index.html', 'lines.html', 'station.html', 'trains.html', 'bus.html', 'rally.html', 'company.html', 'app.html', 'train.html', 'privacy.html', 'news.html', 'ride.html', 'faq.html'];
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
const displayOf = (n: string): string => site.displayType(n);

describe('CSS と JS の版番号', () => {
  // 更新した直後に、新しい HTML と古い CSS が組み合わさらないように、読み込みに中身の値を付ける。
  // site.css・site.js を直したら、全ページの ?v= を、ここで出る値に書き換える
  const hashOf = (file: string) => createHash('sha256').update(fs.readFileSync(path.join(root, 'public', 'official', file))).digest('hex').slice(0, 8);
  it('全ページの site.css・site.js の ?v= は、いまのファイルの中身の値', () => {
    const all = fs.readdirSync(path.join(root, 'public', 'official')).filter((f) => f.endsWith('.html'));
    expect(all.sort()).toEqual([...PAGES].sort());
    for (const p of all) {
      const html = read('public', 'official', p);
      expect([...html.matchAll(/(?:href|src)="(site\.(?:css|js)[^"]*)"/g)].map((m) => m[1]), p).toEqual([`site.css?v=${hashOf('site.css')}`, `site.js?v=${hashOf('site.js')}`]);
    }
  });
});

describe('地面にくっついた見た目', () => {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const using = (re: RegExp) => [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => re.test(m[2])).map((m) => m[1].trim());
  it('浮いた影・ぼかし・固定して付いてくるメニューは、どこにも無い', () => {
    expect(rules).not.toMatch(/box-shadow|drop-shadow|backdrop-filter/);
    expect(rules).not.toMatch(/position:\s*(fixed|sticky)/);
    for (const p of PAGES) expect(read('public', 'official', p), p).not.toMatch(/style="[^"]*(shadow|radius)/);
  });
  it('角丸・グラデーション・文字の影は、モックの形にしたトップと「電車に乗る」・ニュースの切替・下の帯だけ', () => {
    expect(using(/text-shadow/)).toEqual([]);
    expect(using(/blur\(/)).toEqual([]);
    expect(using(/gradient/)).toEqual(['.book']);
    expect(using(/border-radius:\s*[1-9]/)).toEqual([
      '.btns a', '.dots button::before', '.tabs button', 'footer .fbox',
      '.sdot', '.imp', '.ban a', '.more', '.ride > img', '.home .grid a', '.book', '.book a', '.tc', '.lines a', '.cards a', '.thumbs img', '.corp a', '.apps .sc',
    ]);
  });
});

describe('ページ', () => {
  it('13ページ。断り「神埼鉄道は架空の鉄道です」は、各ページの下の帯の1回だけ', () => {
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      // 画面に出ない説明文(検索用)は数えない。プライバシーポリシーは、本文にアプリと同じ文面(「架空」を含む)があるので、下の帯だけを見る
      // トップは、下の帯のすぐ上に紹介の欄(検索用の文)がある。構造化データは、画面に出ないので数えない。よくある質問は、本文で架空の鉄道だと答える
      const shown = p === 'privacy.html' || p === 'faq.html' ? html.slice(html.indexOf('<footer>')) : html.replace(/<meta name="description"[^>]*>/, '').replace(/<script type="application\/ld\+json">.*?<\/script>/, '');
      expect(shown.match(/架空/g), p).toHaveLength(p === 'index.html' ? 2 : 1);
      expect(html, p).toContain('<li><a href="privacy.html">プライバシーポリシー</a></li>');
      expect(html, p).toContain('<p>© 神埼鉄道グループ　神埼鉄道は架空の鉄道です</p>');
      expect(html, p).toContain('href="https://lin.ee/TBKmXZ1"');
      expect(html, p).toContain('href="../">神埼線アプリ');
      expect(html, p).toContain('<li><a href="bus.html">神埼バス</a></li>'); // 下の帯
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
  it('決算: ニュース・企業情報の欄・下の帯が同じ PDF を開き、PDF の印が付く。PDF の題名は「2026年度 決算概要」', () => {
    const count = (p: string) => read('public', 'official', p).match(/href="pdf\/kessan-2026\.pdf">[^<]*<small class="pdf">PDF<\/small>|href="pdf\/kessan-2026\.pdf"><time[\s\S]*?<small class="pdf">PDF<\/small>/g)?.length ?? 0;
    for (const p of PAGES) expect(count(p), p).toBe(p === 'index.html' ? 3 : p === 'news.html' || p === 'ride.html' ? 2 : 1);
    const pdf = fs.readFileSync(path.join(root, 'public', 'official', 'pdf', 'kessan-2026.pdf'));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('utf-8')).toContain('<rdf:li xml:lang="x-default">2026年度 決算概要</rdf:li>');
  });
  it('下の帯は、全ページで同じ', () => {
    const footerOf = (p: string) => /<footer>[\s\S]*?<\/footer>/.exec(read('public', 'official', p))![0];
    for (const p of PAGES) expect(footerOf(p), p).toBe(footerOf('index.html'));
  });
  it('画像は、img/ にある物だけを使い、使わない画像・路線図の画像を置かない', () => {
    // ページに直接書いた画像と、site.js から出す画像(列車の写真とロゴ)
    const used = new Set(PAGES.flatMap((p) => [...read('public', 'official', p).matchAll(/src="img\/([^"]+)"/g)].map((m) => m[1]))
      .concat([...js.matchAll(/'img\/([^']+)'/g)].map((m) => m[1])));
    const files = fs.readdirSync(path.join(root, 'public', 'official', 'img')).filter((f) => !f.startsWith('.'));
    expect(files.sort()).toEqual([...used].sort());
    expect(files.filter((f) => f.startsWith('map'))).toEqual([]);
  });
  it('サイト内のリンクは、行き先のファイルと見出しがある', () => {
    for (const p of PAGES) {
      for (const [, href] of read('public', 'official', p).matchAll(/<a [^>]*href="([^"]+)"/g)) {
        if (href === '../' || /^\.\.\/\?go=(hinode|timetable|reservation)$/.test(href) || href.startsWith('https://')) continue; // アプリと外のサイト
        const [file, hash] = href.split('#');
        const target = file.split('?')[0] || p; // train.html?t=… は、train.html
        if (target.endsWith('.pdf')) {
          expect(fs.existsSync(path.join(root, 'public', 'official', target)), `${p}: ${href}`).toBe(true);
          continue;
        }
        expect(PAGES, `${p}: ${href}`).toContain(target);
        // line-Y などは、路線・駅ページが、データから作る
        const made = /^line-([A-Z]+)$/.exec(hash ?? '');
        if (made) expect(site.LINES.map((l: { code: string }) => l.code), `${p}: ${href}`).toContain(made[1]);
        else if (hash) expect(read('public', 'official', target), `${p}: ${href}`).toContain(`id="${hash}"`);
      }
    }
  });
});

describe('上の帯のメニュー', () => {
  const headerOf = (p: string) => /<header class="gtop">[\s\S]*?<\/header>/.exec(read('public', 'official', p))![0];
  const top = headerOf('index.html');
  it('4つは一覧が開くボタン、ニュースはそのまま開く。右に特急予約とアプリ', () => {
    const nav = /<nav class="gnav"[^>]*>(.*?)<\/nav>/.exec(top)![1];
    expect([...nav.matchAll(/>([^<]+)<\/(?:button|a)>/g)].map((m) => m[1])).toEqual(['電車に乗る', '特急・指定席', 'おでかけ', '企業情報', 'ニュース']);
    for (const [, id] of nav.matchAll(/aria-controls="([^"]+)"/g)) expect(top).toContain(`<div class="menu" id="${id}" hidden>`);
    expect(js).toContain("'.gnav button[aria-controls]'");
    expect(js).toContain("e.key === 'Escape'");
    expect(/<div class="cta">.*?<\/div>/.exec(top)![0]).toMatch(/href="\.\.\/\?go=reservation">.*特急予約<\/a><a href="\.\.\/">.*アプリ<\/a>/);
    const ride = /<div class="menu" id="menu-ride" hidden>(.*?)<\/div>/.exec(top)![1];
    expect([...ride.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((a) => `${a[2]} ${a[1]}`)).toEqual(['電車に乗るトップ ride.html', '路線図 lines.html', '駅一覧 lines.html#stations', '時刻表 ../?go=timetable', '列車の紹介 trains.html', '種別と停車駅 trains.html#stops', '運行情報 #h-status']);
  });
  it('全ページで同じ。違うのは、いまのページの印と、運行情報(トップはページ内、ほかはトップへ)だけ', () => {
    const plainHeader = (h: string) => h.replace(/ aria-current="[^"]+"/g, '').replace('href="index.html#h-status"', 'href="#h-status"');
    for (const p of PAGES) {
      const h = headerOf(p);
      expect(plainHeader(h), p).toBe(plainHeader(top));
      expect(h, p).toContain(p === 'index.html' ? '<a href="#h-status">運行情報</a>' : '<a href="index.html#h-status">運行情報</a>');
      expect(read('public', 'official', p), p).toMatch(/<script src="site\.js\?v=[0-9a-f]{8}"><\/script>/);
    }
  });
  it('いまのページの仲間のメニューに、印が付く', () => {
    const cur = (p: string) => [...headerOf(p).matchAll(/aria-current="[^"]+">([^<]+)</g)].map((m) => m[1]);
    const group: Record<string, string[]> = { 電車に乗る: ['ride', 'lines', 'station', 'trains', 'train'], おでかけ: ['bus', 'app', 'rally'], 企業情報: ['company'], ニュース: ['news'] };
    for (const p of PAGES) {
      const name = Object.keys(group).find((k) => group[k].includes(p.replace('.html', '')));
      expect(cur(p), p).toEqual(name ? [name] : []);
    }
  });
  it('狭い画面でもメニューを出す(社紋の下の段)', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toMatch(/\.gnav \{ order: 1; display: flex; flex: 1 0 100%;/);
    expect(rules).not.toMatch(/\.gnav \{[^}]*display: none/);
  });
  it('見出しは、どのページも左に青い棒', () => {
    expect(css).toContain('h1.title, h2 { font-size: 24px; line-height: 1.4; border-left: 6px solid var(--blue); padding-left: 12px; margin: 32px 0 16px; }');
  });
});

describe('電車に乗るのページ', () => {
  const html = read('public', 'official', 'ride.html');
  const top = read('public', 'official', 'index.html');
  const main = /<main[\s\S]*<\/main>/.exec(html)![0];
  const tiles = [...main.matchAll(/<a href="([^"]+)"[^>]*><svg(?:(?!<\/svg>)[\s\S])*<\/svg><span>([^<]+)<\/span><\/a>/g)].map((m) => `${m[2]} ${m[1]}`);

  it('入口 → ご利用の方へ → 関連サービス → もっと知る → ニュースリリース → アプリ', () => {
    expect([...main.matchAll(/<h[12][^>]*>([^<]+)<\/h[12]>/g)].map((m) => m[1])).toEqual(['電車に乗る', '路線から駅を探す', '電車をご利用の方へ', '関連サービス', 'もっと知る', 'ニュースリリース', '神埼線アプリ']);
    expect(tiles).toEqual([
      '路線図 lines.html', '時刻表 ../?go=timetable', '運行情報 index.html#h-status',
      '特急の予約 ../?go=reservation', '列車の紹介 trains.html', '種別と停車駅 trains.html#stops', 'QR乗車券 faq.html#q-qr',
      '神埼線アプリ app.html', '神埼バス bus.html', 'N-POINT app.html#npoint', '公式LINE https://lin.ee/TBKmXZ1',
    ]);
    expect(main).toContain('<img class="qr" src="img/app-qr.svg"');
  });
  it('路線・もっと知る・ニュースリリースは、トップと同じ中身', () => {
    for (const re of [/<div class="lines">[\s\S]*?<\/div>/, /<div class="thumbs">[\s\S]*?<\/div>/]) expect(re.exec(html)![0]).toBe(re.exec(top)![0]);
    const rows = (h: string) => h.match(/<li data-cat="release">.*<\/li>/g);
    expect(rows(html)).toEqual(rows(top));
  });
  it('トップの「電車に乗る」から行ける', () => {
    expect(top).toContain('<h2 id="h-ride">電車に乗る</h2><a class="more" href="ride.html">電車に乗るトップ</a>');
  });
});

describe('よくある質問', () => {
  const main = /<main[\s\S]*<\/main>/.exec(read('public', 'official', 'faq.html'))![0];
  it('質問は9つ。運行情報の帯(トップ)と、下の帯(全ページ)から行ける', () => {
    expect([...main.matchAll(/<div id="(q-[a-z]+)"><dt>/g)].map((m) => m[1])).toEqual(['q-real', 'q-book', 'q-cancel', 'q-qr', 'q-id', 'q-password', 'q-point', 'q-delivery', 'q-status']);
    expect(read('public', 'official', 'index.html')).toContain('<a class="faq-link" href="faq.html">よくある質問</a>');
    for (const p of PAGES) expect(read('public', 'official', p), p).toContain('<li><a href="faq.html">よくある質問</a></li>');
  });
  it('数字は、アプリの値と同じ', () => {
    expect(main).toContain(`料金の${CANCEL_PENALTY_RATE}倍と手数料${CANCEL_FEE_YEN}円の違約金`);
    const percents = RANKS.map((r) => r.percent);
    expect(main).toContain(`支払う額の${Math.min(...percents)}〜${Math.max(...percents)}%`);
    expect(main).toContain(`最低${RESERVATION_POINT_MIN}pt`);
  });
});

describe('画面の並び', () => {
  const top = read('public', 'official', 'index.html');
  const trainsPage = read('public', 'official', 'trains.html');
  const srcs = (html: string) => [...html.matchAll(/src="img\/([^"]+)"/g)].map((m) => m[1]);

  it('トップ: 大きな写真 → バナー → 電車に乗る → 特急 → 路線 → おでかけ → ニュース → もっと知る → 企業情報 → アプリ → 紹介文', () => {
    expect([...top.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])).toEqual(['運行情報', '電車に乗る', '特急・指定席', '路線から駅を探す', 'おでかけ・イベント', 'ニュース', 'もっと知る', '企業情報', '神埼線アプリ']);
    expect(top).toContain('<p>神埼鉄道グループの公式サイトです。神埼線・神埼高速線・埼千環状線・土浦線・高宮線を運行する架空の鉄道会社です。</p></div></section>\n</main>');
  });
  it('ニュース: 新しい順の6件。トップの行は、news.html のその記事へ(決算は PDF へ)。切替の種類は2つ', () => {
    const news = read('public', 'official', 'news.html');
    const rows = [...top.matchAll(/<li data-cat="(\w+)"><a href="([^"]+)"><time datetime="([^"]+)">([^<]+)<\/time><em class="\1">([^<]+)<\/em><span>([^<]+?)(?:<small class="pdf">PDF<\/small>)?<\/span><\/a><\/li>/g)];
    expect(rows.map((m) => [m[3], m[1], m[6]])).toEqual([
      ['2026-12-30', 'info', 'Googleアカウントでのログインに対応しました'],
      ['2026-12-23', 'release', '2026年度 決算概要（試算）と今後の展開について'],
      ['2026-12-20', 'release', '臨時特急「初日の出号」の予約受付を開始しました'],
      ['2026-12-06', 'info', 'デジタルスタンプラリーのページを公開しました'],
      ['2026-11-20', 'release', '高宮線が開業しました'],
      ['2026-11-01', 'release', 'ダイヤ改正を実施しました'],
    ]);
    for (const [, cat, href, date, shown, label, title] of rows) {
      const id = href === 'pdf/kessan-2026.pdf' ? 'n-kessan' : href.replace('news.html#', '');
      if (id !== 'n-kessan') expect(href).toBe(`news.html#${id}`);
      expect(shown).toBe(date.replaceAll('-', '.'));
      expect(label).toBe(cat === 'info' ? 'お知らせ' : 'ニュースリリース');
      expect(news).toContain(`<li id="${id}" data-cat="${cat}"><div class="meta"><time datetime="${date}">${shown}</time><em class="${cat}">${label}</em></div><h3>${title}</h3><p>`);
    }
    for (const html of [top, news]) expect([...html.matchAll(/<button type="button" aria-pressed="\w+" data-cat="(\w*)">([^<]+)<\/button>/g)].map((m) => [m[1], m[2]])).toEqual([['', 'すべて'], ['info', 'お知らせ'], ['release', 'ニュースリリース']]);
    expect(css).toContain('.news li[hidden] { display: none; }');
  });
  it('列車の一覧: 流れる写真2段 → 特急4つ → 各線の列車5つ → 種別と停車。メニューの行き先(#express・#local・#stops)がある', () => {
    const main = /<main[\s\S]*<\/main>/.exec(trainsPage)![0];
    expect([...main.matchAll(/class="mq( right)?" data-keys="([^"]+)"/g)].map((m) => [m[1] ?? '', m[2]])).toEqual([
      ['', 'meguri,ayami,tc,nliner,tk'],
      [' right', 'y,sumikaze,ni,sc'],
    ]);
    expect([...main.matchAll(/<h2 class="group" id="([^"]+)">([^<]+)<\/h2>/g)].map((m) => [m[1], m[2]])).toEqual([['express', '特急'], ['local', '各線の列車'], ['stops', '種別と停車']]);
    expect([...main.matchAll(/data-tiles="([^"]+)"/g)].map((m) => m[1])).toEqual(['meguri,sumikaze,ayami,nliner', 'y,ni,sc,tc,tk']);
    expect(js).toContain("el('div', { id: 'stops-' + line.code"); // #stops-路線
    expect(main).not.toMatch(/準備中|未定|class="todo"/);
  });
  it('各線の列車の並びは、一覧も、列車ページの「ほかの路線の列車」も、路線の順(神埼線が先)', () => {
    const order = plain(site.LINES.map((l: { code: string }) => l.code.toLowerCase()));
    expect(/data-tiles="(y,[^"]*)"/.exec(trainsPage)![1].split(',')).toEqual(order);
    expect(Object.keys(site.TRAINS).filter((k) => site.TRAINS[k].code)).toEqual(order); // ほかの路線の列車は、TRAINS の順
  });
  it('空き枠の名前は、下に名前があるタイルでは入れない(流れる写真と、列車ページの大きな枠には入れる)', () => {
    expect(js).toContain("var picture = face(key, '', true);");
    expect(js).toContain("if (!noName) box.appendChild(el('b', { text: trainName(key) }));");
    expect(js).toContain("[face(key, '')]);"); // 流れる写真
    expect(js).toContain('[face(key, name)]'); // 列車ページ
  });
  it('列車ごとのページの区間・停車駅・所要時間・種別は、ダイヤのデータから作る', () => {
    const rows = (key: string) => plain(site.trainRows(key, masters, trains));
    expect(rows('meguri')).toEqual([['運行区間', '東京〜日立'], ['所要時間', '約1時間15分'], ['停車駅', '東京・北千住・松戸・柏・土浦・ひたちなか海浜公園・日立'], ['形式', 'N20000系'], ['両数', '6両'], ['最高速度', '140km/h(土浦線)'], ['デビュー', '5月30日']]);
    expect(rows('sumikaze')).toEqual([['運行区間', '大宮〜高根沢'], ['所要時間', '約1時間2分'], ['停車駅', '大宮・古河・宇都宮・高根沢'], ['形式', 'N40000系'], ['車両', '6両・368席(全席指定)'], ['最高速度', '140km/h']]);
    expect(rows('ayami')).toEqual([['運行区間', '埼千環状線を一周'], ['所要時間', '一周 約1時間6分'], ['停車駅', '東京・北千住・松戸・柏・春日部・大宮・池袋・新宿・東京'], ['形式', 'N30000系'], ['両数', '7両'], ['最高速度', '130km/h']]);
    expect(rows('nliner')).toEqual([['運行区間', '東京〜横浜(神埼線)'], ['所要時間', '約1時間16分'], ['停車駅', '東京・北千住・越谷レイクタウン・大宮・ひばりヶ丘・調布・溝の口・新横浜・横浜'], ['形式', 'N10000系'], ['両数', '8両'], ['最高速度', '125km/h']]);
    expect(rows('y')).toEqual([['区間', '東京〜横浜'], ['種別', '各停・急行・特急Nライナー'], ['形式', 'N1000系'], ['両数', '8両'], ['最高速度', '125km/h']]);
    expect(rows('ni')).toEqual([['区間', '東京〜横浜'], ['種別', '普通・急行'], ['形式', 'N2000系'], ['両数', '6両'], ['最高速度', '95km/h']]);
    expect(rows('sc')).toEqual([['区間', '環状(東京から一周)'], ['種別', '各停・急行・通勤特快・特別快速・特急あやみ・特急めぐり'], ['形式', 'N3000系'], ['両数', '8両'], ['最高速度', '120km/h']]);
    expect(rows('tc')).toEqual([['区間', '松戸〜日立'], ['種別', '各停・区間快速・快速・通勤特快・特別快速・特急めぐり'], ['形式', 'N4000系'], ['両数', '8両・6両'], ['最高速度', '130km/h']]);
    expect(rows('tk')).toEqual([['区間', '大宮〜高根沢'], ['種別', '各停・快速・特急すみかぜ'], ['形式', 'N5000系'], ['両数', '6両・4両'], ['最高速度', '130km/h']]);
  });
  it('車両の特徴は、めぐり・あやみ・Nライナーだけ。紹介文は、各線の列車の5つ。実在の車両名は書かない', () => {
    expect(plain(site.TRAINS.meguri.features)).toHaveLength(4);
    expect(plain(site.TRAINS.ayami.features)).toHaveLength(3);
    expect(plain(site.TRAINS.nliner.features)).toHaveLength(2);
    for (const k of ['sumikaze', 'y', 'ni', 'sc', 'tc', 'tk']) expect(site.TRAINS[k].features, k).toBeUndefined();
    expect(Object.keys(site.TRAINS).filter((k) => site.TRAINS[k].about)).toEqual(['y', 'ni', 'sc', 'tc', 'tk']);
    expect(plain(site.TRAINS.sc.about)).toEqual(['埼千環状線とは', '東京から松戸、柏、春日部、大宮、池袋、新宿を回って、東京に戻る環状の路線です。']);
    expect(plain(site.TRAINS.tc.about)).toEqual(['土浦線とは', '松戸から柏、土浦、茨城空港、ひたちなか海浜公園を通って、日立へ向かう路線です。']);
    expect(plain(site.TRAINS.tk.about)).toEqual(['高宮線とは', '大宮から加須、古河、下妻、宇都宮を通って、高根沢へ向かう路線です。']);
    expect(site.TRAINS.ayami.logos.map((l: string[]) => l[0])).toEqual(['img/logo-ayami.png', 'img/logo-ayami-plus.png']);
    expect(plain(site.TRAINS.y.about)).toEqual(['神埼線とは', '東京駅から、埼玉県の大宮と東京都の調布を経由して、横浜へ向かう路線です。']);
    expect(plain(site.TRAINS.ni.about)).toEqual(['神埼高速線とは', '東京と横浜を、東海道線沿いに走る路線です。駅の数をしぼり、東京と横浜の行き来を便利にします。神埼線と接続しています。']);
    expect(js).not.toMatch(/東急|JR東日本/);
    expect(js).toContain("group('車両の特徴');");
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).toMatch(/\.feat \{ list-style: disc; padding-left: 1\.4em; font-size: 14px; \}/);
  });
  it('特急料金と、すみかぜの車両は、アプリの予約画面の値と同じ', () => {
    const app = read('src', 'components', 'ReservationTab.tsx');
    const fee = (re: RegExp) => Number(re.exec(app)![1]);
    const seats = (key: string) => plain(site.TRAINS[key].seats);
    expect(seats('ayami')).toEqual([
      ['自由席', fee(/seatType === 'standard'\) baseExpressFee = (\d+);/)],
      ['普通車指定席', fee(/seatType === 'reserved'\) baseExpressFee = (\d+);/)],
      ['あやみ+', fee(/seatType === 'green'\) baseExpressFee = (\d+);/)],
    ]);
    expect(seats('nliner')).toEqual([['普通指定席', fee(/expressType === 'nliner'\) \{\s*baseExpressFee = (\d+);/)]]);
    expect(seats('meguri')).toEqual([
      ['普通指定席', fee(/else baseExpressFee = (\d+); \/\/ 普通指定席/)],
      ['めぐシート', fee(/seatType === 'megu'\) baseExpressFee = (\d+);/)],
    ]);
    expect(seats('sumikaze')).toEqual([['普通車指定席', SUMIKAZE.fees.reserved], ['特別車', SUMIKAZE.fees.special]]);
    expect(site.TRAINS.sumikaze.cars).toBe(`${SUMIKAZE.cars}両・${SUMIKAZE_TOTAL_SEATS}席(全席指定)`);
    expect(Object.keys(site.TRAINS).filter((k) => site.TRAINS[k].cars)).toEqual(['sumikaze']);
  });
  it('列車の写真の枠は 16:9。16:9 の写真は切らない。4:3 の特急めぐりだけ、下に寄せる', () => {
    expect(css).toMatch(/\.face \{[^}]*aspect-ratio: 16 \/ 9;/);
    expect([...css.matchAll(/\.face img\[src="([^"]+)"\] \{ object-position: ([^;]+); \}/g)].map((m) => [m[1], m[2]])).toEqual([['img/meguri.jpg', '50% 90%']]);
    // 写真の比率(webp は 1344×756 の 16:9)。4:3 は、特急めぐりと神埼線の2枚だけ(神埼線は、真ん中で切っても車両が入る)
    const sizeOf = (src: string) => {
      const b = fs.readFileSync(path.join(root, 'public', 'official', src));
      if (src.endsWith('.webp')) return b.subarray(12, 16).toString() === 'VP8X' ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1] : null; // 拡張形式の、画面の大きさ
      for (let i = 2; i < b.length; ) {
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        i += 2 + b.readUInt16BE(i + 2);
      }
      return null;
    };
    const narrow = Object.values<{ photo?: string }>(site.TRAINS).flatMap((v) => (v.photo ? [v.photo] : []))
      .filter((src) => { const [w, h] = sizeOf(src)!; return Math.abs(w / h - 16 / 9) > 0.01; });
    expect(narrow.sort()).toEqual(['img/kanzaki-line.jpg', 'img/meguri.jpg']);
  });
  it('列車の写真とロゴは、img/ にある。表記は「めぐシート」', () => {
    const files = fs.readdirSync(path.join(root, 'public', 'official', 'img'));
    const all = Object.values<{ photo?: string; logo?: string; logos?: [string, string][] }>(site.TRAINS)
      .flatMap((t) => [t.photo, t.logo, ...(t.logos ?? []).map((l) => l[0])])
      .filter(Boolean) as string[];
    for (const src of all) expect(files, src).toContain(src.replace('img/', ''));
    for (const p of PAGES) expect(read('public', 'official', p), p).not.toContain('めぐしーと');
    expect(js).not.toContain('めぐしーと');
  });
  it('中身が短いページでは、フッターを画面の一番下に置く。全ページ、body の直下に main とフッターがある', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toContain('body { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; }');
    expect(rules).toContain('main { flex: 1 0 auto; width: 100%; }');
    for (const p of PAGES) {
      const html = read('public', 'official', p);
      expect(html.match(/<main[ >]/g), p).toHaveLength(1);
      expect(html, p).toMatch(/<\/main>\s*<footer>/);
    }
  });
  it('流れる写真: 触れても止めない。写しは、読み上げと Tab の対象にしない', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toContain('.mq { display: flex; width: max-content; animation: flow linear infinite; }');
    expect(rules).toContain('.mq.right { animation-direction: reverse; }');
    expect(rules).not.toMatch(/animation-play-state/);
    expect(rules).toMatch(/\.mq \.veil \{ display: none; \}\s*@media \(hover: hover\) \{\s*\.mq \.veil \{ display: flex;/); // hover の無い画面は、名前を重ねない
    const fn = /function buildFlow\(track\)[\s\S]*?\n  \}\n/.exec(js)![0];
    for (const attr of ["'aria-hidden', 'true'", "'tabindex', '-1'"]) expect(fn).toContain(`a.setAttribute(${attr});`);
  });
  it('列車ごとのページのボタン: 時刻表と予約はアプリ、運行情報はトップの運行情報', () => {
    expect(js).toContain("var acts = [['時刻表', '../?go=timetable'], ['運行情報', 'index.html#h-status']].concat(express ? [['アプリで予約', '../?go=reservation']] : []);");
    expect(read('public', 'official', 'index.html')).toContain('id="h-status"');
  });
  it('路線の順は、どこでも 神埼線→神埼高速線→埼千環状線→土浦線→高宮線', () => {
    expect(plain(site.LINES.map((l: { name: string }) => l.name))).toEqual(['神埼線', '神埼高速線', '埼千環状線', '土浦線', '高宮線']);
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

describe('トップの大きな画像', () => {
  const top = read('public', 'official', 'index.html');
  const hero = /<section class="hero"[\s\S]*?<\/section>/.exec(top)![0];
  const slides = [...hero.matchAll(/<li class="slide"[^>]*><a href="([^"]+)"><img src="img\/([^"]+)" alt="([^"]+)" width="(\d+)" height="(\d+)"><\/a><\/li>/g)];
  const caps = [...hero.matchAll(/<div class="cap[^"]*"><h1>([^<]+)<\/h1><\/div>/g)];

  it('写真3枚: 神埼線・特急めぐり・特急すみかぜ。押すと、それぞれの紹介へ。期限のある告知は、ここに置かない', () => {
    expect(slides.map((m) => [m[2], m[1]])).toEqual([
      ['kanzaki-line.jpg', 'lines.html#line-Y'],
      ['meguri.jpg', 'train.html?t=meguri'],
      ['sumikaze-photo.jpg', 'train.html?t=sumikaze'],
    ]);
    expect(hero).not.toContain('data-until');
  });
  it('期限のある画像は、見出しと一緒に外す。点と切り替えを作る前に外す', () => {
    const run = (now: string) => {
      const item = (name: string, limit: string | null, gone: string[]) => ({ name, getAttribute: () => limit, remove: () => gone.push(name) });
      const gone: string[] = [];
      const s = [item('告知', '2027-01-02T00:00:00+09:00', gone), item('神埼線', null, gone)];
      const c = [item('告知の見出し', null, gone), item('神埼線の見出し', null, gone)];
      site.dropExpired(s, c, Date.parse(now));
      return { slides: s.map((x) => x.name), caps: c.map((x) => x.name), gone };
    };
    expect(run('2027-01-01T23:59:59+09:00')).toEqual({ slides: ['告知', '神埼線'], caps: ['告知の見出し', '神埼線の見出し'], gone: [] });
    expect(run('2027-01-02T00:00:00+09:00')).toEqual({ slides: ['神埼線'], caps: ['神埼線の見出し'], gone: ['告知', '告知の見出し'] });
    const fn = /function setupSlides\(\)[\s\S]*?\n  \}\n/.exec(js)![0];
    expect(fn.indexOf('dropExpired(slides, caps, Date.now());')).toBeGreaterThan(0);
    expect(fn.indexOf('dropExpired(')).toBeLessThan(fn.indexOf('var n = slides.length;'));
  });
  it('見出しは、画像と同じ順。ボタンは時刻表と予約', () => {
    expect(caps.map((m) => m[1])).toEqual(['東京から大宮をまわって横浜へ。', '東京から日立へ。', '大宮から高根沢へ。']);
    expect(hero.match(/<div class="cap on">/g)).toHaveLength(1);
    expect(hero).toContain('<div class="btns"><a href="../?go=timetable">時刻表</a><a href="../?go=reservation">特急を予約する</a></div>');
  });
  it('写真は横いっぱいで下揃え。ぼかしの下敷きは無い。見出しは写真の下', () => {
    expect(css).toMatch(/\.view \{[^}]*overflow: hidden; aspect-ratio: 4 \/ 3; max-height: 560px;/);
    expect(css).toContain('  .view { aspect-ratio: 16 / 9; max-height: max(640px, 40vw); }');
    expect(css).toContain('.slide img { object-fit: cover; object-position: 50% 100%; }');
    expect(css).not.toMatch(/\.hero-cap[^{]*\{[^}]*position: absolute/);
    expect(hero).not.toContain('class="bg"');
  });
  it('先頭車と足回りは、どの幅でも欠けない(下揃えなので、切れるのは上だけ)', () => {
    // 写真の元の大きさと、先頭車の上端(元の画素)
    const photos = [['kanzaki-line.jpg', 1195, 896, 440], ['meguri.jpg', 1195, 896, 560], ['sumikaze-photo.jpg', 1344, 756, 295]] as const;
    for (const w of [375, 768, 950, 1440, 2000, 2560]) {
      const h = w < 768 ? Math.min((w * 3) / 4, 560) : Math.min((w * 9) / 16, Math.max(640, w * 0.4));
      for (const [name, pw, ph, front] of photos) {
        const scale = Math.max(w / pw, h / ph);
        expect(ph - h / scale, `${name} ${w}px`).toBeLessThanOrEqual(front);
      }
    }
  });
  it('バナーと写真の枠: 絵の文字と車両が切れない比率', () => {
    expect(css).toContain('.ban img { width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; }');
    expect(css).toContain('.tc img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }');
    expect(css).toMatch(/\.ride > img \{[^}]*height: auto; aspect-ratio: 4 \/ 3;/);
    expect(css).toContain('.thumbs img[src="img/meguri.jpg"] { object-position: 50% 90%; }');
  });
  it('位置: 回り込む画像は動かさずに置き直す。4枚で、いまの画像・左右の隣・右の外側', () => {
    expect([0, 1, 2, 3].map((i) => site.slideOffset(i, 0, 4))).toEqual([0, 1, 2, -1]);
    expect([0, 1, 2, 3].map((i) => site.slideOffset(i, 3, 4))).toEqual([1, 2, -1, 0]);
    expect(js).toContain("Math.abs(d - slideOffset(i, prev, n)) > 1");
  });
  it('自動で切り替える。止まる: マウスを載せる・指を置く・キーボード操作・別のタブ。切り替えは数秒ごと', () => {
    expect(js).toContain('var SLIDE_MS = 5000;');
    for (const reason of ["hold('hover'", "hold('touch'", "hold('focus'", "hold('hidden'"]) expect(js).toContain(reason);
    expect(js).toContain("e.target.matches(':focus-visible')");
    expect(js).not.toMatch(/setInterval/);
  });
  it('指・マウスのドラッグで切り替える。縦のスクロールは奪わない。なぞったあとは、リンクに飛ばない。選択・持ち上げをしない', () => {
    const fn = /function setupSlides\(\)[\s\S]*?\n  \}\n/.exec(js)![0];
    for (const ev of ["'pointerdown'", "'pointermove'", "'pointerup'", "'pointercancel'", "'dragstart'"]) expect(fn).toContain(ev);
    expect(fn).toContain("show(cur + (!cancelled && (far || fast) ? (d.dx < 0 ? 1 : -1) : 0));"); // 左へなぞると次、右へなぞると前。足りなければ戻る
    expect(fn).toContain("Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)"); // 縦の動きは手放す
    expect(fn).toMatch(/addEventListener\('click', function \(e\) \{\s*if \(!suppress\) return;\s*e\.preventDefault\(\);[\s\S]*?\}, true\);/);
    expect(fn).toContain("holds.drag = true;");
    expect(fn).not.toMatch(/prefers-reduced-motion/); // 「動きを減らす」でも動く
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toMatch(/\.view \{ touch-action: pan-y; user-select: none;/);
    expect(rules).toMatch(/\.view a, \.view img \{ -webkit-user-drag: none;/);
  });
  it('左右のボタンと、今どれかの印(四角)。動かない環境では、ボタンを出さず1枚目だけ見える', () => {
    expect(hero).toContain('<div class="pager" hidden>');
    expect(hero).toContain('data-step="-1" aria-label="前の画像"');
    expect(hero).toContain('data-step="1" aria-label="次の画像"');
    expect(css).toMatch(/\.slide:first-child \{ transform: none; \}/);
    expect(css).toMatch(/\.dots button::before \{[^}]*width: 10px; height: 10px;/);
  });
});

describe('同じページの中の移動', () => {
  // site.js を、偽の画面で動かして、押したときに何をするかを見る
  const press = (href: string, { reduce = false, button = 0, target = '', hash = '' } = {}) => {
    const done: string[] = [];
    let onClick: (e: unknown) => void = () => {};
    const section = {
      hasAttribute: () => false,
      setAttribute: (k: string, v: string) => done.push(`${k}=${v}`),
      scrollIntoView: (o?: { behavior: string }) => done.push(`scroll ${o?.behavior}`),
      focus: () => done.push('focus'),
    };
    const link = { getAttribute: (k: string) => (k === 'href' ? href : target || null) };
    const page = {
      window: { matchMedia: () => ({ matches: reduce }) } as Record<string, unknown>,
      document: {
        getElementById: (id: string) => (id === 'stations' ? section : null),
        querySelectorAll: () => [],
        addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'click') onClick = fn; },
      },
      location: { href: `https://example.test/official/lines.html${hash}`, origin: 'https://example.test', pathname: '/official/lines.html', search: '', hash },
      history: { pushState: (_s: unknown, _t: string, url: string) => done.push(`push ${url}`) },
      URL,
    };
    vm.createContext(page);
    vm.runInContext(js, page);
    onClick({ button, target: { closest: () => link }, preventDefault: () => done.push('stop') });
    return done;
  };

  it('同じページの #… は、滑らかに送る(住所の # も変え、次の Tab は移った先から)', () => {
    const smooth = ['stop', 'push #stations', 'scroll smooth', 'tabindex=-1', 'focus'];
    expect(press('lines.html#stations')).toEqual(smooth);
    expect(press('#stations')).toEqual(smooth);
    expect(press('#stations', { hash: '#stations' })).toEqual(smooth.filter((x) => !x.startsWith('push'))); // 同じ場所を押し直しても、履歴は増やさない
  });
  it('端末の「動きを減らす」の設定でも、滑らかに送る', () => {
    expect(press('#stations', { reduce: true })).toContain('scroll smooth');
  });
  it('端末の「動きを減らす」の設定では、何も変えない(流れる写真・大きな画像・ページ内の移動は、設定に関係なく動く)', () => {
    expect(css).not.toMatch(/prefers-reduced-motion/);
    expect(js).not.toMatch(/prefers-reduced-motion/);
  });
  it('ほかのページ・行き先が無い・新しいタブ・左以外のボタンは、ブラウザに任せる', () => {
    expect(press('trains.html#stations')).toEqual([]);
    expect(press('lines.html')).toEqual([]);
    expect(press('#nothing')).toEqual([]);
    expect(press('#stations', { target: '_blank' })).toEqual([]);
    expect(press('#stations', { button: 1 })).toEqual([]);
  });
  it('読み込み時の移動は、一瞬のまま(CSS の scroll-behavior を使わず、scrollToHash は指定なしで移る)', () => {
    expect(css).not.toMatch(/scroll-behavior/);
    expect(js).toContain('if (target) target.scrollIntoView();');
  });
});

describe('神埼線アプリの紹介ページ', () => {
  const page = read('public', 'official', 'app.html');
  const srcsOf = (html: string) => [...html.matchAll(/src="img\/([^"]+)"/g)].map((m) => m[1]);

  it('紹介ページ: 最初の画面 → アプリとは → 機能 → N-POINT → 開く。「神埼線アプリを開く」は最初と最後', () => {
    expect(page).toContain('<h1>次の電車も、<br>走っている位置も。</h1>');
    expect([...page.matchAll(/<p class="eyebrow">([^<]+)<\/p>\s*<h2>([^<]+)<\/h2>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['ABOUT', '神埼線アプリとは'],
      ['FEATURES', '安心して移動できる機能'],
      ['N-POINT', 'ためて、使える。'],
      ['START', 'いますぐ開く'],
    ]);
    const buttons = [...page.matchAll(/<a class="btn" href="\.\.\/">神埼線アプリを開く<\/a>/g)];
    expect(buttons).toHaveLength(2);
    expect(buttons[0].index).toBeLessThan(page.indexOf('ABOUT'));
    expect(buttons[1].index).toBeGreaterThan(page.indexOf('START'));
  });
  it('紹介ページの機能: 大きく見せるのはホーム。下に6つ(印・見出し・説明・画面)', () => {
    expect(page).toMatch(/<div class="big">\s*<div class="crop"><img class="shot" src="img\/app-home\.jpg"/);
    const six = [...page.matchAll(/<div class="crop(?: whole)?"><img class="shot" src="img\/([^"]+)" alt="" width="\d+" height="\d+"><\/div><p class="tag">([^<]+)<\/p><h3>([^<]+)<\/h3>/g)];
    expect(six.map((m) => [m[3], m[2], m[1]])).toEqual([
      ['列車走行位置', '#調べる', 'app-location.jpg'],
      ['時刻表', '#調べる', 'app-timetable.jpg'],
      ['経路検索', '#調べる', 'app-search.jpg'],
      ['特急券の予約', '#乗る', 'app-reserve.jpg'],
      ['路線図', '#調べる', 'app-map.jpg'],
      ['イベント', '#楽しむ', 'app-event.jpg'],
    ]);
  });
  it('紹介ページの写真は、同じ物を2か所に使わない(トップのアプリの欄のほかは)', () => {
    const main = /<main[\s\S]*<\/main>/.exec(page)![0];
    const used = srcsOf(main);
    expect(used).toHaveLength(9); // 最初の画面1・大きな機能1・6つ・QR
    expect(new Set(used).size).toBe(used.length);
    const others = new Set(PAGES.filter((p) => !['app.html', 'index.html', 'ride.html'].includes(p)).flatMap((p) => srcsOf(read('public', 'official', p))));
    for (const src of used) expect(others.has(src), src).toBe(false);
  });
  it('紹介ページ: 写真の枠の高さは決め打ち。画面の外の場所を読みに行かない(アイコンは相対の場所)', () => {
    expect(css).toMatch(/\.appintro \.crop \{[^}]*height: 280px; overflow: hidden;/);
    expect(css).toContain('.appintro .grid .crop { height: 220px; }');
    expect(css).toContain('.appintro .ahero .phone { width: 240px; margin: 0 auto; height: 380px; overflow: hidden; }');
    expect(page).not.toMatch(/src="https?:/);
    expect(page.match(/src="\.\.\/icon\.png"/g)).toHaveLength(2);
    expect(page).not.toMatch(/class="map["\s]/); // .map は路線図の枠の名前
  });
  it('QR は、公開しているアプリの場所。出すのは広い画面だけ', () => {
    const svg = read('public', 'official', 'img', 'app-qr.svg');
    const size = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)![1]);
    const dots = [...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)];
    const scale = 4;
    const r = raster(size * scale, size * scale);
    for (const [, x, y] of dots) r.fill(Number(x) * scale, Number(y) * scale, scale, scale);
    expect(readQr(r)).toBe('https://nagaimo178.github.io/Nizaki-Railway/');
    expect(page).toContain('<img class="qr" src="img/app-qr.svg" alt="神埼線アプリのQRコード"');
    expect(css).toContain('.appintro .get .qr { width: 140px; margin: 24px auto 0; display: none; }');
    expect(css).toMatch(/@media \(min-width: 768px\) \{[\s\S]*\.appintro \.get \.qr \{ display: block; \}/);
  });
});

describe('トップの期限のある物・重要なお知らせ・運行情報の帯・検索向け', () => {
  const top = read('public', 'official', 'index.html');
  const UNTIL = '2027-01-02T00:00:00+09:00';
  // index.html の data-until / data-from の付いたリンクと項目を、偽の画面の物にして動かす
  const after = (now: string) => {
    const nodes = [...top.matchAll(/<(li|a)\b([^>]*\bdata-(?:until|from)="[^"]+"[^>]*)>(?:<a href="([^"]+)")?/g)].map((m) => {
      const attrs = m[2];
      const get = (k: string) => new RegExp(`${k}="([^"]+)"`).exec(attrs)?.[1] ?? null;
      const n = { href: get('href') ?? m[3], hidden: / hidden$/.test(attrs), gone: false, getAttribute: get, remove: () => { n.gone = true; } };
      return n;
    });
    site.applyPeriod(nodes, Date.parse(now));
    return nodes.filter((n) => !n.gone && !n.hidden).map((n) => n.href);
  };
  it('元日が終わるまでは告知を出し、1月2日 0:00 からは外して、代わりのカードを出す', () => {
    expect(after('2027-01-01T23:59:59+09:00')).toEqual(['rally.html', '../?go=hinode', 'rally.html', '../?go=hinode', 'rally.html']);
    expect(after(UNTIL)).toEqual(['../', 'train.html?t=sumikaze']);
    expect(new Set([...top.matchAll(/data-(?:until|from)="([^"]+)"/g)].map((m) => m[1]))).toEqual(new Set([UNTIL]));
    expect(css).toContain('.cards a[hidden] { display: none; }');
  });
  it('重要なお知らせは、中身がある時だけ欄ごと出る。いまは出さない', () => {
    expect(site.IMPORTANT).toEqual([]);
    expect(top).toContain('<div class="imp" id="important" hidden><b>重要なお知らせ</b></div>');
    const box = { hidden: false };
    site.renderImportant(box, [{ date: '2027.01.01', text: 'x', until: UNTIL }], Date.parse(UNTIL));
    expect(box.hidden).toBe(true);
    expect(css).toContain('.imp[hidden] { display: none; }');
  });
  it('運行情報の帯: 平常・乱れ(路線名を並べる)・取得できない', () => {
    const of = (states: string[], note = '') => plain(site.summaryOf(states, note));
    expect(of(['ok', 'ok', 'ok', 'ok', 'ok'])).toEqual({ state: 'ok', text: '全線平常どおり運転しています' });
    expect(of(['warn', 'ok', 'ok', 'ok', 'ok'])).toEqual({ state: 'warn', text: '神埼線 遅延・一部運休' });
    expect(of(['warn', 'ok', 'ok', 'stop', 'ok'])).toEqual({ state: 'stop', text: '神埼線 遅延・一部運休、土浦線 運転見合わせ' });
    const unknown = ['unknown', 'unknown', 'unknown', 'unknown', 'unknown'];
    expect(of(unknown)).toEqual({ state: 'unknown', text: '読み込んでいます' });
    expect(of(unknown, '運行情報を取得できませんでした')).toEqual({ state: 'unknown', text: '運行情報を取得できませんでした' });
    expect(top).toContain('aria-expanded="false" aria-controls="status-detail">詳しく</button>');
  });
  it('検索向け: 題名・canonical・og:site_name・構造化データ(架空の鉄道会社と分かる説明)', () => {
    const base = 'https://nagaimo178.github.io/Nizaki-Railway/official/';
    expect(top).toContain('<title>神埼鉄道グループ 公式サイト</title>');
    expect(top).toContain(`<link rel="canonical" href="${base}">`);
    expect(top).toContain('<meta property="og:site_name" content="神埼鉄道グループ 公式サイト">');
    const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(top)![1])['@graph'];
    expect(graph.map((g: { '@type': string; url: string }) => [g['@type'], g.url])).toEqual([['Organization', base], ['WebSite', base]]);
    for (const g of graph) expect(g.description).toContain('架空の鉄道会社');
  });
});

describe('スタンプラリーのページ', () => {
  const html = read('public', 'official', 'rally.html');
  const main = /<main[\s\S]*<\/main>/.exec(html)![0];
  const text = (v: string) => v.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const events = read('src', 'components', 'EventsTab.tsx');

  it('上に画像、「神埼公式企画」、題名。画像の題名は、アプリのバナーと同じ', () => {
    expect(main.indexOf('banner-stamp-rally.webp')).toBeLessThan(main.indexOf('class="kicker"'));
    expect(main.indexOf('class="kicker"')).toBeLessThan(main.indexOf('<h1>'));
    expect(main).toContain('<p class="kicker">神埼公式企画</p>');
    expect(main).toContain('<h1>デジタルスタンプラリー 東の都の雅石 〜坂東平野 判じ物絵図〜</h1>');
    expect(read('src', 'components', 'DigitalStampRallyBanner.tsx')).toContain('alt="神埼公式企画 デジタルスタンプラリー 東の都の雅石 〜坂東平野 判じ物絵図〜"');
    expect(main).toContain('alt="神埼公式企画 デジタルスタンプラリー 東の都の雅石 〜坂東平野 判じ物絵図〜"');
  });
  it('中身の文章は、アプリ(EventsTab.tsx・FooterNav.tsx)に書いてあるものだけ', () => {
    const app = text(events);
    const sentence = (v: string) => text(v);
    expect(app).toContain(sentence('神埼鉄道ミステリートレイン 〜斬丸と三つの雅石〜'));
    expect(main).toContain('<h2 id="h-event">神埼鉄道ミステリートレイン 〜斬丸と三つの雅石〜</h2>');
    // 説明: アプリの説明文の前半(「黒電話の着信から始まる本格和風ミステリー。怪盗に奪われた3つの雅石を集め」)
    expect(events).toContain('黒電話の着信から始まる本格和風ミステリー。怪盗に奪われた3つの雅石を集め');
    expect(main).toContain('<p>黒電話の着信から始まる本格和風ミステリー。怪盗に奪われた3つの雅石を集めます。</p>');
    // 構成・難易度・特典
    expect(events).toContain('二段階構成');
    expect(events).toContain('difficulty={4}');
    expect(events).toContain("items={['特典: S級探偵認定証 ＆ LINE限定コード']}");
    expect(main).toContain('<tr><th scope="row">構成</th><td>二段階構成</td></tr>');
    expect(main).toContain('<tr><th scope="row">難易度</th><td>★★★★☆</td></tr>');
    expect(main).toContain('<tr><th scope="row">特典</th><td>S級探偵認定証 ＆ LINE限定コード</td></tr>');
    // 参加方法: アプリの画面名どおり(下のメニュー「イベント」・見出し「参加可能イベント」・ボタン「捜査を開始する」・ログインの案内)
    expect(read('src', 'components', 'FooterNav.tsx')).toContain("label: 'イベント'");
    expect(events).toContain("'参加可能イベント'");
    expect(events).toContain("'捜査を開始する'");
    expect(events).toContain('NIZAKI IDログインが必要です');
    expect(main).toContain('神埼線アプリの「イベント」を開き、「参加可能イベント」の「神埼鉄道ミステリートレイン 〜斬丸と三つの雅石〜」で「捜査を開始する」を押します。NIZAKI IDログインが必要です');
  });
  it('書かない: 謎の答え・アジト・どの駅かが分かる内容、開催期間・賞品・参加条件', () => {
    for (const name of new Set(stationNames)) expect(main, name).not.toContain(name);
    expect(main).not.toMatch(/アジト|三角|幾何|暗号|開催期間|期間|賞品|応募|抽選|締切|参加条件|無料|有料/);
  });
  it('アプリのトップと、公式サイトのトップへ戻れる', () => {
    expect(main).toContain('<a href="../">神埼線アプリを開く</a>');
    expect(main).toContain('<a href="index.html">トップへ戻る</a>');
  });
});

describe('運行情報', () => {
  const now = Date.parse('2026-12-06T09:00:00+09:00');
  const keys = (code: string) => site.LINES.find((l: { code: string }) => l.code === code).keys;
  it('路線の印: Y=kanzaki・NI=kanzaki_kosoku・SC=saichi(saichi_loop も)・TC=tsuchiura・TK=takamiya', () => {
    expect(plain(site.LINES.map((l: { code: string; keys: string[] }) => [l.code, l.keys]))).toEqual([
      ['Y', ['kanzaki']], ['NI', ['kanzaki_kosoku']], ['SC', ['saichi', 'saichi_loop']], ['TC', ['tsuchiura']], ['TK', ['takamiya']],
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
  it('種別と停車: 縦書きの見出しは、英字(Nライナーの N)だけを立てて積む。ほかの種別名は変わらない', () => {
    expect(plain(site.splitLatin('特急Nライナー'))).toEqual([{ t: '特急', latin: false }, { t: 'N', latin: true }, { t: 'ライナー', latin: false }]);
    const names: string[] = [...new Set(Object.keys(masters).flatMap((c) => site.stopPattern(masters[c], trains[c]).map((p: { type: string }) => p.type)))];
    for (const n of names) {
      const parts = plain(site.splitLatin(n)) as { t: string; latin: boolean }[];
      expect(parts.map((x) => x.t).join(''), n).toBe(n);
      expect(parts.some((x) => x.latin), n).toBe(n === '特急Nライナー');
    }
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).toMatch(/\.stop-table thead th \.latin \{ text-orientation: upright; \}/);
    expect(rules).toMatch(/\.stop-table thead th > span \{[^}]*writing-mode: vertical-rl;[^}]*white-space: nowrap;/);
  });
  it('種別と停車: 見出しは、色の棒を上にそろえ、高さは固定(どの表も同じ)。いちばん長い名前が入る', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const head = /\.stop-table thead th \{([^}]*)\}/.exec(rules)![1];
    expect(head).toMatch(/vertical-align: top;/);
    const em = Number(/(?:^|[ ;])height: ([\d.]+)em;/.exec(head)![1]);
    const longest = Math.max(...Object.keys(masters).flatMap((c) => site.stopPattern(masters[c], trains[c]).map((p: { type: string }) => p.type.length)));
    // 縦書きは、1字が 11px(font-size) + 字間 .06em。棒と余白で 16px。見出しの固定の高さに入ること
    expect((em * 11) >= longest * 11 * 1.06 + 16 + 8).toBe(true);
  });
  it('種別と停車: 広い画面では、駅一覧と同じ2列(.two を使い回す)。路線の並びも同じ。狭い画面は1列のまま', () => {
    const trainsPage = read('public', 'official', 'trains.html');
    const linesPage = read('public', 'official', 'lines.html');
    expect(trainsPage).toContain('<div class="two" id="stop-tables"></div>');
    expect(linesPage).toContain('<div class="two" id="stationlists"></div>');
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const wide = rules.slice(rules.indexOf('@media (min-width: 768px)'));
    expect(wide).toMatch(/\.two \{ display: grid; grid-template-columns: 1fr 1fr; gap: 0 40px; align-items: start; \}/);
    expect(rules.slice(0, rules.indexOf('@media (min-width: 768px)'))).not.toMatch(/\.two \{/); // 狭い画面は1列
    expect(wide).toMatch(/\.stop-line \{ max-width: none; margin: 0; \}/); // 2列の枠の幅いっぱい(中央寄せで細くしない)
    // 路線の並び: どちらも、路線を同じ順(LINES)で出す。左右の並びは、grid が決める
    expect(js.match(/LINES\.filter\(function \(l\) \{ return masters\[l\.code\]; \}\)/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it('種別と停車: 2列の1路線の幅(768px で約340px)でも、種別の列が6つで、いちばん長い駅名が1行で入る', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const col = Number(/@media \(min-width: 768px\)[\s\S]*\.stop-table thead th \{ width: (\d+)px; \}/.exec(rules)![1]);
    const most = Math.max(...Object.keys(masters).map((c) => site.stopPattern(masters[c], trains[c]).length));
    const longest = Math.max(...Object.values<{ stations: [string, number][] }>(masters).flatMap((m) => m.stations.map((x) => [...x[0].replace(/（.*?）/g, '')].length)));
    const cell = (768 - 32 - 40) / 2; // 768px の1路線の幅(左右の余白 16px ずつ・間 40px)
    expect(most).toBe(6);
    expect(longest).toBe(9);
    expect(cell - most * col).toBeGreaterThanOrEqual(longest * 14 + 4); // 駅名は 14px(広い画面)
  });
  it('種別と停車: 表の下の注は、ダイヤのデータどおり(通勤特快・特別快速の東京直通)。注があるのは埼千環状線と土浦線だけ', () => {
    expect(Object.keys(site.STOP_NOTES).sort()).toEqual(['SC', 'TC']);
    const through = (c: string) => {
      const m = masters[c];
      const rows = trains[c].filter((r: unknown[]) => /(通勤特快|特別快速)\(東京直通\)$/.test(m.types[r[1] as number][0]));
      const ends = new Set(rows.map((r: unknown[]) => `${r[8]}→${r[7]}`));
      return { rows, ends: [...ends].sort() };
    };
    const sc = through('SC');
    const tc = through('TC');
    // 埼千環状線の内は、東京〜松戸。土浦線へ直通して、土浦線では松戸〜茨城空港(つなげると 東京〜茨城空港)
    const stNames = (c: string, rows: unknown[][]) => rows.flatMap((r) => { const f = r[5] as number[]; return [masters[c].stations[f[0]][0], masters[c].stations[f[f.length - 3]][0]]; });
    expect(new Set(stNames('SC', sc.rows)).has('東京')).toBe(true);
    expect(new Set(stNames('SC', sc.rows)).has('松戸')).toBe(true);
    expect(new Set(stNames('TC', tc.rows))).toEqual(new Set(['松戸', '茨城空港']));
    // 直通する種別名は、通勤特快と特別快速の2つだけ。土浦線の「特別快速」(括弧なし)は、直通ではない別の列車
    const raw = (c: string) => [...new Set<string>(masters[c].types.map((t: string[]) => t[0]))].filter((n) => /東京直通/.test(n)).map((n) => n.replace(/^[A-Z]+-/, '')).sort();
    expect(raw('SC').map((n) => n.replace(/\(東京直通\).*/, ''))).toEqual(['特別快速', '通勤特快']);
    expect(raw('TC').map((n) => n.replace(/\(東京直通\).*/, ''))).toEqual(['特別快速', '通勤特快']);
    const tcPlain = trains.TC.filter((r: unknown[]) => masters.TC.types[r[1] as number][0] === '特別快速');
    expect(tcPlain.length).toBeGreaterThan(0);
    // 土浦線の通勤特快は全部が直通。土浦線の特別快速は、直通と、そうでないものが同じ列にまとまる
    const tcAllTsukin = trains.TC.filter((r: unknown[]) => displayOf(masters.TC.types[r[1] as number][0]) === '通勤特快');
    expect(tcAllTsukin.every((r: unknown[]) => /東京直通/.test(masters.TC.types[r[1] as number][0]))).toBe(true);
    // 注の文面: 区間はデータの端の駅名(東京・茨城空港)
    expect(site.STOP_NOTES.SC).toBe('通勤特快・特別快速は土浦線へ直通し、東京〜茨城空港を走ります');
    expect(site.STOP_NOTES.TC).toBe('通勤特快と、特別快速の一部は、東京から直通し、東京〜茨城空港を走ります');
    expect(masters.TC.stations.some((s: [string, number]) => s[0] === '茨城空港')).toBe(true);
    expect(masters.SC.stations.some((s: [string, number]) => s[0] === '東京')).toBe(true);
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

describe('特急すみかぜの写真: 「電車に乗る」の枠だけ CG風、ほかはすべて実写風', () => {
  it('トップの切り替えは実写風(1344×756)。「電車に乗る」の枠だけ、CG風(sumikaze.jpg・1195×896)のまま', () => {
    const top = read('public', 'official', 'index.html');
    expect(top).toContain('<img src="img/sumikaze-photo.jpg" alt="特急すみかぜ" width="1344" height="756">');
    expect(top).toMatch(/<div class="ride">\s*<img src="img\/sumikaze\.jpg" alt="" width="1195" height="896">/);
    expect(top.match(/img\/sumikaze\.jpg/g)).toHaveLength(1);
  });
  it('列車のページ・一覧・流れる写真(site.js の写真)は、実写風。写真を切り替える別の仕組みは、持たない', () => {
    expect(site.TRAINS.sumikaze.photo).toBe('img/sumikaze-photo.jpg');
    expect(site.TRAINS.sumikaze.homePhoto).toBeUndefined();
    for (const f of ['sumikaze.jpg', 'sumikaze-photo.jpg']) expect(fs.existsSync(path.join(root, 'public', 'official', 'img', f)), f).toBe(true);
  });
  it('トップの特急のカードも、16:9 の枠で切らない', () => {
    expect(css).toContain('.tc img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }');
  });
});
