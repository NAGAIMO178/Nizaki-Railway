import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MenuDrawer } from '../src/components/MenuDrawer';
import { LaunchWelcome } from '../src/components/LaunchWelcome';

const read = (p: string) => readFileSync(p, 'utf8');
const noop = () => undefined;

describe('メニューと、使い方の案内', () => {
  afterEach(() => vi.useRealTimers());

  const menu = () =>
    renderToStaticMarkup(
      createElement(MenuDrawer, { isOpen: true, onClose: noop, isLoggedIn: false, currentUser: null, onOpenSettings: noop, onOpenMyPage: noop, onOpenNPoint: noop, onOpenRouteMap: noop, onOpenLogin: noop }),
    );
  const guide = (menuOpen: boolean) => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-28T12:00:00+09:00'));
    return renderToStaticMarkup(
      createElement(LaunchWelcome, { cloudOn: false, ready: true, error: false, claimedEvents: undefined, isLoggedIn: false, onClaim: async () => null, onStep: noop, onLogin: noop, loginOpen: false, replayKey: 0, menuOpen }),
    );
  };

  it('メニューは、ふわっと出さない。ぼかしは、はじめから付いている', () => {
    const html = menu();
    expect(html).not.toContain('animate-');
    expect(html).toContain('backdrop-blur-xs');
    expect(html).toContain('data-menu-drawer');
  });

  it('メニューを開いているあいだは、案内のカードを出さない。閉じると出る', () => {
    expect(guide(true)).toBe('');
    expect(guide(false)).toContain('NIZAKI 2.0 へようこそ');
  });

  it('案内のカードに合わせて縮める指定は、メニューに当たらない', () => {
    const rules = read('src/index.css')
      .split('\n')
      .filter((l) => l.startsWith('body[data-welcome-tour]'));
    expect(rules).toHaveLength(2);
    for (const r of rules) expect(r).toContain('.fixed.inset-0.z-50:not([data-menu-drawer])');
    expect(read('src/App.tsx')).toContain('menuOpen={isMenuOpen}');
    expect(read('src/components/LaunchWelcome.tsx')).toContain('if (!open || onBonusPage || loginOpen || menuOpen) return;');
  });
});
