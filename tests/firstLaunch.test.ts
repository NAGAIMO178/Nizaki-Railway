import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { FIRST_LAUNCH_KEY, finishFirstLaunch, hasUseRecord, needsFirstLaunch } from '../src/utils/firstLaunch';
import { FirstLaunchScreen } from '../src/components/FirstLaunchScreen';

const read = (p: string) => readFileSync(p, 'utf8');

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
};

// 起動や URL の指定だけで、端末にできる値
const AUTO = {
  nizaki_device_id: 'abc',
  nizaki_system_logs: '[]',
  nizaki_admin_disruptions: '[]',
  nizaki_admin_operation_forecasts: '[]',
  nizaki_delay_notified: '{}',
  'nizaki_monthly_survey_2026-12': 'none',
  nizaki_preview: '1',
  nizaki_pc_layout: '1',
  nizaki_no_count: '1',
  kanzaki_my_stations: JSON.stringify([{ id: 'kanzaki_Y01', name: '東京', code: 'Y01', lineName: '1. 神埼線' }]),
};

describe('初めて開いた端末かの判定', () => {
  it('何も無い端末と、自動でできた値だけの端末は、出す', () => {
    expect(needsFirstLaunch(store())).toBe(true);
    expect(hasUseRecord(store(AUTO))).toBe(false);
    expect(needsFirstLaunch(store(AUTO))).toBe(true);
  });

  it.each([
    ['kanzaki_current_user', '{}'],
    ['nizaki_v2_tour_seen', '1'],
    ['nizaki_device_owner', 'M1'],
    ['kanzaki_active_order', '{}'],
    ['kanzaki_used_coupons', '[]'],
    ['kanzaki_npoint_a_example.com_orders', '[]'],
    ['nizaki_cloud_cache_M1', '{}'],
    ['nizaki_event_x:a', '{}'],
    ['nizaki_route_query', '{}'],
    ['nizaki_notice_opened_at', '1'],
    ['nizaki_daily_station_opened', '2026-12-28'],
    ['nizaki_delay_notify_mode', 'off'],
    ['kanzaki_my_stations', '[{"name":"松戸"}]'],
    ['kanzaki_my_stations', '[{"name":"東京"},{"name":"松戸"}]'],
  ])('使った記録(%s)がある端末には、出さない', (key, value) => {
    const s = store({ ...AUTO, [key]: value });
    expect(needsFirstLaunch(s)).toBe(false);
    expect(s.getItem(FIRST_LAUNCH_KEY)).toBe('done');
  });

  it('選ばずに閉じたら、また出る。選んだあとは、出ない', () => {
    const s = store();
    expect(needsFirstLaunch(s)).toBe(true);
    s.setItem('nizaki_route_query', '{}'); // この画面のうしろで、何かが書かれても、変わらない
    expect(needsFirstLaunch(s)).toBe(true);
    finishFirstLaunch(s);
    expect(needsFirstLaunch(s)).toBe(false);
  });

  it('ログインしたあとに閉じた端末には、出さない', () => {
    const s = store();
    needsFirstLaunch(s);
    s.setItem('kanzaki_current_user', '{}');
    expect(needsFirstLaunch(s)).toBe(false);
  });

  it('端末に残せない環境では、出さない', () => {
    const broken = {
      ...store(),
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(needsFirstLaunch(broken)).toBe(false);
  });
});

describe('初めて開いたときの画面', () => {
  it('並びは、Google・メールアドレスで新規登録・ログイン・ログインせずに始める。説明の文は無い', () => {
    const html = renderToString(createElement(FirstLaunchScreen, { onStart: () => undefined, onGoogle: () => undefined, onEmail: () => undefined }));
    const texts = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(texts).toEqual(['メールアドレスで新規登録・ログイン', 'ログインせずに始める']);
    // Google の公式ボタンは、読み込んでから、いちばん上に出る(それまでは、高さだけ空ける)
    expect(html.indexOf('min-h-[40px]')).toBeGreaterThan(0);
    expect(html.indexOf('min-h-[40px]')).toBeLessThan(html.indexOf('メールアドレスで新規登録・ログイン'));
    expect(read('src/components/FirstLaunchScreen.tsx')).toContain('<GoogleSignInButton reserve text="continue_with"');
    expect(html).not.toContain('<p');
    expect(html).toContain('official/img/shamon.png');
  });

  it('この画面のあいだは、案内・毎月のアンケート・更新のお知らせを出さない。ログインの画面は、上に出す', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('{!firstLaunch && <LaunchWelcome');
    expect(app).toContain('{!firstLaunch && <MonthlySurveySheet />}');
    expect(app).toContain("firstLaunch ? 'relative z-[85]' : undefined");
    expect(read('src/components/UpdatePrompt.tsx')).toContain('if (info === null || firstLaunch) return null;');
    expect(app.indexOf('needsFirstLaunch()')).toBeLessThan(app.indexOf('localStorage.getItem'));
  });
});
