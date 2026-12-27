import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { keepGoOnReload, opensNewYear, reloadApp, startTabFromSearch, urlWithGo, urlWithoutGo } from '../src/utils/startTab';

const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

describe('公式サイトからの ?go=…', () => {
  it('時刻表と予約だけを開く。指定なし・知らない値は、ホームのまま', () => {
    expect(startTabFromSearch('?go=timetable')).toBe('timetable');
    expect(startTabFromSearch('?go=reservation')).toBe('reservation');
    for (const s of ['', '?go=', '?go=settings', '?go=Timetable', '?survey=abc']) expect(startTabFromSearch(s), s).toBeNull();
  });
  it('go だけを URL から外し、ほかの指定と # は残す', () => {
    expect(urlWithoutGo('https://example.test/app/?go=timetable')).toBe('https://example.test/app/');
    expect(urlWithoutGo('https://example.test/app/?preview=1&go=reservation&pc=1&nocount=1&survey=s1#x'))
      .toBe('https://example.test/app/?preview=1&pc=1&nocount=1&survey=s1#x');
    expect(urlWithoutGo('https://example.test/app/?preview=1')).toBeNull();
  });
  it('最初のタブに使い、公開日の案内を閉じたあとも、指定のタブに戻る', () => {
    const app = read('src', 'App.tsx');
    expect(app).toContain("useState<TabType>(startTab ?? 'home');");
    expect(app).toContain('if (startTabRef.current) setActiveTab(startTabRef.current);');
    expect(read('src', 'components', 'LaunchWelcome.tsx').match(/onClosed\?\.\(\);/g)).toHaveLength(2);
  });
});

describe('公式サイトの初日の出号の告知からの ?go=hinode', () => {
  const at = (iso: string) => Date.parse(iso);
  afterEach(() => {
    keepGoOnReload(null);
    vi.unstubAllGlobals();
  });

  it('元日の列車が出るまでは初日の出号の画面を開き、入口が消えたあとは、ふつうに開く', () => {
    expect(opensNewYear('?go=hinode', at('2026-12-19T12:00:00+09:00'))).toBe(true);
    expect(opensNewYear('?go=hinode', at('2027-01-01T05:48:00+09:00'))).toBe(true);
    expect(opensNewYear('?go=hinode', at('2027-01-01T05:49:00+09:00'))).toBe(false);
    for (const s of ['', '?go=', '?go=events', '?go=reservation', '?go=Hinode']) expect(opensNewYear(s, at('2026-12-21T12:00:00+09:00')), s).toBe(false);
    expect(startTabFromSearch('?go=hinode')).toBeNull();
    expect(urlWithoutGo('https://example.test/app/?go=hinode')).toBe('https://example.test/app/');
  });

  const fakeWindow = () => {
    const calls: string[] = [];
    vi.stubGlobal('window', {
      location: { href: 'https://example.test/app/?pc=1', reload: () => calls.push('reload') },
      history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => calls.push(url) },
    });
    return calls;
  };
  it('アプリの読み込み直しでは、行き先がある間だけ go を戻してから読み込む', () => {
    expect(urlWithGo('https://example.test/app/?pc=1', 'hinode')).toBe('https://example.test/app/?pc=1&go=hinode');
    const calls = fakeWindow();
    keepGoOnReload('hinode');
    reloadApp();
    expect(calls).toEqual(['https://example.test/app/?pc=1&go=hinode', 'reload']);
    calls.length = 0;
    keepGoOnReload(null);
    reloadApp();
    expect(calls).toEqual(['reload']);
  });

  it('アプリ: 画面の最初の状態に使う。更新・取り直しの読み込み直しは reloadApp を通す', () => {
    const app = read('src', 'App.tsx');
    expect(app).toContain("isLaunched() && opensNewYear(window.location.search, Date.now())");
    expect(app).toContain("(startNewYear ? 'events' : startTabFromSearch(window.location.search))");
    expect(app).toContain('useState(startNewYear); // 元日の臨時特急の予約');
    expect(app).toContain("keepGoOnReload(startNewYear && newYearPageOpen && (activeTab === 'events' || !isLaunchTourSeen()) ? 'hinode' : null);");
    for (const f of [['components', 'UpdatePrompt.tsx'], ['components', 'LazyBoundary.tsx'], ['utils', 'preloadReload.ts']]) {
      const code = read('src', ...f);
      expect(code, f[1]).toContain('reloadApp');
      expect(code, f[1]).not.toContain('location.reload()');
    }
    // 戻る操作は、初日の出号の画面が自分で受けて、イベントのタブへ
    expect(read('src', 'components', 'HatsuhinodePage.tsx')).toContain("useBackClose(true, onBack, 'inline');");
  });
});
