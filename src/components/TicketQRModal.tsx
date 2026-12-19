import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X, QrCode, Download } from 'lucide-react';
import { ActiveOrder } from '../types';
import { getSeatClassLabel, hasSeatList, seatLabel } from '../utils/seatUtils';
import { SeatList } from './SeatList';
import { makeQrMatrix, qrSvgPath, QR_QUIET } from '../utils/qrImage';
import { TICKET_STATE_LABEL, TicketSeat, TicketSummary, fetchAndCacheTicket, readCachedTicketToken, summarizeTicket, ticketBadgeLabel, ticketSeatsOf, TicketState } from '../utils/ticketApi';
import { OrderPicker } from './OrderPicker';
import { renderTicketQrPng } from '../utils/ticketQrImage';
import { saveImage } from '../utils/imageSave';
import { ImagePreview } from './ImagePreview';
import { buildTicketUrl } from '../utils/ticketToken';
import { shouldDrawQr, ticketQrPhase } from '../utils/ticketQrPhase';

import { useBackClose } from '../utils/backClose';
import { isNewYearTrain, NEW_YEAR_DATE_LABEL } from '../utils/newYearTrain';
interface TicketQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeOrder?: ActiveOrder | null;
  sessionToken?: string;
  orders?: ActiveOrder[]; // 持っている予約すべて(2件のときだけ、選択欄を出す)
  onSelectOrder?: (orderId: string) => void;
  onTicketSummary?: (summary: TicketSummary, orderId: string) => void; // 確かめた状態を、予約カードの札(利用済み・一部利用済み)にも使う
}

