import React, { useState, useEffect, useRef } from 'react';
import { DestinationLabel } from './DestinationLabel';
import { ChevronRight, ChevronDown, ChevronUp, Info, HelpCircle, AlertCircle, ArrowLeftRight, X, Clock, RotateCcw, CheckCircle2 } from 'lucide-react';
import { computeLiveTrains as computeDiaLiveTrains, EXPRESS_TYPES, getCachedLineData, getExpressTrainEnds, loadLineData, normalizeStationName, visibleExpressKeys } from '../utils/diaTimetable';
import { TrainDetailV2 } from './TrainDetailV2';
import type { ReservationPreset } from './ReservationTab';
import { LocationStationDetailCard, LocationStationInfo } from './LocationStationDetailCard';
import { sendLocalPushNotification } from '../utils/pushNotification';
import { isPushEnabled } from '../utils/notifySettings';
import { getDelayNotifyMinutes } from '../utils/delayNotifySettings';
import { disruptionManager } from '../utils/disruptionManager';
import { useDragToDismiss } from '../utils/useDragToDismiss';
import { isLaunched } from '../utils/launch';
import { trainIconCenter, isBundle, trainRank } from '../utils/trainIconLayout';
import { bandLabelOf, typeStyleOf } from '../utils/trainTypeStyle';
import { crowdInfo, loadAllCrowdTrains } from '../utils/crowd';
import { isTkLaunched, TK_LINE_COLOR } from '../utils/tkLine';
import { THROUGH_STYLE, throughLineAt, trainThrough } from '../utils/throughLine';
import { bundleHeight, pinHeight, TrainPin, TrainPinBundle } from './TrainPin';

import { useBackClose } from '../utils/backClose';
import { matchesQuery } from '../utils/useMediaQuery';
import { usePcLayout } from '../utils/usePcLayout';
export interface StationNode {
  id: string;
  code?: string;
  name: string;
  transfers?: string[];
}

export interface DisplayLine {
  id: string;
  name: string;
  code: string;
  color: string;
  direction1: string; // e.g. "大宮・横浜方面"
  direction2: string; // e.g. "東京方面"
  stations: StationNode[];
}

interface TrainLocationTabProps {
  // 特急の詳細の「空席を予約画面で見る」から、予約画面を、その列車を選んだ状態で開く(公開後だけ)
  onOpenReservation?: (preset: ReservationPreset) => void;
  // 下のタブ「列車位置」を、もう一度タップした回数(増えるたびに、神埼線の大宮・横浜方面に戻す)
  reselectKey?: number;
}

export interface LiveTrainPos {
  id: string;
  lineId: string;
  direction: 1 | 2;
  trainType: string;
  destination: string;
  originalDestination?: string; // 運転整理で行き先が変わった列車の、もとの行き先
  carCount: number;
  stationId: string; // どの駅（またはその手前）にいるか
  isBetween: boolean; // 駅間走行中かどうか
  isStopStation?: boolean; // 現在位置の駅に停車するかどうか（falseなら通過駅）
  delayMinutes: number; // 0=定時
  crowdNow?: number; // いまの区間の混雑レベル(1〜5。公開後だけ)
  // 直通(この路線の終点で終わらず、ほかの路線へ続く列車): つなぎ目の駅と、直通先の路線
  through?: { stationName: string; lineId: string; lineName: string };
  timetable: { stationName: string; scheduledTime: string; estimatedTime: string; crowd?: number }[];
  // 列車の詳細(公開後の新しい画面)用
  trainNo?: string;
  runNo?: string;
  typeName?: string;
  paid?: boolean;
  expressBand?: string;
  expressName?: string;
  rows?: { stationName: string; pass: boolean; scheduledTime?: string; estimatedTime?: string; platform?: string }[];
}

