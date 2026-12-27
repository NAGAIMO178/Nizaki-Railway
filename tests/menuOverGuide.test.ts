import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MenuDrawer } from '../src/components/MenuDrawer';
import { NoticeSheet } from '../src/components/NoticeSheet';
import { FeedbackSheet } from '../src/components/FeedbackSheet';
import { cardInFront, LaunchWelcome } from '../src/components/LaunchWelcome';

const read = (p: string) => readFileSync(p, 'utf8');
const noop = () => undefined;

describe('使い方の案内の途中で、画面を開いたとき', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('案内が見せている画面だけが開いているときに限って、カードを手前に出す', () => {
    expect(cardInFront('mileage', 'mypage')).toBe(true);
    expect(cardInFront('save', 'npoint')).toBe(true);
    expect(cardInFront('home', '')).toBe(false);
    expect(cardInFront('home', 'mypage')).toBe(false); // 利用者が開いたマイページ
    expect(cardInFront('mileage', 'npoint')).toBe(false);
    expect(cardInFront('mileage', '?')).toBe(false); // メニューなど
    expect(cardInFront('mileage', 'mypage,?')).toBe(false); // 案内のマイページの上に、利用者がさらに開いた
    expect(read('src/components/MyPageModal.tsx')).toContain("useBackClose(isOpen && !!currentUser, onClose, 'mypage');");
    expect(read('src/components/NPointModal.tsx')).toContain("useBackClose(isOpen, onClose, 'npoint');");
  });

  it('開いている画面の名前は、開いた順に並び、閉じると外れる', async () => {
    vi.stubGlobal('window', { history: { pushState: noop, go: noop }, addEventListener: noop });
    const { openLayer, closeLayer, layersKey } = await import('../src/utils/backClose');
    const a = openLayer(noop, 'mypage')!;
    const b = openLayer(noop)!;
    expect(layersKey()).toBe('mypage,?');
    openLayer(noop, 'inline'); // ページの中のパネルは、数えない
    expect(layersKey()).toBe('mypage,?');
    closeLayer(b);
    expect(layersKey()).toBe('mypage');
    closeLayer(a);
    expect(layersKey()).toBe('');
  });

  it('ページの中に出るだけのもの(列車位置のパネル・初日の出のページ)は、重なる画面に数えない', () => {
    expect(read('src/components/TrainLocationTab.tsx').match(/useBackClose\(.*'inline'\);/g)).toHaveLength(2);
    expect(read('src/components/HatsuhinodePage.tsx')).toContain("useBackClose(true, onBack, 'inline');");
  });

  it('ふだんのカードは、開く画面より下の重なりに置く', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-28T12:00:00+09:00'));
    const html = renderToStaticMarkup(
      createElement(LaunchWelcome, { cloudOn: false, ready: true, error: false, claimedEvents: undefined, isLoggedIn: false, onClaim: async () => null, onStep: noop, onLogin: noop, loginOpen: false, replayKey: 0 }),
    );
    expect(html).toContain('NIZAKI 2.0 へようこそ');
    expect(html).toContain('z-[44]');
    expect(html).not.toContain('z-[90]');
  });

  it('メニュー・通知・ご意見は、ふわっと出さず、後ろを同じ濃さでぼかす', () => {
    const screens = [
      createElement(MenuDrawer, { isOpen: true, onClose: noop, isLoggedIn: false, currentUser: null, onOpenSettings: noop, onOpenMyPage: noop, onOpenNPoint: noop, onOpenRouteMap: noop, onOpenLogin: noop }),
      createElement(NoticeSheet, { isOpen: true, notices: [], onClose: noop }),
      createElement(FeedbackSheet, { isOpen: true, onClose: noop, defaultScreen: '時刻表', currentScreenLabel: '時刻表', loggedIn: false }),
    ];
    for (const s of screens) {
      const html = renderToStaticMarkup(s);
      expect(html).not.toContain('animate-fadeIn');
      expect(html).toContain('bg-slate-900/40 backdrop-blur-xs');
    }
  });

  it('案内のカードに合わせて縮める指定は、メニューに当たらない', () => {
    const rules = read('src/index.css')
      .split('\n')
      .filter((l) => l.startsWith('body[data-welcome-tour]'));
    expect(rules).toHaveLength(2);
    for (const r of rules) expect(r).toContain('.fixed.inset-0.z-50:not([data-menu-drawer])');
    expect(read('src/components/LaunchWelcome.tsx')).toContain('if (!open || !front || loginOpen) return;');
  });
});