// 公開後の QR乗車券: 本物の QR(読み取ると、検札の画面が開く)と、画像での保存
export const TicketQRModal: React.FC<TicketQRModalProps> = ({ isOpen, onClose, activeOrder, orders = [], onSelectOrder, sessionToken, onTicketSummary }) => {
  const orderId = activeOrder?.orderId;
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<TicketState | null>(null);
  const [seats, setSeats] = useState<TicketSeat[]>([]); // 席ごとの状態(複数席の予約で、利用済みの席を示す)
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<string | null>(null); // ダウンロードできない場所(LINE 内など)で、画像を表示する
  const [reload, setReload] = useState(0);

  // 開くたびに、まず状態をサーバーに聞く。届くまで、QR は出さない(利用済みの QR が、一瞬でも見えないように)。
  // 通信できなかったときだけ、端末に残した署名で QR を出す
  useEffect(() => {
    setToken(null);
    setState(null);
    setSeats([]);
    setFailed(false);
    if (!isOpen || !orderId) return;
    const cached = readCachedTicketToken(orderId);
    setToken(cached);
    if (!sessionToken) {
      setFailed(true);
      return;
    }
    let alive = true;
    fetchAndCacheTicket(sessionToken, orderId)
      .then((r) => {
        if (!alive) return;
        setToken(r.token ?? cached);
        setState(r.state);
        setSeats(ticketSeatsOf(r));
        onTicketSummary?.(summarizeTicket(r), orderId);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, orderId, sessionToken, reload]);

  const phase = ticketQrPhase({ state, failed, token });
  const drawQr = shouldDrawQr(phase);
  const matrix = useMemo(() => (drawQr && token ? makeQrMatrix(buildTicketUrl(token)) : null), [drawQr, token]);

  const summary = state ? summarizeTicket({ state, seats }) : null;
  const badge = ticketBadgeLabel(summary);

  const handleSave = useCallback(async () => {
    if (!activeOrder || !token || !drawQr || saving) return;
    setSaving(true);
    try {
      const blob = await renderTicketQrPng(token);
      setPreview(await saveImage(blob, `nizaki-qr-${activeOrder.orderId}.png`));
    } finally {
      setSaving(false);
    }
  }, [activeOrder, token, drawQr, saving]);

  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  const box = matrix ? matrix.length + QR_QUIET * 2 : 0;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-sm w-full max-h-[92dvh] overflow-y-auto pc:max-w-[384px] pc:max-h-[85vh] p-5 space-y-4 shadow-2xl border border-[#E0D7F3] relative animate-scaleUp text-[#221C35]">
        <button
          onClick={onClose}
          aria-label="閉じる"
          className="absolute top-4 right-4 p-1.5 rounded-xl text-[#6B6380] hover:bg-[#F4F3F8] transition-all cursor-pointer border border-transparent hover:border-[#E6E2EE]"
        >
          <X className="w-5 h-5" />
        </button>

        {onSelectOrder && <OrderPicker orders={orders} selectedId={orderId} onSelect={onSelectOrder} className="pr-9" />}

        <div className="flex items-center gap-2.5 pt-1">
          <div className="w-10 h-10 rounded-2xl bg-[#EFE8FA] border border-[#DDD6FE] flex items-center justify-center text-[#5B21B6] shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-[#221C35] leading-tight">QR乗車券</h3>
        </div>

        <div className="bg-[#F9F8FD] border border-[#E0D7F3] rounded-2xl p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between border-b border-[#E6E2EE] pb-2">
            <span className="text-[#6B6380] font-medium">乗車券種別</span>
            <span className="font-extrabold text-[#5B21B6] bg-[#EFE8FA] px-2.5 py-0.5 rounded-md border border-[#DDD6FE] text-[10px]">
              {activeOrder ? '特急券・乗車券 一体型' : '有効な特急券はありません'}
            </span>
          </div>

          {activeOrder ? (
            <div className="space-y-1.5 pt-0.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#6B6380]">対象列車:</span>
                <span className="font-bold text-[#221C35]">{activeOrder.trainName}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#6B6380]">ご乗車区間:</span>
                <span className="font-bold text-[#221C35]">
                  {activeOrder.boardingStation || '—'} → {activeOrder.destinationStation || '—'}
                </span>
              </div>
              <div className="flex justify-between items-start gap-3 text-xs">
                <span className="text-[#6B6380] shrink-0">着席指定:</span>
                {hasSeatList(activeOrder.seatNo) ? (
                  <div className="min-w-0 flex flex-col items-end gap-1 text-right">
                    <span className="font-extrabold text-[#5B21B6]">
                      {activeOrder.carNo}号車 {getSeatClassLabel(activeOrder.seatType)}
                    </span>
                    <SeatList seatNo={activeOrder.seatNo} usedSeats={seats.filter((x) => x.state === 'used').map((x) => x.seat)} className="justify-end" />
                  </div>
                ) : (
                  <span className="font-extrabold text-[#5B21B6] text-right min-w-0 break-words">{seatLabel(activeOrder)}</span>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[#6B6380] leading-relaxed pt-0.5">「予約」タブで特急券を予約すると、ここに予約内容が表示されます。</p>
          )}
        </div>

        {activeOrder && (
          <div className="bg-[#221C35] rounded-2xl p-5 text-white text-center space-y-3 shadow-inner">
            <div className="relative bg-white rounded-2xl inline-block shadow-lg border-2 border-[#8B5CF6] overflow-hidden">
              {matrix ? (
                <svg viewBox={`0 0 ${box} ${box}`} className="w-44 h-44 block" shapeRendering="crispEdges" role="img" aria-label="QR乗車券">
                  <rect width={box} height={box} fill="#FFFFFF" />
                  <path transform={`translate(${QR_QUIET} ${QR_QUIET})`} d={qrSvgPath(matrix)} fill="#221C35" />
                </svg>
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs font-bold text-[#857D99] bg-[#F4F3F8]">
                  {phase === 'blocked' && state ? (
                    <span className="text-2xl font-black text-[#221C35]">
                      {/* 元日の列車は、当日まで「別の列車」ではなく、乗車日を出す */}
                      {state === 'otherDay' && isNewYearTrain(activeOrder.trainName) ? NEW_YEAR_DATE_LABEL : TICKET_STATE_LABEL[state]}
                    </span>
                  ) : phase === 'failed' ? (
                    <button
                      type="button"
                      onClick={() => setReload((n) => n + 1)}
                      className="bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
                    >
                      もう一度
                    </button>
                  ) : (
                    <span className="animate-pulse">確認しています…</span>
                  )}
                </div>
              )}
            </div>
            {badge && state === 'valid' && <div className="text-[11px] font-bold text-[#DDD6FE]">{badge}</div>}
            {phase === 'unverified' && <div className="text-[11px] font-bold text-[#DDD6FE]">状態を確認できませんでした</div>}
            <div className="text-[11px] font-mono font-bold text-[#DDD6FE] tracking-wider">{activeOrder.orderId}</div>
          </div>
        )}

        {activeOrder && (
          <button
            type="button"
            onClick={handleSave}
            disabled={!matrix || saving}
            className="w-full bg-[#EFE8FA] hover:bg-[#E0D5F5] disabled:opacity-50 text-[#5B21B6] font-bold text-xs py-3 rounded-xl border border-[#DDD6FE] transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>{saving ? '作っています…' : '画像で保存'}</span>
          </button>
        )}

        <button
          onClick={onClose}
          className="w-full bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold text-xs py-3 rounded-xl shadow-xs transition-all cursor-pointer"
        >
          閉じる
        </button>
      </div>
      {preview && <ImagePreview url={preview} onClose={() => setPreview(null)} />}
    </div>
  );
};