// 4 Lines Data according to spec
const BASE_LINES_DATA: DisplayLine[] = [
  {
    id: 'kanzaki',
    name: '神埼線',
    code: 'Y',
    color: '#8B5CF6',
    direction1: '大宮・横浜方面',
    direction2: '東京方面',
    stations: [
      { id: 'Y01', code: 'Y01', name: '東京', transfers: ['NI', 'SC', 'JR', '新幹線', '地下鉄'] },
      { id: 'Y02', code: 'Y02', name: '浅草', transfers: ['地下鉄', '東武'] },
      { id: 'Y03', code: 'Y03', name: '北千住', transfers: ['SC', 'JR', '地下鉄', '東武', 'TX', 'バス'] },
      { id: 'Y04', code: 'Y04', name: '足立', transfers: ['バス'] },
      { id: 'Y05', code: 'Y05', name: '草加', transfers: ['東武'] },
      { id: 'Y06', code: 'Y06', name: '越谷レイクタウン', transfers: ['JR'] },
      { id: 'Y07', code: 'Y07', name: '七光台', transfers: ['SC', '東武'] },
      { id: 'Y08', code: 'Y08', name: '北春日部', transfers: ['東武'] },
      { id: 'Y09', code: 'Y09', name: '地下鉄岩槻', transfers: ['地下鉄', '東武'] },
      { id: 'Y10', code: 'Y10', name: '蓮田', transfers: ['JR'] },
      { id: 'Y11', code: 'Y11', name: '丸山', transfers: ['ニューシャトル'] },
      { id: 'Y12', code: 'Y12', name: '大宮', transfers: ['SC', 'JR', '新幹線', '東武', 'ニューシャトル'] },
      { id: 'Y13', code: 'Y13', name: '朝霞台', transfers: ['東武', 'JR'] },
      { id: 'Y14', code: 'Y14', name: '新座', transfers: ['JR'] },
      { id: 'Y15', code: 'Y15', name: 'ひばりヶ丘', transfers: ['西武'] },
      { id: 'Y16', code: 'Y16', name: '田無', transfers: ['西武'] },
      { id: 'Y17', code: 'Y17', name: '武蔵境', transfers: ['JR', '西武'] },
      { id: 'Y18', code: 'Y18', name: '中三鷹', transfers: ['JR', 'バス'] },
      { id: 'Y19', code: 'Y19', name: '調布', transfers: ['京王'] },
      { id: 'Y20', code: 'Y20', name: '生田', transfers: ['小田急'] },
      { id: 'Y21', code: 'Y21', name: '溝の口', transfers: ['東急', 'JR'] },
      { id: 'Y22', code: 'Y22', name: '新横浜', transfers: ['新幹線', 'JR', '東急', '地下鉄'] },
      { id: 'Y23', code: 'Y23', name: '横浜', transfers: ['NI', 'JR', '東急', '京急', '相鉄', '地下鉄'] },
    ],
  },
  {
    id: 'kanzaki_kosoku',
    name: '神埼高速線',
    code: 'NI',
    color: '#3B82F6',
    direction1: '横浜方面',
    direction2: '東京方面',
    stations: [
      { id: 'NI01', code: 'NI01', name: '東京', transfers: ['Y', 'SC', 'JR', '新幹線', '地下鉄'] },
      { id: 'NI02', code: 'NI02', name: '新橋', transfers: ['JR', '地下鉄', 'ゆりかもめ'] },
      { id: 'NI03', code: 'NI03', name: '品川', transfers: ['JR', '新幹線', '京急'] },
      { id: 'NI04', code: 'NI04', name: '大井町', transfers: ['JR', '東急', 'りんかい線'] },
      { id: 'NI05', code: 'NI05', name: '平和島', transfers: ['京急'] },
      { id: 'NI06', code: 'NI06', name: '地下鉄蒲田', transfers: ['JR', '東急', 'バス'] },
      { id: 'NI07', code: 'NI07', name: '川崎', transfers: ['JR', '京急'] },
      { id: 'NI08', code: 'NI08', name: '鶴見', transfers: ['JR', '京急'] },
      { id: 'NI09', code: 'NI09', name: '横浜', transfers: ['Y', 'JR', '東急', '京急', '相鉄', '地下鉄'] },
    ],
  },
  {
    id: 'saichi_loop',
    name: '埼千環状線',
    code: 'SC',
    color: '#EC4899',
    direction1: '大宮・柏方面',
    direction2: '池袋・新宿方面',
    stations: [
      { id: 'SC01', code: 'SC01', name: '東京', transfers: ['Y', 'NI', 'JR', '新幹線', '地下鉄'] },
      { id: 'SC02', code: 'SC02', name: '南千住', transfers: ['JR', '地下鉄', 'TX'] },
      { id: 'SC03', code: 'SC03', name: '北千住', transfers: ['Y', 'JR', '地下鉄', '東武', 'TX', 'バス'] },
      { id: 'SC04', code: 'SC04', name: '綾瀬', transfers: ['地下鉄', 'JR'] },
      { id: 'SC05', code: 'SC05', name: '松戸', transfers: ['TC', 'JR', '京成松戸線'] },
      { id: 'SC06', code: 'SC06', name: '柏', transfers: ['TC', 'JR', '東武'] },
      { id: 'SC07', code: 'SC07', name: '七光台', transfers: ['Y', '東武'] },
      { id: 'SC08', code: 'SC08', name: '春日部', transfers: ['東武'] },
      { id: 'SC09', code: 'SC09', name: '地下鉄岩槻', transfers: ['Y', '地下鉄', '東武'] },
      { id: 'SC10', code: 'SC10', name: '大宮公園', transfers: ['東武'] },
      { id: 'SC11', code: 'SC11', name: '大宮', transfers: ['Y', 'JR', '新幹線', '東武', 'ニューシャトル'] },
      { id: 'SC12', code: 'SC12', name: 'さいたま新都心', transfers: ['JR'] },
      { id: 'SC13', code: 'SC13', name: '南浦和', transfers: ['JR'] },
      { id: 'SC14', code: 'SC14', name: '川口', transfers: ['JR'] },
      { id: 'SC15', code: 'SC15', name: '赤羽', transfers: ['JR'] },
      { id: 'SC16', code: 'SC16', name: '志村坂上', transfers: ['地下鉄'] },
      { id: 'SC17', code: 'SC17', name: '上板橋', transfers: ['東武'] },
      { id: 'SC18', code: 'SC18', name: '小竹向原', transfers: ['地下鉄', '西武'] },
      { id: 'SC19', code: 'SC19', name: '池袋', transfers: ['JR', '地下鉄', '東武', '西武'] },
      { id: 'SC20', code: 'SC20', name: '新宿', transfers: ['JR', '地下鉄', '京王', '小田急', '西武'] },
    ],
  },
  {
    id: 'tsuchiura',
    name: '土浦線',
    code: 'TC',
    color: '#10B981',
    direction1: '土浦・日立方面',
    direction2: '松戸・東京方面',
    stations: [
      { id: 'TC01', code: 'TC01', name: '松戸', transfers: ['SC', 'JR', '京成松戸線'] },
      { id: 'TC02', code: 'TC02', name: '新松戸', transfers: ['JR', '流鉄'] },
      { id: 'TC03', code: 'TC03', name: '松が丘', transfers: ['京成松戸線', 'バス'] },
      { id: 'TC04', code: 'TC04', name: '柏', transfers: ['SC', 'JR', '東武'] },
      { id: 'TC05', code: 'TC05', name: '守谷', transfers: ['TX', '常総線'] },
      { id: 'TC06', code: 'TC06', name: '谷井田', transfers: ['バス'] },
      { id: 'TC07', code: 'TC07', name: '森の里', transfers: ['バス'] },
      { id: 'TC08', code: 'TC08', name: '荒川沖', transfers: ['JR'] },
      { id: 'TC09', code: 'TC09', name: '土浦', transfers: ['JR', 'バス'] },
      { id: 'TC10', code: 'TC10', name: '高浜', transfers: ['JR'] },
      { id: 'TC11', code: 'TC11', name: '茨城空港', transfers: ['バス', '空港'] },
      { id: 'TC12', code: 'TC12', name: '鹿島旭', transfers: ['鹿島臨海'] },
      { id: 'TC13', code: 'TC13', name: '大洗', transfers: ['鹿島臨海', 'フェリー'] },
      { id: 'TC14', code: 'TC14', name: '那珂湊', transfers: ['湊線'] },
      { id: 'TC15', code: 'TC15', name: '平磯', transfers: ['湊線'] },
      { id: 'TC16', code: 'TC16', name: 'ひたちなか海浜公園', transfers: ['湊線', 'バス'] },
      { id: 'TC17', code: 'TC17', name: '久慈川', transfers: ['バス'] },
      { id: 'TC18', code: 'TC18', name: '大甕（おおみか）', transfers: ['JR', 'BRT'] },
      { id: 'TC19', code: 'TC19', name: '東大沼', transfers: ['BRT'] },
      { id: 'TC20', code: 'TC20', name: '多賀', transfers: ['JR'] },
      { id: 'TC21', code: 'TC21', name: '会瀬（おうせ）', transfers: ['バス'] },
      { id: 'TC22', code: 'TC22', name: '日立', transfers: ['JR', 'バス'] },
    ],
  },
];

