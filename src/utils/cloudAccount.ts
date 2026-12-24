// NIZAKI 2.0: アカウントのデータ(ポイント・クーポン・ミステリー・予約の履歴)を、クラウド(GAS)で持つための通信。
// 公開日まで、アプリは、ここを使わない(isLaunched() の内側だけ)。
import { callGas } from './accountApi';
import { renewSessionToken } from './sessionToken';
import type { DailyStationStatus } from './dailyStation';
import { PointHistoryItem, OrderHistoryItem } from '../types';

export interface MysteryStamp {
  stageNumber: number;
  stationId: string;
  stationName: string;
  stampedAt: string;
}

export interface MysteryProgress {
  stage: number;
  stamps: MysteryStamp[];
  cleared: boolean;
}

// 乗車済みの予約(乗車記録・マイレージの元になる)
export interface RideRecord {
  orderId: string;
  trainName: string;
  boardingStation: string;
  destinationStation: string;
  reservedDate: string;
  departureTime: string;
  seatType: string;
  totalPrice: number;
}

export interface CloudAccount {
  balance: number;
  history: PointHistoryItem[];
  usedCoupons: string[];
  claimedEvents: string[]; // 受け取り済みの1回限りの報酬('launch2' など)。古い保存データには無い
  eventTareCleared: boolean; // 公開記念イベントのごほうびを受け取り済みか(サーバーが決める)
  eventTareJoinedAt: number | null; // 公開記念イベントに参加した時刻(ミリ秒。サーバーの時刻。未参加は null)
  dailyStation?: DailyStationStatus; // 「今日の一駅」を今日受け取ったか(対応前のサーバーは返さない)
  dailyStationDates?: string[]; // 「今日の一駅」を受け取った日の一覧(対応前のサーバーは返さない)
  mystery: MysteryProgress;
  orders: OrderHistoryItem[];
  rides: RideRecord[];
  mileageRank?: ServerMileageRank; // サーバーが数えた累計の営業キロ・ランク・還元率(対応前のサーバーは返さない)
  migrated: boolean;
}

export interface ServerMileageRank {
  km: number;
  rank: string;
  percent: number;
}

// 端末にある、これまでのデータ(初めてのログインで、サーバーへ1回だけ引き継ぐ)
export interface LocalAccountData {
  balance?: number;
  eventRewards: string[]; // 'stage1'〜'stage3'(神埼奇譚の各幕)・'mashin'(ミステリートレイン完全制覇)
  redeemedCodes: string[];
  usedCoupons: string[];
  mystery: MysteryProgress | null;
}

// 画面が付けるポイントの題名を、サーバーの報酬の名前にする(対象でなければ null)
export const rewardIdFromTitle = (title?: string | null): string | null => {
  if (!title) return null;
  const m = /神埼奇譚 第(\d+)幕解明報奨/.exec(title);
  if (m) return `stage${m[1]}`;
  if (title === 'ミステリートレイン完全制覇') return 'mashin';
  return null;
};

// 端末の保存先(これまでのアプリと同じ名前)
export const pointStoragePrefix = (email?: string | null): string | null => {
  if (!email) return null;
  const sanitized = email.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  return `kanzaki_npoint_${sanitized}`;
};

export const MYSTERY_KEYS = {
  stage: 'kanzaki_mystery_stage',
  stamps: 'kanzaki_mystery_stamps',
  cleared: 'kanzaki_mystery_cleared',
};
export const DEVICE_COUPON_KEY = 'kanzaki_used_coupons';
// ミステリーの進行と、AYAMI300などの使用済みクーポンは、これまで端末に1つだけ保存されていた(アカウントごとではない)。
// 別のアカウントに混ざらないよう、いま端末の保存先が、どの会員のものかを覚えておく。
export const DEVICE_OWNER_KEY = 'nizaki_device_owner';

export const readDeviceOwner = (): string | null => {
  try {
    return localStorage.getItem(DEVICE_OWNER_KEY);
  } catch {
    return null;
  }
};

export const writeDeviceOwner = (memberId: string) => {
  try {
    localStorage.setItem(DEVICE_OWNER_KEY, memberId);
  } catch {
    // 書けなくても、そのまま使える
  }
};

