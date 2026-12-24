// 予約で付く N-POINT の計算(端末で付けるとき・マイページの表示用)。
// サーバー(gas/Code.gs の RESERVATION_POINT_MIN と MEMBER_RANKS)と、同じ数字にそろえる。
// 還元率(percent)は、サーバーが返したランクの値を使う。返さないサーバー(再デプロイの前)と、デモ会員は、3%
export const BASE_POINT_PERCENT = 3;
export const RESERVATION_POINT_MIN = 50;

// 新しい予約: 合計金額の還元率分。最低50pt
export const calcReservationPoints = (amount: number, percent: number = BASE_POINT_PERCENT): number =>
  Math.max(RESERVATION_POINT_MIN, Math.floor((amount * percent) / 100));

// デリバリーを足したとき: 増えた金額の還元率分。最低はなし(少額を重ねて、最低分を集められないように)
export const calcDeliveryAddPoints = (addedAmount: number, percent: number = BASE_POINT_PERCENT): number =>
  addedAmount > 0 ? Math.floor((addedAmount * percent) / 100) : 0;
