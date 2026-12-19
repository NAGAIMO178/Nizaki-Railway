// お試し会員(ログイン証なし)の、初日の出号の席を、サーバー(gas/Code.gs の holdTrialSeats / releaseTrialSeats)で押さえる・返す。
// 送るのは、列車名・乗車日・号車・席・端末の番号・控えの番号(予約番号)だけ。名前などは送らない。
// サーバーが対応前(知らない命令は status: 'ignored')のときは、今までどおり、端末の中だけで予約する。
import { callGas, getDeviceId } from './accountApi';
import { sendReservationWithRetry, type ReservationResponse } from './reservationSync';
import type { ActiveOrder } from '../types';

type TrialResponse = { status?: string; code?: string; message?: string };
export type TrialCall = (action: string, payload: Record<string, unknown>) => Promise<TrialResponse>;

export const TRIAL_FAILED_MESSAGE = '通信できず、予約できませんでした。もう一度お試しください。';

const gasCall: TrialCall = (a, p) => callGas(a, p) as Promise<TrialResponse>;

export const releaseTrialSeats = (orderId: string, call: TrialCall = gasCall, deviceId: string = getDeviceId()) =>
  sendReservationWithRetry(() => call('releaseTrialSeats', { deviceId, receipt: orderId }) as Promise<ReservationResponse>);

export type TrialHold = { ok: true } | { ok: false; code: string; message: string };

export const holdTrialSeats = async (
  order: Pick<ActiveOrder, 'orderId' | 'trainName' | 'reservedDate' | 'carNo' | 'seatNo'>,
  call: TrialCall = gasCall,
  deviceId: string = getDeviceId()
): Promise<TrialHold> => {
  const { orderId, trainName, reservedDate, carNo, seatNo } = order;
  try {
    const res = await call('holdTrialSeats', { deviceId, receipt: orderId, trainName, date: reservedDate, carNo, seatNo });
    if (res?.status === 'success' || res?.status === 'ignored') return { ok: true };
    return { ok: false, code: res?.code ?? '', message: res?.message || TRIAL_FAILED_MESSAGE };
  } catch {
    // 返事が届かなかっただけで、押さえられていることがあるので、返しておく
    void releaseTrialSeats(orderId, call, deviceId);
    return { ok: false, code: 'network', message: TRIAL_FAILED_MESSAGE };
  }
};
