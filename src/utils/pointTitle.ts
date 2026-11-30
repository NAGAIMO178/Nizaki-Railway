// ポイント履歴の行の題名の表示。台帳・保存データは書き換えず、画面に出すときだけ、いまの言い方にそろえる。
//  - 公開記念イベント「幻のタレ事件」のごほうびの行は、はじめ「解決報奨」という題名で台帳に書かれた(画面の「イベント報酬」と字が違う)→「解決報酬」
//  - 新規登録のウェルカムボーナスの行は、会員サービスの名前が「神埼ID」だったころの題名で台帳に書かれた →「NIZAKI ID」(4.8.8)
// 台帳の題名は、判定にも重複の検査にも使われない(サーバーは、名札の鍵 event:tare・welcome で見る)ので、見せ方だけ直せば足りる。
const RENAMES: [string, string][] = [
  ['幻のタレ事件 解決報奨', '幻のタレ事件 解決報酬'],
  ['神埼ID 新規登録ウェルカムボーナス', 'NIZAKI ID 新規登録ウェルカムボーナス'],
];

export const pointTitleText = <T,>(title: T): T | string => {
  if (typeof title !== 'string') return title;
  for (const [from, to] of RENAMES) if (title.startsWith(from)) return to + title.slice(from.length);
  return title;
};
