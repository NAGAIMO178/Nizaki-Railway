// Google アナリティクス(public/analytics.js)を読み込む条件と、送らないようにする場面。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(__dirname, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf-8');
const source = read('public', 'analytics.js');
const ID = 'G-Q131KRWSR8';
const PROD = 'https://nagaimo178.github.io/Nizaki-Railway/';

// ブラウザの代わり。読み込むたびに、新しい画面
const open = (href: string, store: Record<string, string> = {}) => {
  const listeners: Record<string, (() => void)[]> = {};
  const scripts: string[] = [];
  const listenersAtLoad: string[] = [];
  const location = new URL(href) as unknown as { href: string };
  const window: Record<string, unknown> = {
    location,
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] },
    addEventListener: (type: string, fn: () => void, capture?: boolean) => {
      if (capture === true) (listeners[type] ??= []).push(fn);
    },
    history: { pushState: (_s: unknown, _t: string, url?: string) => url && go(url), replaceState: (_s: unknown, _t: string, url?: string) => url && go(url) },
    document: {
      createElement: () => ({}),
      head: {
        appendChild: (s: { src: string }) => {
          scripts.push(s.src);
          listenersAtLoad.push(...Object.keys(listeners));
        },
      },
    },
  };
  const go = (url: string) => {
    window.location = new URL(url, (window.location as { href: string }).href);
  };
  vm.runInContext(source, vm.createContext({ window, URL, URLSearchParams }));
  const api = window.nizakiAnalytics as { track: (n: string) => void; pause: () => () => void };
  const sent = () => ((window.dataLayer as IArguments[] | undefined) ?? []).map((a) => Array.from(a));
  return {
    api,
    window,
    scripts,
    listenersAtLoad,
    store,
    sent,
    events: () => sent().filter((a) => a[0] === 'event'),
    off: () => window[`ga-disable-${ID}`] === true,
    // URL を変えて、ブラウザと同じ知らせを出す
    navigate: (url: string) => {
      go(url);
      listeners.popstate?.forEach((f) => f());
      listeners.hashchange?.forEach((f) => f());
    },
    history: () => window.history as { pushState: (s: unknown, t: string, url?: string) => void },
  };
};

describe('読み込む条件', () => {
  it('本番では読み込む。広告向けの機能は切り、user_id は付けない', () => {
    const p = open(PROD);
    expect(p.scripts).toEqual([`https://www.googletagmanager.com/gtag/js?id=${ID}`]);
    // js と config より前に set する(順番が逆だと、最初のページビューに効かない)
    expect(p.sent().map((a) => a[0])).toEqual(['set', 'js', 'config']);
    expect(p.sent()[0][1]).toEqual({ allow_google_signals: false, allow_ad_personalization_signals: false });
    expect(p.sent()[2][1]).toBe(ID);
    expect(source).not.toContain('user_id');
  });

  it.each(['http://localhost:5173/', 'http://127.0.0.1:4173/Nizaki-Railway/', 'https://example.github.io/Nizaki-Railway/'])('本番のホスト以外では、読み込まない: %s', (href) => {
    const p = open(href);
    p.api.track('login');
    expect(p.scripts).toEqual([]);
    expect(p.sent()).toEqual([]);
  });

  it.each(['#/t/AB-123.abcdefghijkl', '#/t/こわれた形', '#/T/AB-123.abcdefghijkl'])('QR乗車券のリンクでは、読み込まない: %s', (hash) => {
    const p = open(`${PROD}${hash}`);
    expect(p.scripts).toEqual([]);
    expect(p.sent()).toEqual([]);
  });

  it('?nocount=1 の端末は、読み込まない。覚えた印は、公式サイトでも効く。?nocount=0 で戻る', () => {
    const store: Record<string, string> = {};
    expect(open(`${PROD}?nocount=1`, store).scripts).toEqual([]);
    expect(store.nizaki_no_count).toBe('1');
    expect(open(`${PROD}official/index.html`, store).scripts).toEqual([]);
    expect(open(`${PROD}official/?nocount=0`, store).scripts).toHaveLength(1);
    expect(store.nizaki_no_count).toBeUndefined();
    expect(read('src', 'utils', 'accountApi.ts')).toContain("const NO_COUNT_KEY = 'nizaki_no_count';");
  });
});

