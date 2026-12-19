import React, { useEffect, useState } from 'react';
import { STATION_NAME_SETS } from '../data/stationNames';
import { getCachedBoardData, loadBoardData, normalizeStationName, type BoardData } from '../utils/diaTimetable';
import { neighborsOf, nextDepartures, stoppingTypes } from '../utils/stationBoard';
import { typeStyleOf } from '../utils/trainTypeStyle';
import { DestinationLabel } from './DestinationLabel';

export interface BoardSignLine {
  id: string;
  code: string;
  color: string;
  stations: { name: string; code: string }[];
}

interface SignProps {
  station: string; // 路線の一覧の駅名(読みのカッコ書きが付くことがある)
  lines: BoardSignLine[];
  onOpen: () => void;
}

const Neighbor: React.FC<{ station?: { name: string }; side: 'left' | 'right' }> = ({ station, side }) => {
  if (!station) return <span />;
  const name = normalizeStationName(station.name);
  return (
    <span className={`flex items-center gap-1 min-w-0 ${side === 'right' ? 'justify-end text-right' : 'text-left'}`}>
      {side === 'left' && <span aria-hidden="true" className="font-black">←</span>}
      <span className="min-w-0">
        <span className={`block font-black leading-tight ${name.length > 7 ? 'text-[11px]' : 'text-sm'}`}>{name}</span>
        <span className="block text-[10px] font-bold leading-tight text-[#6B6380]">{STATION_NAME_SETS[name]?.en}</span>
      </span>
      {side === 'right' && <span aria-hidden="true" className="font-black">→</span>}
    </span>
  );
};

// 駅名標(画像は使わず、アプリで描く)。押すと、駅の詳細が開く
export const StationNameSign: React.FC<SignProps> = ({ station, lines, onOpen }) => {
  const name = normalizeStationName(station);
  const names = STATION_NAME_SETS[name];
  // 長い駅名は、番号の箱のあいだに1行で収まる大きさにする(10.5rem = 画面の左右の余白と、箱の列)
  const fontSize = `min(2.75rem, calc((min(100vw, 28rem) - 10.5rem) / ${name.length}))`;
  const other = names && (
    <span className="flex flex-col items-center text-center text-xs font-bold leading-snug break-keep">
      <span lang="zh-Hans">{names.zh}</span>
      <span lang="ko">{names.ko}</span>
    </span>
  );
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-4 block w-full overflow-hidden rounded-2xl border border-[#E6E2EE] bg-white text-[#221C35] shadow-sm cursor-pointer active:scale-[0.99] transition-transform"
    >
      <span className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-1 bg-[#2E1A5E] px-3 py-6 text-white">
        <span />
        <span className="flex min-w-0 flex-col items-center gap-1 text-center">
          <span className="text-xs font-bold tracking-wide">{names?.kana}</span>
          <span className="font-black leading-tight whitespace-nowrap" style={{ fontSize }}>
            {name}
          </span>
          <span className="text-sm font-bold">{names?.en}</span>
        </span>
        <span className="flex flex-col gap-1">
          {lines.map((line) => (
            <span key={line.id} className="block rounded-lg border-[3px] bg-white py-1 text-center leading-none text-[#221C35]" style={{ borderColor: line.color }}>
              <span className="block text-[10px] font-black">{line.code}</span>
              <span className="block text-lg font-black">{neighborsOf<BoardSignLine['stations'][number]>(line, station).station.code.slice(line.code.length)}</span>
            </span>
          ))}
        </span>
      </span>

      {lines.map((line) => {
        const { prev, next } = neighborsOf(line, station);
        return (
          <span key={line.id} className="block">
            <span className="block h-2.5" style={{ backgroundColor: line.color }} aria-hidden="true" />
            <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 px-2.5 py-3">
              <Neighbor station={prev} side="left" />
              <span className="max-w-[8rem]">{lines.length === 1 && other}</span>
              <Neighbor station={next} side="right" />
            </span>
          </span>
        );
      })}
      {lines.length > 1 && <span className="block border-t border-[#E6E2EE] px-2.5 py-2">{other}</span>}
    </button>
  );
};

// 停まる列車の札と、次の発車(2本)。アプリのダイヤから出す
export const StationBoardTrains: React.FC<{ station: string }> = ({ station }) => {
  const name = normalizeStationName(station);
  const [loaded, setLoaded] = useState<BoardData | undefined>(() => getCachedBoardData(name));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    loadBoardData(name)
      .then((d) => {
        if (alive) setLoaded(d);
      })
      .catch(() => undefined); // 読めないときは、札と発車を出さない(駅名標と10ptは使える)
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [name]);

  const data = loaded?.stationName === name ? loaded : undefined;

  return (
    <div className="mt-3 min-h-[8rem]">
      {data && (
        <>
          <div className="flex flex-wrap justify-center gap-1.5">
            {stoppingTypes(data).map((type) => (
              <span key={type} className={`rounded-md px-2 py-0.5 text-xs font-bold ${typeStyleOf(type).soft}`}>
                {type}
              </span>
            ))}
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {nextDepartures(data, now).map((dep) => (
              <li key={dep.id} className="flex items-center gap-2 rounded-xl border border-[#E6E2EE] bg-white px-3 py-2">
                <span className={`font-mono text-lg font-bold ${dep.isSuspended ? 'text-[#A59FB5] line-through' : ''}`}>{dep.departureTime}</span>
                <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${typeStyleOf(dep.trainType).soft}`}>{dep.trainType}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-bold">
                  <DestinationLabel destination={dep.destination} original={dep.originalDestination} />
                </span>
                {dep.isSuspended ? (
                  <span className="shrink-0 text-[11px] font-bold text-rose-600">運転見合わせ</span>
                ) : dep.delayMinutes ? (
                  <span className="shrink-0 text-[11px] font-bold text-amber-600">{dep.delayMinutes}分遅れ</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};
