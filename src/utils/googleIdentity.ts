// Google でログイン(Google Identity Services)。スクリプトは、ボタンを出す画面でだけ読み込む。
// クライアント ID は、公開してよい値(gas/Code.gs の GOOGLE_CLIENT_ID と同じ)。シークレットは使わない
export const GOOGLE_CLIENT_ID = '871488268081-d9rt5lhsao3i36jpq0hcp3p77tc0d09o.apps.googleusercontent.com';
const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export interface GoogleId {
  initialize(config: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}

// LINE のアプリ内ブラウザでは、Google がログインを断るので、ボタンを出さない
export const isLineBrowser = (userAgent: string): boolean => /\bLine\//i.test(userAgent);

const listeners: ((credential: string) => void)[] = [];
let loading: Promise<GoogleId> | null = null;

// 選んだアカウントの ID トークンを受け取る先。後から出たボタン(上に重なる画面)が受け取り、戻り値を呼ぶと外れて、前のボタンに戻る
export const listenGoogleCredential = (next: (credential: string) => void): (() => void) => {
  listeners.push(next);
  return () => {
    const i = listeners.indexOf(next);
    if (i >= 0) listeners.splice(i, 1);
  };
};

export const receiveGoogleCredential = (credential: string): void => {
  listeners[listeners.length - 1]?.(credential);
};

export const loadGoogleIdentity = (): Promise<GoogleId> => {
  if (loading) return loading;
  loading = new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      loading = null; // 次に開いたときに、読み込み直せるように
      reject(new Error('Google のスクリプトを読み込めませんでした'));
    };
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      const id = (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
      if (!id) return fail();
      id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (response) => receiveGoogleCredential(response.credential) });
      resolve(id);
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
};
