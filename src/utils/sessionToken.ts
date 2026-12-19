// ログイン証(sessionToken)の延長と、期限切れの知らせ。
//  - サーバーは、同期のたびに、期限を延ばした新しいログイン証を返す。
//  - 画面の状態が持つログイン証は、差し替えない(差し替えると、それを見ている同期・予約の取り込み・予約の送信が、走り直す)。
//    代わりに、通信のとき(callGas)に、いちばん新しいものへ置き換え、端末の保存は書き換える(次に開くと、新しいものを使う)。
//  - サーバーが code: 'session' を返したら、登録した受け手に知らせる。端末のデータは、何も消さない。
export const CURRENT_USER_KEY = 'kanzaki_current_user';

const replaced = new Map<string, string>(); // 古いログイン証 → 延長したログイン証

export const latestSessionToken = (token: string): string => {
  let current = token;
  for (let next = replaced.get(current); next; next = replaced.get(current)) current = next;
  return current;
};

// used で同期して、next が返ってきた。端末の保存が同じログインのものなら、書き換える(ログアウトや、別の会員のログインのあとは、書かない)
export const renewSessionToken = (used: string, next: string): void => {
  const from = latestSessionToken(used);
  if (!next || next === from || latestSessionToken(next) !== next) return;
  replaced.set(from, next);
  try {
    const saved = JSON.parse(localStorage.getItem(CURRENT_USER_KEY) || 'null');
    if (saved && typeof saved.sessionToken === 'string' && latestSessionToken(saved.sessionToken) === next) {
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify({ ...saved, sessionToken: next }));
    }
  } catch {
    // 保存できなくても、この画面では新しいログイン証を使える
  }
};

type Listener = (failedToken: string, action: string) => void;
const listeners = new Set<Listener>();

export const onSessionExpired = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const reportSessionExpired = (failedToken: string, action: string): void => {
  listeners.forEach((l) => l(failedToken, action));
};