describe('開いたあとに、止める場面', () => {
  it('URL が QR乗車券の形に変わったら、閉じるまで止める(戻っても、前の URL が伝わらないように)', () => {
    const p = open(PROD);
    // GA より先に、URL の変化を受け取る(capture で、読み込む前に登録)
    expect(p.listenersAtLoad.sort()).toEqual(['hashchange', 'popstate']);
    expect(p.off()).toBe(false);
    p.navigate('#/t/AB-123.abcdefghijkl');
    expect(p.off()).toBe(true);
    p.navigate(PROD);
    expect(p.off()).toBe(true);
    p.api.pause()();
    expect(p.off()).toBe(true);
    p.api.track('login');
    expect(p.events()).toEqual([]);
  });

  it('履歴の書き換え(pushState)で変わっても、止める', () => {
    const p = open(PROD);
    p.history().pushState(null, '', '#/t/AB-123.abcdefghijkl');
    expect(p.off()).toBe(true);
  });

  it('公式サイトのページ内の見出し(#stations など)では、止めない', () => {
    const p = open(`${PROD}official/lines.html`);
    p.navigate('#stations');
    p.navigate('#line-Y');
    expect(p.off()).toBe(false);
  });

  it('入力した内容がリンクに入る画面では、開いているあいだ止める(重なっても、すべて閉じたら戻る)', () => {
    const p = open(PROD);
    const a = p.api.pause();
    const b = p.api.pause();
    a();
    a();
    expect(p.off()).toBe(true);
    p.api.track('reservation_complete');
    expect(p.events()).toEqual([]);
    b();
    expect(p.off()).toBe(false);
    expect(read('src', 'components', 'FeedbackSheet.tsx')).toContain('useEffect(() => (isOpen ? pauseAnalytics() : undefined), [isOpen]);');
  });
});

describe('名前つきの記録', () => {
  it('決めた4つの名前だけを、何も付けずに送る', () => {
    const p = open(PROD);
    ['sign_up_start', 'sign_up', 'login', 'reservation_complete', 'other'].forEach((n) => p.api.track(n));
    expect(p.events()).toEqual([['event', 'sign_up_start'], ['event', 'sign_up'], ['event', 'login'], ['event', 'reservation_complete']]);
  });

  it('成功したところで呼ぶ', () => {
    const calls = (f: string) => read('src', 'components', f).match(/trackEvent\('[a-z_]+'\)/g);
    expect(calls('LoginModal.tsx')).toEqual(["trackEvent('login')", "trackEvent('sign_up_start')", "trackEvent('sign_up')"].sort((a, b) => read('src', 'components', 'LoginModal.tsx').indexOf(a) - read('src', 'components', 'LoginModal.tsx').indexOf(b)));
    expect(calls('ReservationTab.tsx')).toEqual(["trackEvent('reservation_complete')"]);
    expect(calls('HatsuhinodePage.tsx')).toEqual(["trackEvent('reservation_complete')"]);
  });
});

describe('入れるページ', () => {
  it('アプリと、公式サイトの全ページが、1回だけ読み込む。GTM は使わない', () => {
    expect(read('index.html').match(/<script[^>]*analytics\.js"><\/script>/g)).toHaveLength(1);
    for (const p of fs.readdirSync(path.join(root, 'public', 'official')).filter((f) => f.endsWith('.html'))) {
      expect(read('public', 'official', p).match(/<script src="\.\.\/analytics\.js"><\/script>/g), p).toHaveLength(1);
    }
    expect(source).not.toContain('gtm.js');
  });
});