// 2つのミステリーの進行を、足し合わせる(幕は進む方、スタンプは両方、制覇はどちらかが済んでいれば済み)
export const mergeMysteryProgress = (a: MysteryProgress, b: MysteryProgress): MysteryProgress => {
  const stamps = [...a.stamps];
  b.stamps.forEach((s) => {
    if (!stamps.some((x) => x.stageNumber === s.stageNumber)) stamps.push(s);
  });
  stamps.sort((x, y) => x.stageNumber - y.stageNumber);
  return { stage: Math.max(a.stage, b.stage), stamps, cleared: a.cleared || b.cleared };
};

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};

// 端末のミステリーの進行を読む(無ければ null)
export const readLocalMystery = (): MysteryProgress | null => {
  try {
    const stageRaw = localStorage.getItem(MYSTERY_KEYS.stage);
    const stamps = readJson<MysteryStamp[]>(MYSTERY_KEYS.stamps, []);
    const cleared = localStorage.getItem(MYSTERY_KEYS.cleared) === 'true';
    if (stageRaw === null && stamps.length === 0 && !cleared) return null;
    const stage = Math.min(3, Math.max(1, parseInt(stageRaw || '1', 10) || 1));
    return { stage, stamps: Array.isArray(stamps) ? stamps : [], cleared };
  } catch {
    return null;
  }
};

// クラウドのミステリーの進行を、端末の保存先へ写す(画面は、これまでどおり端末の保存先を読む)
export const writeLocalMystery = (m: MysteryProgress) => {
  try {
    localStorage.setItem(MYSTERY_KEYS.stage, String(m.stage));
    localStorage.setItem(MYSTERY_KEYS.stamps, JSON.stringify(m.stamps));
    localStorage.setItem(MYSTERY_KEYS.cleared, m.cleared ? 'true' : 'false');
  } catch {
    // 書けなくても、画面の中では、そのまま使える
  }
};

// 端末にある、これまでのデータを集める(この端末にデータが無ければ balance が無い=ウェルカムボーナスになる)
export const collectLocalData = (email?: string | null, memberId?: string | null): LocalAccountData => {
  const prefix = pointStoragePrefix(email);
  // 端末に1つだけの保存先(ミステリー・AYAMI300など)は、持ち主がまだ決まっていないか、この会員のときだけ、渡す
  const owner = readDeviceOwner();
  const deviceIsMine = owner === null || owner === memberId;
  const data: LocalAccountData = { eventRewards: [], redeemedCodes: [], usedCoupons: [], mystery: deviceIsMine ? readLocalMystery() : null };
  if (!prefix) return data;

  try {
    const bal = localStorage.getItem(`${prefix}_balance`);
    if (bal !== null && Number.isFinite(parseInt(bal, 10))) data.balance = Math.max(0, parseInt(bal, 10));
  } catch {
    // 読めなければ、なし
  }
  readJson<string[]>(`${prefix}_event_rewards`, []).forEach((title) => {
    const id = rewardIdFromTitle(String(title));
    if (id && !data.eventRewards.includes(id)) data.eventRewards.push(id);
  });
  data.redeemedCodes = readJson<string[]>(`${prefix}_redeemed_codes`, []).filter((c) => typeof c === 'string');
  data.usedCoupons = [
    ...readJson<string[]>(`${prefix}_used_delivery_coupons`, []),
    ...(deviceIsMine ? readJson<string[]>(DEVICE_COUPON_KEY, []) : []),
  ].filter((c) => typeof c === 'string');
  return data;
};

interface RawAccount {
  balance: number;
  migrated: boolean;
  history: { date: string; title: string; points: number; kind: string }[];
  usedCoupons: string[];
  claimedEvents?: string[];
  eventTareCleared?: boolean;
  eventTareJoinedAt?: number | null;
  dailyStation?: DailyStationStatus;
  dailyStationDates?: string[];
  mystery: MysteryProgress;
  orders: OrderHistoryItem[];
  rides?: RideRecord[];
  mileageRank?: ServerMileageRank | null;
}

const HISTORY_TYPE: Record<string, PointHistoryItem['type']> = {
  welcome: 'coupon',
  migration: 'coupon',
  code: 'coupon',
  event: 'stamp',
  reservation: 'reservation',
  delivery: 'reservation',
  cancel: 'reservation',
  spend: 'reservation',
  daily: 'reservation', // 今日の一駅(マイページの「イベント」には混ぜない)
  rank: 'reservation', // ランク改定記念・ランクアップボーナス(同じく、混ぜない)
};

