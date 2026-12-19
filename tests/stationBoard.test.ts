// 駅名標(ホームの「今日の一駅」): 駅名のデータ・前後の駅・停まる種別・次の発車。ダイヤは public/data の実物を読む。
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/accountApi', () => ({ callGas: vi.fn(async () => ({ status: 'success' })) }));

import { LINES_DATA } from '../src/components/TrainLocationTab';
import { STATION_NAME_SETS } from '../src/data/stationNames';
import { KANZAKI_ALL_STATIONS_72 } from '../src/data/mysteryTrainData';
import { loadBoardData, normalizeStationName } from '../src/utils/diaTimetable';
import { neighborsOf, nextDepartures, stoppingTypes } from '../src/utils/stationBoard';

const names = [...new Set(LINES_DATA.flatMap((l) => l.stations.map((s) => normalizeStationName(s.name))))];
const lineOf = (code: string) => LINES_DATA.find((l) => l.code === code)!;
const around = (code: string, name: string) => {
  const n = neighborsOf(lineOf(code), lineOf(code).stations.find((s) => normalizeStationName(s.name) === name)!.name);
  return [n.prev?.name ?? null, n.station.code, n.next?.name ?? null];
};

describe('駅名のデータ', () => {
  it('全駅に、読み・英語・中国語・韓国語がそろっている(余りも無い)', () => {
    expect(Object.keys(STATION_NAME_SETS).sort()).toEqual([...names].sort());
    for (const [name, set] of Object.entries(STATION_NAME_SETS)) {
      expect(set.kana, name).toMatch(/^[ぁ-ゖー]+$/);
      expect(set.en, name).toMatch(/^[A-Za-z][A-Za-z -]*$/);
      expect(set.zh, name).toMatch(/^[\u4e00-\u9fff]+$/);
      expect(set.ko, name).toMatch(/^[가-힣 ]+$/);
    }
  });

  it('読みは、ミステリートレインの駅の読みと同じ。高宮線は、指定の読み', () => {
    for (const s of KANZAKI_ALL_STATIONS_72) {
      const set = STATION_NAME_SETS[normalizeStationName(s.name)];
      if (set) expect(set.kana, s.name).toBe(s.kana);
    }
    const tk = 'はぬき/かぞ/こが/やまた/しもつま/とばのえ/にいはり/とちぎけんそうごううんどうこうえん/ぐんませいさくしょ/うつのみや/きよはら/たかねざわ';
    expect(lineOf('TK').stations.slice(1).map((s) => STATION_NAME_SETS[s.name].kana).join('/')).toBe(tk);
  });
});

describe('前後の駅と駅番号', () => {
  it('左は番号の小さい側。始発・終点は片側だけ', () => {
    expect(around('TC', '茨城空港')).toEqual(['高浜', 'TC11', '鹿島旭']);
    expect(around('TC', '日立')).toEqual(['会瀬（おうせ）', 'TC22', null]);
    expect(around('Y', '東京')).toEqual([null, 'Y01', '浅草']);
  });

  it('埼千環状線は、輪でつながる前後の駅', () => {
    expect(around('SC', '東京')).toEqual(['新宿', 'SC01', '南千住']);
    expect(around('SC', '新宿')).toEqual(['池袋', 'SC20', '東京']);
  });
});

describe('停まる種別と、次の発車', () => {
  beforeAll(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterAll(() => vi.useRealTimers());
  const at = (h: number, m = 0) => new Date(2026, 11, 21, h, m).getTime();

  it('停まる列車の種別だけが、速い順に並ぶ', async () => {
    vi.setSystemTime(at(8));
    expect(stoppingTypes(await loadBoardData('高浜'))).toContain('各停');
    expect(stoppingTypes(await loadBoardData('高浜'))).not.toContain('特急めぐり');
    const tokyo = stoppingTypes(await loadBoardData('東京'));
    expect(tokyo[0].startsWith('特急')).toBe(true);
    expect(new Set(tokyo).size).toBe(tokyo.length);
  });

  it('全駅で、昼は2本。早い順で、これから出る列車', async () => {
    vi.setSystemTime(at(12));
    for (const name of names) {
      const data = await loadBoardData(name);
      const deps = nextDepartures(data, Date.now());
      expect(deps.length, name).toBe(2);
      expect(deps[0].departureTimestamp, name).toBeLessThanOrEqual(deps[1].departureTimestamp);
      expect(deps[0].departureTimestamp, name).toBeGreaterThanOrEqual(Date.now() - 30_000);
      expect(stoppingTypes(data).length, name).toBeGreaterThan(0);
    }
  });

  it('終電のあとは、翌日の始発から2本', async () => {
    for (const name of ['高浜', '日立', '栃木県総合運動公園']) {
      for (const now of [at(2), new Date(2026, 11, 21, 23, 59).getTime() + 3 * 3600 * 1000]) {
        vi.setSystemTime(now);
        const deps = nextDepartures(await loadBoardData(name), now);
        expect(deps.length, name).toBe(2);
        deps.forEach((d) => {
          expect(d.departureTimestamp, name).toBeGreaterThan(now);
          expect(new Date(d.departureTimestamp).getHours(), name).toBeLessThan(9);
        });
      }
    }
  });
});

describe('画面', () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf-8');

  it('駅名標は画像を使わない。押すと駅の詳細が開く', () => {
    expect(read('src/components/StationNameBoard.tsx')).not.toMatch(/<img|\.png|\.jpg|\.svg/);
    expect(read('src/components/DailyStationPage.tsx')).toContain('<StationNameSign station={station.name} lines={lines} onOpen={() => setDetailOpen(true)} />');
  });
});