// 高宮線(TK。大宮〜高根沢)。見せるのは、tkLine.ts のスイッチが入ってから(それまでは、タブにも、乗換駅の「TK」にも出ない)
const TK_LINE: DisplayLine = {
  id: 'takamiya',
  name: '高宮線',
  code: 'TK',
  color: TK_LINE_COLOR,
  direction1: '宇都宮・高根沢方面',
  direction2: '大宮方面',
  stations: [
    { id: 'TK01', code: 'TK01', name: '大宮', transfers: ['Y', 'SC', 'JR', '新幹線', '東武', 'ニューシャトル'] },
    { id: 'TK02', code: 'TK02', name: '羽貫' },
    { id: 'TK03', code: 'TK03', name: '加須' },
    { id: 'TK04', code: 'TK04', name: '古河' },
    { id: 'TK05', code: 'TK05', name: '八俣' },
    { id: 'TK06', code: 'TK06', name: '下妻' },
    { id: 'TK07', code: 'TK07', name: '騰波ノ江' },
    { id: 'TK08', code: 'TK08', name: '新治' },
    { id: 'TK09', code: 'TK09', name: '栃木県総合運動公園' },
    { id: 'TK10', code: 'TK10', name: '群馬製作所' },
    { id: 'TK11', code: 'TK11', name: '宇都宮' },
    { id: 'TK12', code: 'TK12', name: '清原' },
    { id: 'TK13', code: 'TK13', name: '高根沢' },
  ],
};

export const LINES_DATA: DisplayLine[] = isTkLaunched()
  ? [
      // 大宮は、高宮線の乗換駅にもなる
      ...BASE_LINES_DATA.map((l) => ({
        ...l,
        stations: l.stations.map((st) => (st.name === '大宮' ? { ...st, transfers: [...(st.transfers ?? []), 'TK'] } : st)),
      })),
      TK_LINE,
    ]
  : BASE_LINES_DATA;

// 表示する路線と、ダイヤ(master.json)の路線コードの対応
const DIA_LINE_CODES: Record<string, string> = {
  kanzaki: 'Y',
  kanzaki_kosoku: 'NI',
  saichi_loop: 'SC',
  tsuchiura: 'TC',
  takamiya: 'TK',
};