// ランクの改定の基準を残すための目印の行(GAS の名札 rank:base。0pt で、題名はランクの番号 0〜4)は、履歴に出さない。
// サーバーでも除いているが、本番の返事に入っていたので、アプリでも除く。種類(kind)が違っていても隠れるように、題名でも見る
export const isRankBaseMarker = (h: { points: number; title: unknown; kind?: string }): boolean =>
  Number(h.points) === 0 && (h.kind === 'rankbase' || /^[0-4]$/.test(String(h.title).trim()));

const toAccount = (raw: RawAccount): CloudAccount => ({
  balance: raw.balance,
  migrated: raw.migrated,
  // ウェルカムと引き継ぎは、マイページの「イベント」に混ざらないよう、id の頭を pt_init_ にする
  history: raw.history.filter((h) => !isRankBaseMarker(h)).map((h, i) => ({
    id: `${h.kind === 'welcome' || h.kind === 'migration' ? 'pt_init_' : 'pt_'}cloud_${i}_${h.date}`,
    title: h.title,
    date: h.date,
    points: h.points,
    type: HISTORY_TYPE[h.kind] || 'reservation',
  })),
  usedCoupons: raw.usedCoupons,
  claimedEvents: raw.claimedEvents ?? [],
  eventTareCleared: raw.eventTareCleared ?? false,
  eventTareJoinedAt: typeof raw.eventTareJoinedAt === 'number' && raw.eventTareJoinedAt > 0 ? raw.eventTareJoinedAt : null,
  dailyStation: raw.dailyStation && typeof raw.dailyStation.date === 'string' ? { date: raw.dailyStation.date, claimed: !!raw.dailyStation.claimed } : undefined,
  dailyStationDates: Array.isArray(raw.dailyStationDates) ? raw.dailyStationDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : undefined,
  mystery: raw.mystery,
  orders: raw.orders,
  rides: raw.rides ?? [],
  mileageRank:
    raw.mileageRank && Number.isFinite(raw.mileageRank.km) && raw.mileageRank.percent >= 3 && raw.mileageRank.percent <= 7
      ? { km: raw.mileageRank.km, rank: String(raw.mileageRank.rank), percent: raw.mileageRank.percent }
      : undefined,
});

interface CloudResponse {
  status: 'success' | 'error';
  message?: string;
  code?: string;
  alreadyUsed?: boolean;
  account?: RawAccount;
  added?: boolean;
  points?: number;
  balance?: number;
  mystery?: MysteryProgress;
  joinedAt?: number;
  date?: string;
  sessionToken?: string;
}

const post = async (action: string, payload: Record<string, unknown>): Promise<CloudResponse> =>
  (await callGas(action, payload)) as unknown as CloudResponse;

export class CloudSessionError extends Error {}

export const syncAccount = async (sessionToken: string, local: LocalAccountData | null): Promise<CloudAccount> => {
  const res = await post('syncAccount', { sessionToken, local });
  if (res.status !== 'success' || !res.account) {
    if (res.code === 'session') throw new CloudSessionError(res.message || 'ログインの有効期限が切れています。');
    throw new Error(res.message || '同期できませんでした。');
  }
  if (typeof res.sessionToken === 'string') renewSessionToken(sessionToken, res.sessionToken); // 対応前の GAS は返さない
  return toAccount(res.account);
};

// 「今日の一駅」の10pt。日付と、受け取り済みかは、サーバーが決める。
// 対応前の GAS は、知らない命令を status: 'ignored' で返すので、success 以外は、受け取れていないとして扱う
export type DailyStationClaim = { ok: true; added: boolean; balance: number; date: string } | { ok: false; message: string };

export const claimDailyStationApi = async (sessionToken: string): Promise<DailyStationClaim> => {
  const res = await post('claimDailyStation', { sessionToken });
  if (res.status !== 'success' || typeof res.date !== 'string') {
    return { ok: false, message: res.message || 'いまは受け取れません。しばらくしてから、もう一度お試しください。' };
  }
  return { ok: true, added: !!res.added, balance: res.balance ?? 0, date: res.date };
};

export const earnEventReward = async (sessionToken: string, rewardId: string) => {
  const res = await post('earnEventReward', { sessionToken, rewardId });
  if (res.status !== 'success') throw new Error(res.message || '報酬を受け取れませんでした。');
  return { added: !!res.added, points: res.points ?? 0, balance: res.balance ?? 0 };
};

