import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { startTabFromSearch, urlWithoutGo } from '../src/utils/startTab';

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
