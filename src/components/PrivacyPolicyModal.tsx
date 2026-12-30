import React from 'react';
import { X, ShieldCheck } from 'lucide-react';
import { isLaunched } from '../utils/launch';

import { useBackClose } from '../utils/backClose';
interface PrivacyPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1.5">
    <h3 className="text-sm font-extrabold text-[#221C35]">{title}</h3>
    <div className="text-xs leading-relaxed text-[#4A4360] space-y-1.5">{children}</div>
  </section>
);

const Bullets: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="space-y-1">
    {items.map((item) => (
      <li key={item} className="pl-3 -indent-3">
        ・{item}
      </li>
    ))}
  </ul>
);

const PolicyLink: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-bold text-[#5B21B6] underline">
    {children}
  </a>
);

// アクセス解析(public/analytics.js)の説明。公開後の文にだけ出す(公開前の文は、当時のまま)
const AnalyticsNote = () => (
  <>
    <p className="font-bold">アクセス解析（Google アナリティクス）と Cookie</p>
    <p>サービスの改善のために、アプリと公式サイトで、Google LLC のアクセス解析「Google アナリティクス」を使います。このために Cookie を使います。</p>
    <p>
      見たページや画面の操作（スクロール、外部のリンクを押したことなど）、端末やブラウザの種類、おおよその地域、どこから来たか、会員登録の開始と完了・ログイン・特急券の予約の完了が、Google に送られます。
      氏名、メールアドレス、会員番号、予約番号、入力した内容は、送りません。
    </p>
    <p>QR乗車券のリンクを開いた画面では、Google アナリティクスを使いません。</p>
    <p>
      <PolicyLink href="https://policies.google.com/technologies/partner-sites">Google によるデータの使い方</PolicyLink>
    </p>
    <p>
      <PolicyLink href="https://tools.google.com/dlpage/gaoptout">Google アナリティクス オプトアウト アドオン（送信を止めるブラウザの追加機能）</PolicyLink>
    </p>
  </>
);

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({ isOpen, onClose }) => {
  useBackClose(isOpen, onClose);
  if (!isOpen) return null;

  // NIZAKI 2.0(公開後)は、会員のデータをサーバーにも残すので、その実態に合わせた文にする。公開前は、これまでの文のまま
  const launched = isLaunched();

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-[#E5E2EE] overflow-hidden flex flex-col max-h-[90vh] pc:max-w-[640px] pc:max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8E4F0] shrink-0">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#221C35]">
            <ShieldCheck className="w-5 h-5 text-[#5B21B6]" />
            <span>プライバシーポリシー・会員規約</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-[#6B6380] hover:bg-[#F4F3F8] cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          <p className="text-xs leading-relaxed text-[#4A4360]">
            神埼鉄道グループ（個人運営のファンプロジェクト。以下「当社」）は、NIZAKI IDでお預かりする個人情報を、以下のとおり取り扱います。
            本アプリは架空の鉄道会社を題材にしたフィクションですが、メールアドレス等の個人情報は実際にお預かりします。
          </p>

          {launched ? (
            <Section title="1. 取得する情報">
              <p>NIZAKI IDでログインしている会員について、次の情報を、サーバー（Googleのスプレッドシート）に保存します。</p>
              <Bullets
                items={[
                  'メールアドレス、表示名、パスワード（そのままは保存せず、ソルト付きのハッシュ値にして保存します）',
                  '会員ID、ランク、入会日',
                  'LINEユーザーID（本人確認のため、当社公式LINEを友だち追加しメッセージを送信した際に取得します）',
                  '特急券予約・車内デリバリー注文の内容（予約コード、列車、区間、座席、商品、金額、乗車の日時、予約したときの内容）',
                  'N-POINTの残高と履歴、使用済みクーポン、クーポンの発行履歴',
                  'ミステリーの進み具合、公開記念イベントに参加した時刻、受け取った報酬（名札・ポイント）',
                ]}
              />
              <p>
                ※「Googleでログイン」を使う場合は、Google LLC から、メールアドレス、名前、Googleアカウントの識別番号（ID）を受け取ります。
                ログインと会員の確認に使い、名前は表示名に使います（すでにある会員の表示名は変えません）。Google のパスワードは受け取りません。
                Google だけで登録した会員の、パスワードとLINEユーザーIDは保存しません。
              </p>
              <p>
                ※Google のボタンがある画面（はじめて開いたときの画面・ログイン・新規登録・削除の確認）では、Google のプログラムを読み込みます。このとき、Google が Cookie を使うことがあります。
              </p>
              <p>※マイレージは、乗車済みの予約の記録から計算します。</p>
              <p>※NIZAKI 2.0 をはじめて使うとき、端末に残っていたN-POINTを、サーバーに引き継ぎます。</p>
              <p>
                ※次のものは、お使いの端末（ブラウザのLocalStorage等）の中だけに保存します: ログイン状態（有効90日。アプリを開くと延長）、マイ駅設定、見た場面の印、イベントの参加の印。
                イベントのチャットの内容は、保存しません。
              </p>
              <p>※NIZAKI IDにログインせず、お試しで使うデモ会員のデータは、サーバーへは送らず、画面を開いているあいだだけ覚えます。</p>
              <p>
                ※アプリの利用状況を把握するため、端末ごとに自動で作られる識別番号（氏名やメールアドレスとは結びつきません）と、アプリを開いた日・回数・アプリの版数を記録します。
              </p>
              <p>
                ※最寄り駅の表示のために、お使いの端末の位置情報を利用します（許可した場合のみ）。位置情報は端末内で計算し、サーバーへは送信・保存しません。
              </p>
            </Section>
          ) : (
            <Section title="1. 取得する情報">
              <Bullets
                items={[
                  'メールアドレス、表示名、パスワード（そのままは保存せず、ソルト付きのハッシュ値にして保存します）',
                  '会員ID、ランク、入会日',
                  'LINEユーザーID（本人確認のため、当社公式LINEを友だち追加しメッセージを送信した際に取得します）',
                  '特急券予約・車内デリバリー注文の内容（予約コード、列車、区間、座席、商品、金額）',
                  'クーポンの発行履歴',
                ]}
              />
              <p>
                ※ログイン状態、N-POINTの残高・履歴、終了した予約の履歴、使用済みクーポン、マイ駅設定などは、お使いの端末（ブラウザのLocalStorage等）内に保存されます。
              </p>
              <p>
                ※アプリの利用状況を把握するため、端末ごとに自動で作られる識別番号（氏名やメールアドレスとは結びつきません）と、アプリを開いた日・回数・アプリの版数を記録します。
              </p>
              <p>
                ※最寄り駅の表示のために、お使いの端末の位置情報を利用します（許可した場合のみ）。位置情報は端末内で計算し、サーバーへは送信・保存しません。
              </p>
            </Section>
          )}

          {launched ? (
            <Section title="2. 利用目的">
              <Bullets
                items={[
                  'NIZAKI IDの本人確認およびログイン（パスワードの再設定を含む）',
                  '特急券予約・車内デリバリー注文・クーポンの受付と照会',
                  'N-POINT・マイレージ・ミステリー・イベントの記録と、報酬を受け取れるかの確認（端末をかえても、続きから使えるようにするため）',
                  '公式LINEでの運行情報・お知らせの配信',
                  '不正利用の防止',
                  'サービスの維持・改善',
                ]}
              />
              <p>上記以外の目的には利用しません。</p>
            </Section>
          ) : (
            <Section title="2. 利用目的">
              <Bullets
                items={[
                  'NIZAKI IDの本人確認およびログイン（パスワードの再設定を含む）',
                  '特急券予約・車内デリバリー注文・クーポンの受付と照会',
                  '公式LINEでの運行情報・お知らせの配信',
                  '不正利用の防止',
                  'サービスの維持・改善',
                ]}
              />
              <p>上記以外の目的には利用しません。</p>
            </Section>
          )}

          {launched ? (
            <Section title="3. 第三者提供・外部サービスの利用">
              <p>
                法令に基づく場合を除き、ご本人の同意なく第三者に個人情報を提供しません。
                情報の保管・送受信には外部事業者であるGoogle（Google Apps Script・スプレッドシート）およびLINE（公式アカウント・Messaging API）を利用しており、これらの事業者が運用する環境で情報が取り扱われます。
              </p>
              <p>
                公式LINEに「予約」などと送ると、そのLINEアカウントに紐づく予約だけをお返しします（ほかの人の予約は見られません）。
                友だち追加とメッセージの送受信は、LINEの仕組みで扱われます。
              </p>
              <p>今後、LINEのアンケート（リサーチ）を行うことがあります。個人が特定されない形で、結果だけを見ます。回答の扱いは、LINEの仕組みによります。</p>
              <AnalyticsNote />
            </Section>
          ) : (
            <Section title="3. 第三者提供・外部サービスの利用">
              <p>
                法令に基づく場合を除き、ご本人の同意なく第三者に個人情報を提供しません。
                情報の保管・送受信には外部事業者であるGoogle（Google Apps Script・スプレッドシート）およびLINE（公式アカウント・Messaging API）を利用しており、これらの事業者が運用する環境で情報が取り扱われます。
              </p>
            </Section>
          )}

          {launched ? (
            <Section title="4. 安全管理">
              <p>パスワードは元に戻せない形（ソルト付きのハッシュ値）で保存し、会員台帳には当社の運営者のみがアクセスできる環境で管理します。</p>
              <p>ログインの確認には、署名つきのログイン証（有効90日。アプリを開くと延長）を使います。ログイン証は、サーバーには保存しません。</p>
              <p>パスワードを何度もまちがえると、約10分、試せなくなります（失敗の回数を、メールアドレスごとに、約10分だけ一時的に覚えます）。</p>
            </Section>
          ) : (
            <Section title="4. 安全管理">
              <p>パスワードは元に戻せない形（ソルト付きのハッシュ値）で保存し、会員台帳には当社の運営者のみがアクセスできる環境で管理します。</p>
            </Section>
          )}

          {launched ? (
            <Section title="5. 保存期間とデータの消去">
              <p>会員情報は、NIZAKI IDを削除するまで保存します。</p>
              <p>
                マイページより「NIZAKI IDを削除する」を実行された場合、次のものは、サーバーから消去されます: 会員台帳（メールアドレス、表示名、パスワード、LINEユーザーID、Googleアカウントの識別番号）、N-POINTの履歴、使用済みクーポン、ミステリーの進み具合、イベントに参加した時刻、受け取った報酬の記録。
              </p>
              <p>
                予約台帳・クーポン発行の記録は、LINEユーザーIDと会員IDを「削除済み」に置き換えて、個人と結びつかない形にしたうえで、運営上の記録として残ります。
                マイレージは、この記録から計算するため、削除したあとは計算されません。
              </p>
              <p>端末の中のデータは、ブラウザのデータを消去すると、なくなります。</p>
              <p>これらの記録を個別に消すご請求は、現在、受け付けておりません（下記6）。</p>
            </Section>
          ) : (
            <Section title="5. 保存期間とデータの消去">
              <p>会員情報は、NIZAKI IDを削除するまで保存します。</p>
              <p>
                マイページより「NIZAKI IDを削除する」を実行された場合、登録されたメールアドレスおよびアカウント情報（会員台帳）は消去されます。
                なお、予約台帳・クーポン発行の記録は、LINEユーザーIDを消去して個人と結びつかない形にしたうえで、運営上の記録として残ります。
                これらの記録を個別に消すご請求は、現在、受け付けておりません（下記6）。
              </p>
            </Section>
          )}

          <Section title="6. データの削除と、ご請求について">
            <p>現在、開示・訂正・追加・削除・利用停止の請求は、受け付けておりません。</p>
            <p>NIZAKI IDの削除は、マイページの「NIZAKI IDを削除する」から、いつでも、ご自身で行えます。</p>
          </Section>

          <Section title="7. 会員規約">
            <Bullets
              items={[
                'NIZAKI IDは1人1アカウントです。パスワードはご自身の責任で管理してください。',
                'なりすまし、不正アクセス、サービスの運営を妨げる行為を禁止します。',
                '本アプリ内で提供される運行情報・列車・料金・予約・デリバリー等はすべて架空の設定（フィクション）であり、実在の鉄道会社・路線・店舗とは一切関係ありません。実際の乗車券発行や商品の発送・決済は行われません。',
                '規約違反や不正利用があった場合、事前の通知なく利用の制限やアカウントの削除を行うことがあります。',
                '本サービスは個人開発の非営利プロジェクトです。サービスの遅延、中断、データの消失等により生じた損害について、当社は責任を負いかねますのであらかじめご了承ください。',
              ]}
            />
          </Section>

          <p className="text-[11px] text-[#857D99]">
            本ポリシー・規約は必要に応じて改定し、アプリ内でお知らせします。
            <br />
            制定日：2026年10月2日
            <br />
            {launched && (
              <>
                改定日：2026年11月1日（NIZAKI 2.0 の公開にあわせて、データの扱いの説明を更新しました）
                <br />
              </>
            )}
            改定日：2026年11月11日（公式LINEでのお問い合わせ対応と、ご請求の受付についての説明を更新しました）
            <br />
            改定日：2026年11月12日（パスワードの再設定を、LINEでの本人確認で行えるようにしたため、利用目的を追記しました）
            <br />
            {launched && (
              <>
                改定日：2026年12月29日（アクセス解析（Google アナリティクス）と Cookie の利用について追記しました）
                <br />
                改定日：2026年12月30日（Googleでのログイン・会員登録について追記しました）
                <br />
              </>
            )}
            神埼鉄道グループ
          </p>
        </div>

        <div className="px-5 py-3 border-t border-[#E8E4F0] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