// 公開記念イベントのごほうび(350pt)を、サーバーに判定してもらって受け取る。送るのは、予約番号だけ(額は、サーバーが決める)。
// ログイン証のある会員だけが呼ぶ(デモ会員は、画面の中だけ)。
// reason: notYet=まだ対象ではない / locked=試した回数が多い(約10分あけて) / busy=混み合っている / session=ログインの有効期限切れ / error=ほか
export type EventTareResult =
  | { ok: true; added: boolean; points: number; balance: number }
  | { ok: false; reason: 'notYet' | 'locked' | 'busy' | 'session' | 'error'; message: string };

export const claimEventTare = async (sessionToken: string, orderId: string): Promise<EventTareResult> => {
  const res = await post('claimEventTare', { sessionToken, orderId });
  if (res.status === 'success') return { ok: true, added: !!res.added, points: res.points ?? 0, balance: res.balance ?? 0 };
  const message = res.message || 'ごほうびを受け取れませんでした。';
  if (res.code === 'session') return { ok: false, reason: 'session', message };
  if (res.code === 'event_not_yet') return { ok: false, reason: 'notYet', message };
  if (res.code === 'event_locked') return { ok: false, reason: 'locked', message };
  if (res.code === 'event_busy') return { ok: false, reason: 'busy', message };
  return { ok: false, reason: 'error', message };
};

// 公開記念イベントに参加した時刻を、サーバーに1回だけ記録してもらう(最初の参加だけ。2回目以降は、記録ずみの時刻が返る)。
// ログイン証のある会員だけが呼ぶ(デモ会員は、端末の中だけ)。
// reason: notStarted=まだ受け付けていない(端末の中だけで参加してよい) / locked / busy / session / error
export type EventTareJoinResult =
  | { ok: true; joinedAt: number; added: boolean }
  | { ok: false; reason: 'notStarted' | 'locked' | 'busy' | 'session' | 'error'; message: string };

export const joinEventTare = async (sessionToken: string): Promise<EventTareJoinResult> => {
  const res = await post('joinEventTare', { sessionToken });
  if (res.status === 'success' && typeof res.joinedAt === 'number') return { ok: true, joinedAt: res.joinedAt, added: !!res.added };
  const message = res.message || '参加を記録できませんでした。';
  if (res.code === 'session') return { ok: false, reason: 'session', message };
  if (res.code === 'event_not_started') return { ok: false, reason: 'notStarted', message };
  if (res.code === 'event_locked') return { ok: false, reason: 'locked', message };
  if (res.code === 'event_busy') return { ok: false, reason: 'busy', message };
  return { ok: false, reason: 'error', message };
};

export const redeemPointCode = async (sessionToken: string, code: string): Promise<{ ok: boolean; message: string }> => {
  const res = await post('redeemPointCode', { sessionToken, code });
  if (res.status === 'success') return { ok: true, message: `${(res.points ?? 0).toLocaleString()} pt を付与しました。` };
  return { ok: false, message: res.message || 'コードを使えませんでした。' };
};

export const useCoupon = async (sessionToken: string, code: string): Promise<{ ok: boolean; alreadyUsed: boolean }> => {
  const res = await post('useCoupon', { sessionToken, code });
  return { ok: res.status === 'success', alreadyUsed: !!res.alreadyUsed };
};

// 予約の支払いに N-POINT を使う(1pt=1円)。使えたか(ok)と、残りの残高。通信できなかったときは、例外
export const spendPointsApi = async (
  sessionToken: string,
  orderId: string,
  points: number,
  title: string
): Promise<{ ok: boolean; insufficient: boolean; balance: number; message: string }> => {
  const res = await post('spendPoints', { sessionToken, orderId, points, title });
  return {
    ok: res.status === 'success',
    insufficient: !!(res as { insufficient?: boolean }).insufficient,
    balance: res.balance ?? 0,
    message: res.message || '',
  };
};

export const saveMysteryProgress = async (sessionToken: string, progress: MysteryProgress): Promise<MysteryProgress | null> => {
  const res = await post('saveMysteryProgress', { sessionToken, progress });
  return res.status === 'success' && res.mystery ? res.mystery : null;
};
