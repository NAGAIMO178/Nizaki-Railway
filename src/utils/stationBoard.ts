// 駅名標(ホームの「今日の一駅」)に出すものを、路線の一覧とダイヤから作る。
import type { DynamicDeparture } from '../components/MyStationCard';
import { computeBoard, displayType, type BoardData } from './diaTimetable';

// 前後の駅(左=駅番号の小さい側)。始発・終点は片側だけ。埼千環状線は輪なので、両端がつながる
export const neighborsOf = <S extends { name: string }>(line: { code: string; stations: S[] }, name: string): { station: S; prev?: S; next?: S } => {
  const { stations } = line;
  const i = stations.findIndex((s) => s.name === name);
  const at = (k: number): S | undefined => (line.code === 'SC' ? stations[(k + stations.length) % stations.length] : stations[k]);
  return { station: stations[i], prev: at(i - 1), next: at(i + 1) };
};

const TYPE_RANK = ['特急', '通勤特快', '特別快速', '急行', '区間快速', '快速', '各停', '普通'];
const rankOf = (type: string): number => {
  const i = TYPE_RANK.findIndex((t) => type.startsWith(t));
  return i < 0 ? TYPE_RANK.length : i;
};

// その駅に停まる列車の種別(速い順)
export const stoppingTypes = (data: BoardData): string[] => {
  const found = new Set<string>();
  for (const line of data.lines) {
    for (const train of line.trains) {
      const stops = train[5];
      for (let i = 0; i < stops.length; i += 3) {
        if (stops[i] !== line.stationIdx) continue;
        found.add(displayType(line.master.types[train[1]]?.[0] ?? '各停'));
        break;
      }
    }
  }
  return [...found].sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b, 'ja'));
};

// 両方向を合わせた、次の発車。終電のあとは、翌日の始発から
export const nextDepartures = (data: BoardData, nowMs: number, count = 2): DynamicDeparture[] => {
  const all = new Map<string, DynamicDeparture>();
  for (const platform of [1, 2] as const) {
    let t = nowMs;
    let got = 0;
    // 発車案内(computeBoard)は90分先までなので、足りなければ、時刻を進めて続きを読む
    for (let i = 0; i < 4 && got < count; i++) {
      const board = computeBoard(data, platform, t, count - got);
      if (board.status === 'terminal') break;
      if (board.status === 'ended') {
        t += ((board.untilFirstSec ?? 0) - 1) * 1000;
        continue;
      }
      board.departures.forEach((d) => all.set(d.id, d));
      got += board.departures.length;
      t = board.departures[board.departures.length - 1].departureTimestamp + 31_000;
    }
  }
  return [...all.values()].sort((a, b) => a.departureTimestamp - b.departureTimestamp).slice(0, count);
};