export const TrainLocationTab: React.FC<TrainLocationTabProps> = ({ onOpenReservation, reselectKey = 0 }) => {
  const [activeLineId, setActiveLineId] = useState<string>('kanzaki');
  const [direction, setDirection] = useState<1 | 2>(1); // 1=下り/方向1, 2=上り/方向2
  const [selectedTrain, setSelectedTrain] = useState<LiveTrainPos | null>(null);
  // 束ねた札(同じ場所に3本以上)を押したとき、重なっている列車すべて(優等な順)。シートに、列車ごとのカードで並べる
  const [selectedGroup, setSelectedGroup] = useState<LiveTrainPos[] | null>(null);
  const [selectedStation, setSelectedStation] = useState<LocationStationInfo | null>(null);
  const [now, setNow] = useState<number>(Date.now());

  const detailCardRef = useRef<HTMLDivElement>(null);
  // 駅・列車のシートは、つまみを下に引いて(ちょんと押しても)閉じられる
  const stationSheetDrag = useDragToDismiss(() => setSelectedStation(null));
  const clearTrainSelection = () => {
    setSelectedTrain(null);
    setSelectedGroup(null);
  };
  const trainSheetDrag = useDragToDismiss(clearTrainSelection);
  // 駅・列車のシートが開いているあいだ、「戻る」で閉じる(束ねた札のシートも)
  useBackClose(selectedTrain !== null || selectedGroup !== null, clearTrainSelection, 'inline');
  useBackClose(selectedStation !== null, () => setSelectedStation(null), 'inline');

  // PC の幅: 何も選んでいないときは、図を中央に。選ぶと、図が左へ動き、右に詳細が出る。閉じるときは、詳細が右へ消えるまで(0.3秒)、中身を残す
  const detailOpen = selectedTrain !== null || selectedGroup !== null || selectedStation !== null;
  const isPc = usePcLayout(); // PC 表示が出ていて、かつ PC の幅(CSS の pc: と同じ条件)
  const lastDetail = useRef<{ train: LiveTrainPos | null; group: LiveTrainPos[] | null; station: LocationStationInfo | null } | null>(null);
  useEffect(() => {
    if (detailOpen) lastDetail.current = { train: selectedTrain, group: selectedGroup, station: selectedStation };
  }, [detailOpen, selectedTrain, selectedGroup, selectedStation]);
  const [wasOpen, setWasOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  if (detailOpen !== wasOpen) {
    setWasOpen(detailOpen);
    // 動きを減らす設定のときは、残さず、すぐ消す
    setLeaving(!detailOpen && isPc && !matchesQuery('(prefers-reduced-motion: reduce)'));
  }
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(false), 300);
    return () => clearTimeout(t);
  }, [leaving]);
  const keep = leaving && !detailOpen ? lastDetail.current : null;
  const shownTrain = selectedTrain ?? keep?.train ?? null;
  const shownGroup = selectedGroup ?? keep?.group ?? null;
  const shownStation = selectedStation ?? keep?.station ?? null;

  // 列車詳細プルダウン（アコーディオン）状態
  const [isAccordionOpen, setIsAccordionOpen] = useState<boolean>(true);

  // 列車走行位置の状態管理（リセット→設置工程用）
  const [liveTrains, setLiveTrains] = useState<LiveTrainPos[]>([]);
  const [isResetting, setIsResetting] = useState<boolean>(true);
  const [showResetNotice, setShowResetNotice] = useState<boolean>(false);

  // 遅延発生時の即座通知用状態・通知済み管理（同一列車の重複防止＆クールダウン機能付き）
  const [latestDelayNotice, setLatestDelayNotice] = useState<string | null>(null);
  const notifiedTrainIdsRef = useRef<Set<string>>(new Set());
  const lastNotificationTimeRef = useRef<number>(0);

  // 列車遅延が判定された際、同一列車につき1回のみ、かつクールダウン(5分)を挟んで即座に遅延通知を発信
  useEffect(() => {
    // 公開後は、アプリ全体の見張り(useDelayWatcher)が知らせるので、ここでは出さない(二重に出ないように)
    if (isLaunched()) return;
    if (liveTrains.length === 0) return;

    const nowTime = Date.now();
    // 厳格なクールダウン: 1回通知を出したら最低1時間(3600,000ms)は一切の新規通知を抑制
    if (nowTime - lastNotificationTimeRef.current < 3600000) return;

    for (const train of liveTrains) {
      if (train.delayMinutes >= getDelayNotifyMinutes()) {
        // 同一列車ID (train.id) では全走行を通して1回のみ通知
        if (!notifiedTrainIdsRef.current.has(train.id)) {
          notifiedTrainIdsRef.current.add(train.id);
          lastNotificationTimeRef.current = nowTime;

          const lineNames: Record<string, string> = {
            kanzaki: '神埼線',
            kanzaki_kosoku: '神埼高速線',
            saichi_loop: '埼千環状線',
            tsuchiura: '土浦線',
          };
          const lineName = lineNames[train.lineId] || '神埼鉄道';
          const notificationMsg = `${lineName} ${train.trainType}（${train.destination}行）で約 ${train.delayMinutes} 分の遅延が発生しています。`;

          // 1. Web Push Notification 送信(設定で、通知を止めているときは、送らない)
          if (isPushEnabled()) {
            sendLocalPushNotification({
              title: `【列車遅延発生】${lineName}`,
              body: notificationMsg,
              tag: `delay-${train.id}`,
            }).catch((err) => {
              console.warn('Notification send ignored:', err);
            });
          }

          // 2. アプリ内トースト通知バナー表示
          setLatestDelayNotice(`${lineName}：${train.trainType}（${train.destination}行）で約 ${train.delayMinutes}分遅れが発生中`);

          // 1回のタイマーサイクルで送信するのは1通のみ
          break;
        }
      }
    }
  }, [liveTrains]);

  // Real-time clock ticks every 2 seconds for ultra smooth performance
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 2000);

    const unsubscribe = disruptionManager.subscribe(() => {
      setNow(Date.now());
    });

    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  const activeLine = LINES_DATA.find((l) => l.id === activeLineId) || LINES_DATA[0];

  // 常に起点を一番上に配置した固定の駅順で表示（方向切替で順序が反転しないよう統一）
  const displayStations = activeLine.stations;

  // 全駅ダイヤ(小分けJSON)の読み込み。路線を開いたときに、その路線の列車データだけを読む
  const [diaState, setDiaState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [diaRetry, setDiaRetry] = useState(0);
  const diaLineCode = DIA_LINE_CODES[activeLineId];

  useEffect(() => {
    if (!diaLineCode) return;
    if (getCachedLineData(diaLineCode)) {
      setDiaState('ready');
      return;
    }
    let alive = true;
    setDiaState('loading');
    loadLineData(diaLineCode)
      .then(() => {
        if (alive) setDiaState('ready');
      })
      .catch(() => {
        if (alive) setDiaState('error');
      });
    return () => {
      alive = false;
    };
  }, [diaLineCode, diaRetry]);

  // 混雑予報のデータ(公開後だけ)。読み込めたら、1秒おきの更新で、列車の詳細に混雑が付く(読めなくても、付かないだけ)
  useEffect(() => {
    if (!isLaunched()) return;
    loadAllCrowdTrains().catch(() => undefined);
  }, []);

  // ダイヤに基づいて、いまの時刻に走っている列車と位置を求める
  // (運転見合わせの列車は含まれない。遅延は運行指令の設定だけを反映する)
  const computeLiveTrains = (): LiveTrainPos[] => {
    const data = diaLineCode ? getCachedLineData(diaLineCode) : undefined;
    if (!data) return [];

    return computeDiaLiveTrains(data, activeLineId, direction, now).flatMap((t) => {
      const st = displayStations.find((x) => normalizeStationName(x.name) === normalizeStationName(t.stationName));
      if (!st) return [];
      const th = trainThrough(activeLineId, t.endStationName, t.destination);
      const thLine = th ? LINES_DATA.find((l) => l.id === th.lineId) : undefined;
      return [
        {
          id: t.id,
          lineId: activeLineId,
          direction: t.direction,
          trainType: t.trainType,
          destination: t.destination,
          originalDestination: t.originalDestination,
          carCount: t.carCount,
          stationId: st.id,
          isBetween: t.isBetween,
          isStopStation: t.isStopStation,
          delayMinutes: t.delayMinutes,
          crowdNow: t.crowdNow,
          through: th && thLine ? { stationName: th.stationName, lineId: th.lineId, lineName: thLine.name } : undefined,
          timetable: t.timetable,
          trainNo: t.trainNo,
          runNo: t.runNo,
          typeName: t.typeName,
          paid: t.paid,
          expressBand: t.expressBand,
          expressName: t.expressName,
          rows: t.rows,
        },
      ];
    });
  };

  // 運転見合わせ(99)の列車は走行中の列車として描かない
  const computeVisibleTrains = (): LiveTrainPos[] => computeLiveTrains().filter((t) => t.delayMinutes < 99);

  // 走行位置を完全リセット → 再設置する工程
  const performResetAndSet = (manual = false) => {
    setIsResetting(true);
    clearTrainSelection();
    setLiveTrains([]); // 1. 走行位置をリセット (クリア)

    if (manual) {
      setShowResetNotice(true);
      setTimeout(() => setShowResetNotice(false), 2000);
    }

    // 2. 確定現在位置を正しく設置
    setTimeout(() => {
      const calculated = computeVisibleTrains();
      setLiveTrains(calculated);
      setIsResetting(false);
    }, 60);
  };

  // 開いているタブをもう一度タップしたら、神埼線の大宮・横浜方面にする(すでにそうなら、何もしない)
  const seenReselect = useRef(reselectKey); // 開いたときの値は、タップとは数えない
  useEffect(() => {
    if (reselectKey === seenReselect.current) return;
    seenReselect.current = reselectKey;
    setActiveLineId('kanzaki');
    setDirection(1);
  }, [reselectKey]);

  // アプリ起動時 / 路線切り替え時 / 方向切り替え時に【リセット → 設置】を実行
  useEffect(() => {
    performResetAndSet();
  }, [activeLineId, direction]);

  // 路線のデータを読み込み終えたら、すぐに列車を表示する
  useEffect(() => {
    if (diaState === 'ready') setLiveTrains(computeVisibleTrains());
  }, [diaState]);

  // 1秒おきの時計更新時：リセット中でなければ設置状態を更新
  useEffect(() => {
    if (!isResetting) {
      setLiveTrains(computeVisibleTrains());
    }
  }, [now]);

  // 札に出す内容(帯の字は、種別の略称。色は、種別の色の表から)
  const pinProps = (train: LiveTrainPos) => ({
    label: bandLabelOf(train.trainType),
    color: typeStyleOf(train.trainType).hex,
    direction: train.direction,
    delayMinutes: train.delayMinutes,
    passing: train.isStopStation === false,
    crowd: train.crowdNow,
  });

  // 1本・2本の札(線の左側)。同じ駅・駅間に2本いるときは、優等種別が左、下等種別が右に並ぶ(画面外にはみ出さない)
  const renderLeftTrainIcon = (
    train: LiveTrainPos,
    index: number = 0,
    total: number = 1
  ) => {
    const isSelected = selectedTrain?.id === train.id;
    // 線路のX座標: -24px / 駅ノード: -31px。札(幅38px)の右端が -36px より左にあれば、線路・ノードを跨がない
    const centerPos = trainIconCenter(total, index);

    return (
      <button
        key={train.id}
        onClick={(e) => {
          e.stopPropagation();
          setSelectedGroup(null);
          setSelectedTrain(isSelected ? null : train);
          setSelectedStation(null); // 駅のシートが開いていたら閉じる(2枚が重ならないように)
        }}
        style={{ left: `${centerPos}px` }}
        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex flex-col items-center cursor-pointer transition-all ${
          isSelected ? 'scale-115 ring-2 ring-[#5B21B6] rounded-xl p-0.5 bg-purple-50/80 shadow-md z-30' : 'hover:scale-105'
        }`}
        title={`${train.trainType} ${train.destination}行 (${train.delayMinutes > 0 ? `+${train.delayMinutes}分遅れ` : '定時'})`}
        aria-label={`${train.trainType} ${train.destination}行き`}
      >
        <TrainPin {...pinProps(train)} />
      </button>
    );
  };

  // 3本以上の札は、1枚に束ねる(後ろにずらした札の枚数で、本数を表す)。押すと、重なっている列車すべてのカードが、1つのシートに出る
  const renderBundle = (trains: LiveTrainPos[], key: string) => {
    const isSelected = !!selectedGroup && selectedGroup.length === trains.length && selectedGroup.every((t, i) => t.id === trains[i].id);
    return (
      <button
        key={key}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setSelectedStation(null);
          if (isSelected) return clearTrainSelection();
          if (!isLaunched()) {
            // 公開前の古い詳細は、1本ずつ。先頭(いちばん優等)の列車を開く
            setSelectedGroup(null);
            setSelectedTrain(trains[0]);
            return;
          }
          setSelectedTrain(null);
          setSelectedGroup(trains);
        }}
        style={{ left: `${trainIconCenter(trains.length, 0)}px` }}
        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex flex-col items-center cursor-pointer transition-all ${
          isSelected ? 'ring-2 ring-[#5B21B6] rounded-xl p-0.5 bg-purple-50/80 shadow-md z-30' : 'hover:scale-105'
        }`}
        title={`この場所に ${trains.length} 本の列車`}
        aria-label={`${trains.length}本の列車が重なっています。先頭は ${trains[0].trainType} ${trains[0].destination}行き`}
      >
        <TrainPinBundle pins={trains.map(pinProps)} />
      </button>
    );
  };

  // 同じ駅・駅間の札を並べる: 3本以上は束ねる。1本・2本は、横に並べる
  const renderTrainsSlot = (trains: LiveTrainPos[], key: string) =>
    isBundle(trains.length) ? renderBundle(trains, `${key}-bundle`) : trains.map((train, tIdx) => renderLeftTrainIcon(train, tIdx, trains.length));

  // 札が重ならないための、列(駅の行・駅間)の最低の高さ。札の高さ(遅れ・通過の札を含む)+余白。束ねた札は、先頭の札と、ずらしではみ出すぶん
  const slotHeight = (trains: LiveTrainPos[], base: number): number => {
    const opts = (t: LiveTrainPos) => ({ delayed: t.delayMinutes > 0, passing: t.isStopStation === false });
    if (isBundle(trains.length)) return Math.max(base, bundleHeight(opts(trains[0]), trains.length) + 10);
    return trains.reduce((h, t) => Math.max(h, pinHeight(opts(t)) + 10), base);
  };

  // 有料の特急の詳細の「空席を予約画面で見る」(1本のシートも、束ねたシートのカードも、同じ)
  const reservationOf = (train: LiveTrainPos) =>
    onOpenReservation && train.paid
      ? () => {
          const key = visibleExpressKeys().find((k) => EXPRESS_TYPES[k].typeName === train.typeName);
          if (!key || !train.trainNo) return;
          const stops = (train.rows ?? []).filter((r) => !r.pass);
          // 直通の特急(めぐり)は、2つの路線にまたがる全体の始発と終着(東京〜日立)で、予約を開く
          const ends = getExpressTrainEnds(key, train.trainNo);
          const boarding = ends?.from ?? stops[0]?.stationName;
          const destination = ends?.to ?? stops[stops.length - 1]?.stationName;
          const ok = !!boarding && !!destination && boarding !== destination;
          onOpenReservation({ key: Date.now(), expressType: key, boarding: ok ? boarding : undefined, destination: ok ? destination : undefined, trainCode: train.trainNo });
        }
      : undefined;

  // 路線を切り替える(直通先の札から)
  const switchLine = (lineId: string) => {
    setActiveLineId(lineId);
    clearTrainSelection();
    setSelectedStation(null);
  };

  return (
    <div
      className="min-h-screen bg-[#F9F8FD] text-[#221C35] pb-24 max-w-md pc:max-w-[960px] mx-auto relative font-sans pc:flex pc:items-start pc:overflow-x-clip pc:bg-transparent"
      onClick={(e) => {
        // 何もないところをタップしたら、選んだ列車(枠と赤い三角)を外す。列車・札・ボタンと、下の詳細のシートは、そのまま
        const t = e.target as HTMLElement;
        if (t.closest('button, a, input, select, textarea, [role="button"]')) return;
        if (detailCardRef.current?.contains(t)) return;
        clearTrainSelection();
      }}
    >
      {/* 左の列(PC の幅): 路線のタブ+図 */}
      <div className={`pc:w-[432px] pc:bg-[#F9F8FD] pc:shrink-0 pc:transition-transform pc:duration-300 pc:ease-out motion-reduce:transition-none ${detailOpen ? 'pc:translate-x-0' : 'pc:translate-x-[264px]'}`}>
      {/* Top Header Bar */}
      <div className="sticky top-0 z-30 bg-white border-b border-[#E6E2EE] shadow-2xs pc:static">
        <div className="p-3 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#221C35]">列車走行位置</h2>
          </div>
          <button
            onClick={() => performResetAndSet(true)}
            disabled={isResetting}
            className="flex items-center gap-1 text-xs font-bold text-[#5B21B6] bg-purple-50 hover:bg-purple-100 border border-purple-200 px-2.5 py-1 rounded-full transition-all cursor-pointer active:scale-95 disabled:opacity-50"
            title="走行位置をリセットして再設置"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
            <span>位置リセット</span>
          </button>
        </div>

        {/* Reset Notice Banner */}
        {showResetNotice && (
          <div className="bg-gradient-to-r from-purple-600 to-pink-600 text-white text-xs font-bold px-3 py-1.5 text-center animate-fade-in flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>走行位置をリセットし、現在時刻に再設置しました</span>
          </div>
        )}

        {/* Instant Delay Alert Banner */}
        {latestDelayNotice && (
          <div className="bg-amber-500 text-white text-xs font-bold px-3 py-2 flex items-center justify-between gap-2 shadow-sm animate-fadeIn">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-100 animate-pulse" />
              <span className="truncate">{latestDelayNotice}</span>
            </div>
            <button
              onClick={() => setLatestDelayNotice(null)}
              className="p-1 hover:bg-amber-600 rounded text-white shrink-0 cursor-pointer"
              title="閉じる"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. Line Switcher Tabs (4 Lines: 神埼線 / 神埼高速線 / 埼千環状線 / 土浦線) */}
        <div className="flex items-center gap-1 px-2 overflow-x-auto scrollbar-none border-t border-[#F0EEF6]">
          {LINES_DATA.map((line) => {
            const isActive = activeLineId === line.id;
            return (
              <button
                key={line.id}
                onClick={() => {
                  setActiveLineId(line.id);
                  clearTrainSelection();
                }}
                className={`px-3 py-2 text-xs font-bold transition-all relative whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  isActive ? 'text-[#5B21B6]' : 'text-[#6B6380] hover:text-[#221C35]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: line.color }}
                />
                <span>{line.name}</span>
                {isActive && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#5B21B6] rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* 2. Direction Switcher Segment Switch (パープルの丸みのあるスイッチ) */}
        <div className="p-3 bg-[#F4F3F8]">
          <div className="bg-[#E6E2EE]/60 p-1 rounded-xl flex items-center gap-1">
            <button
              onClick={() => {
                setDirection(1);
                clearTrainSelection();
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                direction === 1
                  ? 'bg-[#5B21B6] text-white shadow-xs'
                  : 'text-[#6B6380] hover:text-[#221C35]'
              }`}
            >
              {activeLine.direction1}
            </button>
            <button
              onClick={() => {
                setDirection(2);
                clearTrainSelection();
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                direction === 2
                  ? 'bg-[#5B21B6] text-white shadow-xs'
                  : 'text-[#6B6380] hover:text-[#221C35]'
              }`}
            >
              {activeLine.direction2}
            </button>
          </div>
        </div>
      </div>

      {/* Main Realtime Railway Map Schematic */}
      <div className="p-4 relative">
        {(() => {
          const dis = disruptionManager.getLineDisruption(activeLineId);
          if (!dis || dis.statusType === 'normal') return null;
          const label =
            dis.statusType === 'suspended'
              ? '運転見合わせ中'
              : dis.statusType === 'partially_suspended'
              ? '一部区間で運休中'
              : '遅延が発生しています';
          const dirLabel = dis.targetDirection === 'up' ? '（上り線）' : dis.targetDirection === 'down' ? '（下り線）' : '';
          return (
            <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 space-y-0.5">
              <div className="font-bold">
                {label}
                {dirLabel}（{dis.section || '全線'}）
              </div>
            </div>
          );
        })()}
        <p className="text-[11px] text-[#857D99] leading-relaxed">
          ※列車位置と遅れは模擬ダイヤに基づく表示です(実在の運行ではありません)。
        </p>
        {diaState === 'loading' && (
          <p className="mt-1 text-[11px] text-[#716986]">時刻表を読み込み中…</p>
        )}
        {diaState === 'error' && (
          <div className="mt-1 flex items-center gap-2 text-[11px] text-rose-700">
            <span>時刻表を読み込めませんでした。</span>
            <button
              type="button"
              onClick={() => setDiaRetry((n) => n + 1)}
              className="px-2 py-0.5 rounded bg-[#5B21B6] text-white font-bold cursor-pointer"
            >
              再読み込み
            </button>
          </div>
        )}
        <div className="relative border-l-2 border-[#D1C9E3] ml-20 pl-6 space-y-7 my-2">
          {displayStations.map((st, idx) => {
            // Find all trains at this station (sorted by express rank so express stays on left, local stays on right)
            const rawTrainsAtStation = liveTrains.filter(
              (t) => t.stationId === st.id && !t.isBetween
            );
            const trainsAtStation = [...rawTrainsAtStation].sort(
              (a, b) => trainRank(b.trainType) - trainRank(a.trainType)
            );

            // Find all trains between this station and next (sorted by express rank)
            const rawTrainsBetween = liveTrains.filter(
              (t) => t.stationId === st.id && t.isBetween
            );
            const trainsBetween = [...rawTrainsBetween].sort(
              (a, b) => trainRank(b.trainType) - trainRank(a.trainType)
            );

            // 直通のある乗換駅: 直通先の路線の札(駅の下に、線から分かれて出す)
            const throughLineId = throughLineAt(activeLineId, st.name);
            const throughLine = throughLineId ? LINES_DATA.find((l) => l.id === throughLineId) : undefined;
            // 札が重ならない高さ(札のある行・駅間は、札の高さを取る)
            const stationMinH = slotHeight(trainsAtStation, 48);
            const betweenBase = activeLineId === 'saichi_loop' && idx === displayStations.length - 1 ? 36 : throughLine ? 44 : 24;
            const betweenMinH = slotHeight(trainsBetween, betweenBase);

            return (
              <React.Fragment key={st.id}>
                {/* Station Node Row */}
                <div className="relative flex items-center justify-between pr-2" style={{ minHeight: stationMinH }}>
                  {/* Circle Node on Vertical Line */}
                  <div className="absolute -left-[31px] w-3.5 h-3.5 rounded-full bg-white border-2 border-[#857D99] shadow-2xs z-10" />

                  {/* LEFT SIDE: Train Icons with directional triangle & delay indicator */}
                  {renderTrainsSlot(trainsAtStation, `${st.id}-at`)}

                  {/* Left Station Info (Station Name + Sub-row for Transfers) */}
                  <div className="flex flex-col justify-center min-w-0 py-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStation({ name: st.name, code: st.code, transfers: st.transfers });
                        clearTrainSelection();
                      }}
                      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 hover:opacity-80 transition-opacity cursor-pointer group text-left"
                      title={`${st.name}の乗り換え・駅情報を見る`}
                    >
                      {/* Station Code Badge */}
                      {st.code && (
                        <span className="text-[10px] font-bold font-mono px-1.5 py-0.2 rounded bg-[#EFE8FA] text-[#5B21B6] border border-[#5B21B6]/20 shrink-0">
                          {st.code}
                        </span>
                      )}

                      <span className="text-sm font-bold text-[#221C35] group-hover:text-[#5B21B6] leading-tight">
                        {st.name}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#5B21B6] group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>

                    {/* Transfers Badges in a sub-row to prevent horizontal overlap with right train badges */}
                    {st.transfers && (
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        {st.transfers.map((tr) => (
                          <span
                            key={tr}
                            className="text-[9px] font-bold px-1 py-0.5 rounded bg-[#E6E2EE] text-[#6B6380] leading-none whitespace-nowrap shrink-0"
                          >
                            {tr}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Between Stations Segment (If train is moving between stations) */}
                {(idx < displayStations.length - 1 || activeLineId === 'saichi_loop') && (
                  <div className="relative flex items-center" style={{ height: betweenMinH }}>
                    {/* 直通先の路線の札: 線から1本分かれて、右に出す。押すと、その路線の列車位置へ */}
                    {throughLine && (
                      <div className="absolute -left-[26px] right-0 top-0 h-5 flex items-end pointer-events-none">
                        <div className="flex-1 h-full border-l-2 border-b-2 rounded-bl-[14px]" style={{ borderColor: throughLine.color }} />
                        <button
                          type="button"
                          onClick={() => switchLine(throughLine.id)}
                          className="pointer-events-auto translate-y-1/2 flex items-center gap-0.5 rounded-full border-[1.5px] bg-white pl-2.5 pr-1.5 py-0.5 text-[11px] font-extrabold leading-tight whitespace-nowrap cursor-pointer active:scale-95"
                          style={{ borderColor: THROUGH_STYLE[throughLine.id]?.color ?? throughLine.color, color: THROUGH_STYLE[throughLine.id]?.text ?? '#4A4360' }}
                          title={`${throughLine.name}の列車位置を見る`}
                        >
                          {throughLine.name}
                          <ChevronRight className="w-3 h-3" strokeWidth={3} />
                        </button>
                      </div>
                    )}
                    {/* 環状線の一番下: 新宿から東京へ戻る区間(東京は一番上に戻る) */}
                    {activeLineId === 'saichi_loop' && idx === displayStations.length - 1 && (
                      <span className="text-[10px] font-bold text-[#857D99]">↩ 東京へ（環状線）</span>
                    )}
                    {/* LEFT SIDE: Train Icons between stations */}
                    {renderTrainsSlot(trainsBetween, `${st.id}-between`)}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      </div>
      {/* 右の列(PC の幅): 詳細(選んだ列車・重なった列車・駅)。スマホでは、これまでどおり、下から出るシート */}
      <div className={`pc:w-[480px] pc:ml-6 pc:shrink-0 pc:sticky pc:top-16 pc:pt-4 pc:space-y-3 pc:transition-all pc:duration-300 pc:ease-out motion-reduce:transition-none ${detailOpen ? 'pc:translate-x-0 pc:opacity-100' : 'pc:translate-x-full pc:opacity-0 pc:pointer-events-none'}`}>
      {/* Station Transfer Guide Sheet (駅の乗り換え情報カード - 列車詳細と同等のボトムシート表示) */}
      {shownStation && (
        <div
          ref={(el) => {
            detailCardRef.current = el;
            stationSheetDrag.contentRef(el);
          }}
          style={stationSheetDrag.style}
          className="fixed bottom-14 left-0 right-0 max-w-md mx-auto z-40 bg-white border-t border-[#E6E2EE] rounded-t-2xl shadow-xl p-3 space-y-2 animate-slideUp max-h-[45vh] overflow-y-auto overscroll-contain pc:animate-none pc:static pc:max-w-none pc:mx-0 pc:border pc:rounded-2xl pc:max-h-[calc(100vh-11rem)]"
        >
          {/* つまみ: 下に引く(または押す)と閉じる */}
          <div
            {...stationSheetDrag.handleProps}
            className="w-full py-3 -my-1 flex items-center justify-center cursor-grab active:cursor-grabbing group rounded-t-xl select-none pc:hidden"
            role="button"
            aria-label="閉じる"
          >
            <div className="w-12 h-1.5 bg-[#D1C9E3] group-hover:bg-[#5B21B6] rounded-full transition-colors" />
          </div>

          {/* 閉じる(PC の幅だけ。つまみの代わり) */}
          <div className="hidden pc:flex justify-end">
            <button
              type="button"
              onClick={() => setSelectedStation(null)}
              className="p-1.5 rounded-lg text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <LocationStationDetailCard
            stationInfo={shownStation}
          />
        </div>
      )}

      {/* 束ねた札を押したとき: 重なっている列車すべての詳細を、列車ごとのカードで縦に並べる(長いときは、シートの中だけスクロール) */}
      {shownGroup && isLaunched() && (
        <div
          ref={detailCardRef}
          style={trainSheetDrag.style}
          className="fixed bottom-14 left-0 right-0 max-w-md mx-auto z-40 bg-white border-t border-[#E6E2EE] rounded-t-2xl shadow-lg p-4 space-y-3 animate-slideUp pc:animate-none pc:static pc:max-w-none pc:mx-0 pc:border pc:rounded-2xl"
        >
          {/* つまみ: 下に引く(または押す)と閉じる */}
          <div
            {...trainSheetDrag.handleProps}
            className="w-full py-3 -mt-3 flex items-center justify-center cursor-grab active:cursor-grabbing group rounded-t-xl select-none pc:hidden"
            role="button"
            aria-label="閉じる"
          >
            <div className="w-12 h-1.5 bg-[#D1C9E3] group-hover:bg-[#5B21B6] rounded-full transition-colors" />
          </div>
          {/* 閉じる(PC の幅だけ。つまみの代わり) */}
          <div className="hidden pc:flex justify-end">
            <button
              type="button"
              onClick={clearTrainSelection}
              className="p-1.5 rounded-lg text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div ref={trainSheetDrag.contentRef} className="max-h-[62vh] pc:max-h-[calc(100vh-17rem)] overflow-y-auto overscroll-contain -mx-1 px-1 space-y-5">
            {shownGroup.map((t, i) => (
              <TrainDetailV2
                key={t.id}
                train={t}
                lineName={activeLine.name}
                onOpenLine={switchLine}
                onOpenReservation={reservationOf(t)}
                embedded
                collapsibleStops
                stopsDefaultOpen={i === 0}
              />
            ))}
          </div>
        </div>
      )}

      {/* Bottom Sheet / Active Selected Train Details Panel */}
      {shownTrain && (
        <div
          ref={detailCardRef}
          style={trainSheetDrag.style}
          className="fixed bottom-14 left-0 right-0 max-w-md mx-auto z-40 bg-white border-t border-[#E6E2EE] rounded-t-2xl shadow-lg p-4 space-y-3 animate-slideUp pc:animate-none pc:static pc:max-w-none pc:mx-0 pc:border pc:rounded-2xl"
        >
          {/* つまみ: 下に引く(または押す)と閉じる */}
          <div
            {...trainSheetDrag.handleProps}
            className="w-full py-3 -mt-3 flex items-center justify-center cursor-grab active:cursor-grabbing group rounded-t-xl select-none pc:hidden"
            role="button"
            aria-label="閉じる"
          >
            <div className="w-12 h-1.5 bg-[#D1C9E3] group-hover:bg-[#5B21B6] rounded-full transition-colors" />
          </div>

          {/* 閉じる(PC の幅だけ。つまみの代わり) */}
          <div className="hidden pc:flex justify-end">
            <button
              type="button"
              onClick={clearTrainSelection}
              className="p-1.5 rounded-lg text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {isLaunched() ? (
            <TrainDetailV2
              train={shownTrain}
              lineName={activeLine.name}
              onOpenLine={switchLine}
              contentRef={trainSheetDrag.contentRef}
              onOpenReservation={reservationOf(shownTrain)}
            />
          ) : (
          <>
          {/* Train Top Info Line */}
          <div className="flex items-center justify-between pt-0.5">
            <div className="flex items-center gap-2">
              {(() => {
                const badgeBg = `${typeStyleOf(shownTrain.trainType).solid} text-white`;
                return (
                  <span className={`text-xs font-bold px-2.5 py-0.5 rounded-md ${badgeBg}`}>
                    {shownTrain.trainType}
                  </span>
                );
              })()}
              <span className="text-base font-bold text-[#221C35]">
                <DestinationLabel destination={shownTrain.destination} original={shownTrain.originalDestination} />
              </span>
              {shownTrain.timetable.length > 0 && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-900 border border-purple-200 shrink-0">
                  始発: {shownTrain.timetable[0].stationName}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-bold bg-[#F4F3F8] text-[#221C35] px-2.5 py-1 rounded-xl border border-[#E6E2EE]">
                {shownTrain.carCount}両
              </span>
            </div>
          </div>

          {/* いまの混雑(公開後だけ) */}
          {shownTrain.crowdNow && crowdInfo(shownTrain.crowdNow) && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-[#6B6380]">いまの混雑</span>
              <span
                className="text-[11px] font-black px-2.5 py-1 rounded-lg border border-black/10 whitespace-nowrap"
                style={{ background: crowdInfo(shownTrain.crowdNow)!.color, color: crowdInfo(shownTrain.crowdNow)!.text }}
              >
                {crowdInfo(shownTrain.crowdNow)!.label}
              </span>
              <span className="text-[10px] text-[#857D99]">(乗車率の目安 {crowdInfo(shownTrain.crowdNow)!.range})</span>
            </div>
          )}

          {/* Interactive Pull-down / Accordion Section (今後の停車駅時刻表) */}
          <div className="bg-[#F9F8FD] rounded-xl border border-[#E6E2EE] overflow-hidden">
            {/* Accordion Toggle Header */}
            <button
              type="button"
              onClick={() => setIsAccordionOpen(!isAccordionOpen)}
              className="w-full px-3 py-2.5 bg-[#EFE8FA]/60 hover:bg-[#EFE8FA] flex items-center justify-between text-xs font-bold text-[#5B21B6] cursor-pointer transition-colors border-b border-[#E6E2EE]"
            >
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#5B21B6]" />
                <span>今後の停車駅・所定/見込み時刻</span>
              </div>
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#6B6380]">
                <span>{isAccordionOpen ? 'たたむ' : '開く'}</span>
                {isAccordionOpen ? <ChevronUp className="w-4 h-4 text-[#5B21B6]" /> : <ChevronDown className="w-4 h-4 text-[#5B21B6]" />}
              </div>
            </button>

            {/* Accordion Collapsible Content */}
            {isAccordionOpen && (
              <div className="p-3 space-y-2 animate-fadeIn">
                {(() => {
                  // 現在位置より過去（過ぎた駅）を除外し、今後の停車駅のみフィルタリング
                  const currentStationIdx = displayStations.findIndex((s) => s.id === shownTrain.stationId);
                  
                  const futureTimetable = shownTrain.timetable.filter((item) => {
                    const itemStIdx = displayStations.findIndex((s) => s.name === item.stationName);
                    if (currentStationIdx === -1 || itemStIdx === -1) return true;
                    if (shownTrain.direction === 1) {
                      return itemStIdx >= currentStationIdx;
                    } else {
                      return itemStIdx <= currentStationIdx;
                    }
                  });

                  return (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex items-center justify-between text-[10px] font-bold text-[#857D99] pb-1 border-b border-[#E6E2EE]">
                        <span>停車駅</span>
                        <div className="flex items-center gap-6">
                          <span>所定時刻</span>
                          <span>見込み</span>
                        </div>
                      </div>

                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1 scrollbar-thin">
                        {futureTimetable.length > 0 ? (
                          futureTimetable.map((item, i) => (
                            <div key={i} className="flex items-center justify-between text-xs font-bold py-1 border-b border-[#E6E2EE]/40 last:border-none">
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-[#5B21B6]" />
                                <span className="text-[#221C35]">{item.stationName}</span>
                                {item.crowd && crowdInfo(item.crowd) && (
                                  <span
                                    className="text-[9px] font-black px-1.5 py-0.5 rounded border border-black/10 whitespace-nowrap"
                                    style={{ background: crowdInfo(item.crowd)!.color, color: crowdInfo(item.crowd)!.text }}
                                    title={`この駅を出たあとの混雑の目安: ${crowdInfo(item.crowd)!.label}`}
                                  >
                                    {crowdInfo(item.crowd)!.short}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-8 font-mono">
                                <span className="text-[#6B6380]">{item.scheduledTime}</span>
                                <span className="text-[#5B21B6]">{item.estimatedTime}</span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="text-center text-xs text-[#857D99] py-3">
                            まもなく終点に到着します
                          </div>
                        )}
                      </div>
                      {futureTimetable.some((item) => item.crowd) && (
                        <p className="text-[10px] text-[#857D99] leading-relaxed pt-1">
                          ※色つきの言葉は、その駅を出たあとの区間の混雑の目安です。遅れている列車は、人がたまるので、1段階高く見せています。
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
          </>
          )}
        </div>
      )}
      </div>
    </div>
  );
};
