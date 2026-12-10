import React, { useEffect, useRef, useState } from 'react';
import { X, Map, RefreshCw } from 'lucide-react';
import { loadMasterSummary, MasterSummary } from '../utils/diaTimetable';
// 図と、拡大・移動の動きは、公式サイトの路線図と同じもの(window.NizakiMap に入る)
import '../../public/official/map.js';

import { useBackClose } from '../utils/backClose';
interface RouteMapModalProps {
  isOpen: boolean;
  onClose: () => void;
}

// 線の色と名前。公式サイト(site.js の LINES)と同じ(テストで確かめる)
export const MAP_LINES = [
  { code: 'Y', name: '神埼線', color: '#8b5cf6' },
  { code: 'NI', name: '神埼高速線', color: '#3b82f6' },
  { code: 'SC', name: '埼千環状線', color: '#ec4899' },
  { code: 'TC', name: '土浦線', color: '#10b981' },
  { code: 'TK', name: '高宮線', color: '#ea580c' },
];

interface NizakiMapApi {
  render: (frame: HTMLElement, masters: Record<string, MasterSummary>, lines: typeof MAP_LINES, options: { links: boolean }) => () => void;
}

export const RouteMapModal: React.FC<RouteMapModalProps> = ({ isOpen, onClose }) => {
  // 路線図は、ダイヤのデータ(駅の並び)から描く。開いたときに、読み込む
  const [masters, setMasters] = useState<Record<string, MasterSummary> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || masters) return;
    let alive = true;
    setLoadError(false);
    loadMasterSummary()
      .then((m) => {
        if (alive) setMasters(m);
      })
      .catch(() => {
        if (alive) setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [isOpen, masters, retry]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!isOpen || !masters || !frame) return;
    return (window as unknown as { NizakiMap: NizakiMapApi }).NizakiMap.render(frame, masters, MAP_LINES, { links: false });
  }, [isOpen, masters]);

  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white text-[#221C35] w-full max-w-5xl rounded-3xl border border-[#E6E2EE] shadow-2xl overflow-hidden flex flex-col h-[92vh] pc:max-w-[1000px] pc:h-[85vh]">
        {/* Modal Header */}
        <div className="bg-[#F9F8FD] px-4 py-3 border-b border-[#E6E2EE] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#5B21B6] text-white flex items-center justify-center shadow-xs">
              <Map className="w-5 h-5" />
            </div>
            <h3 className="text-base font-black text-[#221C35]">神埼鉄道 路線図</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="閉じる"
            className="p-2 rounded-full hover:bg-[#EFE8FA] text-[#6B6380] hover:text-[#221C35] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loadError ? (
          <div className="flex-1 p-6 text-center space-y-2">
            <p className="text-xs text-[#6B6380]">路線図を読み込めませんでした。</p>
            <button
              type="button"
              onClick={() => setRetry((n) => n + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#5B21B6] text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>もう一度読み込む</span>
            </button>
          </div>
        ) : !masters ? (
          <div className="flex-1 p-10 text-center text-xs text-[#857D99]">読み込み中…</div>
        ) : (
          <>
            <ul className="shrink-0 flex flex-wrap gap-x-3 gap-y-1 px-4 py-2 border-b border-[#E6E2EE] text-[11px] font-bold">
              {MAP_LINES.filter((l) => masters[l.code]).map((l) => (
                <li key={l.code} className="flex items-center gap-1">
                  <span className="w-3 h-1.5 inline-block" style={{ backgroundColor: l.color }} />
                  {l.name}
                </li>
              ))}
            </ul>
            <div ref={frameRef} className="route-map flex-1 min-h-0">
              <div className="zoom">
                <button type="button" data-zoom="in" aria-label="拡大">＋</button>
                <button type="button" data-zoom="out" aria-label="縮小">−</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
