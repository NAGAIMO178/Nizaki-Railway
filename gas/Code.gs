/**
 * ==============================================================================
 * 神埼鉄道 統合型 LINE Bot & Webhook バックエンド (Google Apps Script)
 * 
 * 【対応機能】
 * 1. 特急券・めぐシート 予約登録＆本人認証付き照会（予約台帳シート）
 * 2. リアルタイム運行情報・遅延案内（神埼鉄道API連携）
 * 3. スタンプラリー制覇合言葉 ログ記録のみ（クーポン表示はLINE公式の応答メッセージ機能側で実行）
 * ==============================================================================
 */

// ★ LINE Developers「Messaging API設定」タブの「チャネルアクセストークン（長期）」を貼り付け
const CHANNEL_ACCESS_TOKEN = '★ここにLINEのチャネルアクセストークンを貼り付け★';

// シート名定義
const SHEET_RESERVATIONS = '予約台帳';
const SHEET_ACCESS = 'アクセス統計';
const SHEET_ACCESS_SUMMARY = 'アクセス日計';
const SHEET_COUPON_LOGS = 'クーポン発行ログ';

const CONFIG = {
  ACCESS_TOKEN: (CHANNEL_ACCESS_TOKEN && !CHANNEL_ACCESS_TOKEN.includes('★'))
    ? CHANNEL_ACCESS_TOKEN
    : (PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || ''),
  LINE_REPLY_URL: 'https://api.line.me/v2/bot/message/reply',
  LINE_PUSH_URL: 'https://api.line.me/v2/bot/message/push',
  
  // スタンプラリー コース定義（スプレッドシート記録用）
  STAMP_KEYWORDS: {
    // ミステリートレイン『斬丸と三つの雅石』完全制覇コード(src/components/MysteryTrainApp.jsxのCLEAR_CODEと一致させること)
    // ※LINE公式の応答メッセージには引換コード「dish20」を記載する(アプリのデリバリー画面で1品20%OFFとして受理される)
    'MYSTERY_2026_MASHIN_CLEAR': { courseId: 'mashin_mystery', courseName: '【ミステリー制覇】斬丸と三つの雅石', reward: 'デリバリー1品20%OFF' },
    // 神埼鉄路奇譚『消えた試運転列車の謎』完全制覇コード(src/data/mysteryTrainData.tsのMYSTERY_CLEAR_COUPON_CODEと一致させること)
    // ※LINE公式の応答メッセージには引換コード「GIVE300」を記載する(アプリのN-POINT画面で+300ptとして受理される。この端末でアカウントごとに1回のみ)
    'NIZAKI_MYSTERY_CLEAR_2026': { courseId: 'kaitan_mystery', courseName: '【ミステリー制覇】消えた試運転列車の謎', reward: 'N-POINT +300pt' }
  }
};

/**
 * Webhook受信 (POSTリクエスト)
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({ status: 'error', message: 'No post data' });
    }

    const json = JSON.parse(e.postData.contents);

    // ① Webアプリからの特急予約の登録・取消(ログイン証が必要)
    // (NIZAKI 2.0 の公開後のアプリだけが awardPoints: true を付ける。付けないと、ポイントの台帳には触れない)
    if (json.action === 'createReservation') {
      return handleCreateReservation(json.sessionToken, json.order, json.awardPoints === true);
    }
    if (json.action === 'cancelReservation') {
      return handleCancelReservation(json.sessionToken, json.orderId, json.awardPoints === true);
    }

    // ①.1 NIZAKI 2.0: アカウントのデータ(ポイント・クーポン・ミステリー・予約の履歴)をクラウドで持つ(ログイン証が必要)
    if (json.action === 'syncAccount') {
      return handleSyncAccount(json.sessionToken, json.local);
    }
    if (json.action === 'earnEventReward') {
      return handleEarnEventReward(json.sessionToken, json.rewardId);
    }
    if (json.action === 'redeemPointCode') {
      return handleRedeemPointCode(json.sessionToken, json.code);
    }
    if (json.action === 'claimDailyStation') {
      return handleClaimDailyStation(json.sessionToken);
    }
    if (json.action === 'useCoupon') {
      return handleUseCoupon(json.sessionToken, json.code);
    }
    if (json.action === 'spendPoints') {
      return handleSpendPoints(json.sessionToken, json.orderId, json.points, json.title);
    }
    // 公開記念イベントのごほうび(額はサーバーの定数。受け取るのは、予約番号だけ)
    if (json.action === 'claimEventTare') {
      return handleClaimEventTare(json.sessionToken, json.orderId);
    }
    // 公開記念イベントに参加した時刻を、サーバーの時刻で、会員ごとに1回だけ記録する(別の端末でも、進み具合が同じになるように)
    if (json.action === 'joinEventTare') {
      return handleJoinEventTare(json.sessionToken);
    }
    if (json.action === 'saveMysteryProgress') {
      return handleSaveMysteryProgress(json.sessionToken, json.progress);
    }

    // ①.4 QR乗車券(検札の画面から呼ばれるので、verify・use はログイン証なし。持っているのは署名つきのトークン)
    if (json.action === 'getTicket') {
      return handleGetTicket(json.sessionToken, json.orderId);
    }
    if (json.action === 'verifyTicket') {
      return handleVerifyTicket(json.token);
    }
    if (json.action === 'useTicket') {
      return handleUseTicket(json.token, json.seat);
    }

    // ①.5 NIZAKI ID 会員認証まわり（LINE経由の新規登録／ログイン）
    if (json.action === 'login') {
      return handleLogin(json.email, json.password);
    }
    // Google でログイン・会員登録(password は、同じメールの会員に結び付ける初回だけ。agreed は、新しく登録するときの規約への同意)
    if (json.action === 'googleLogin') {
      return handleGoogleLogin(json.credential, json.password, json.agreed);
    }
    if (json.action === 'deleteAccount') {
      // パスワードのない会員(Google で登録)は、Google で本人確認して削除する
      if (json.credential) return handleDeleteAccountWithGoogle(json.sessionToken, json.credential);
      return handleDeleteAccount(json.email, json.password);
    }
    if (json.action === 'startLineVerification') {
      return handleStartLineVerification();
    }
    // パスワードを忘れたとき: LINE で本人確認して、再設定する(登録のときに使った LINE アカウントだけが、認証コードを受け取れる)
    if (json.action === 'startPasswordReset') {
      return handleStartPasswordReset(json.email);
    }
    if (json.action === 'resetPassword') {
      return handleResetPassword(json.email, json.token, json.code, json.password);
    }
    if (json.action === 'verifyLineAndRegister') {
      return handleVerifyLineAndRegister(json.email, json.password, json.token, json.code, json.name);
    }

    // ①.55 アクセス数の記録(端末ごとの乱数ID・日付・起動回数のみ。個人情報は含まない)
    if (json.action === 'accessPing') {
      return handleAccessPing(json.deviceId, json.version);
    }

    // ①.6 運行情報・遅延指令(アプリ管理者コンソール・LINE応答で共有する単一の情報源)
    if (json.action === 'getDisruptions') {
      return handleGetDisruptions();
    }
    if (json.action === 'setDisruptions') {
      return handleSetDisruptions(json.disruptions, json.forecasts, json.adminToken);
    }
    // 管理者画面を開く前に、管理トークンが本物かだけを確かめる(何も書き換えない)
    if (json.action === 'verifyAdminToken') {
      return handleVerifyAdminToken(json.adminToken);
    }

    // 運転整理(ダイヤ整理案)の、入り・切り。読むのは公開用(認証なし)。書くのは管理者だけ(サーバー側で、管理トークンを確かめる)
    if (json.action === 'getRearrangeFlag') {
      return handleGetRearrangeFlag();
    }
    if (json.action === 'adminSetRearrangeFlag') {
      return handleAdminSetRearrangeFlag(json.adminToken, json.enabled);
    }
    // 運転整理の結果(短い形)。管理者の端末が1回計算して保存し、利用者の端末は、読むだけ。読むのは認証なし。書くのは管理者だけ
    if (json.action === 'getRearrangeResult') {
      return handleGetRearrangeResult();
    }
    if (json.action === 'adminSaveRearrangeResult') {
      return handleAdminSaveRearrangeResult(json.adminToken, json.result, json.basedOn);
    }

    // ①.65 通知(アプリのメニューの「通知」)。公開用は、ログインなしで読める。管理用は、すべて、サーバー側で、管理トークンを確かめる
    if (json.action === 'getNotices') {
      return handleGetNotices();
    }
    if (json.action === 'adminListNotices') {
      return handleAdminListNotices(json.adminToken);
    }
    if (json.action === 'adminSaveNotice') {
      return handleAdminSaveNotice(json.adminToken, json.notice);
    }
    if (json.action === 'adminDeleteNotice') {
      return handleAdminDeleteNotice(json.adminToken, json.id);
    }
    if (json.action === 'adminUploadNoticeImage') {
      return handleAdminUploadNoticeImage(json.adminToken, json.fileName, json.mimeType, json.dataBase64);
    }
    if (json.action === 'adminDeleteNoticeImage') {
      return handleAdminDeleteNoticeImage(json.adminToken, json.id);
    }

    // ①.67 アンケート(通知のリンクから開く専用画面)。答えるのは、ログインなし・匿名。結果は、管理者だけ(サーバー側で、管理トークンを確かめる)
    if (json.action === 'getSurvey') {
      return handleGetSurvey(json.surveyId);
    }
    // 毎月の満足度アンケート(全員同じ。日本時間の毎月10日から。その月のアンケートを、無ければ作って返す)
    if (json.action === 'getMonthlySurvey') {
      return handleGetMonthlySurvey();
    }
    if (json.action === 'submitSurvey') {
      return handleSubmitSurvey(json.surveyId, json.deviceMark, json.answers);
    }
    if (json.action === 'adminListSurveys') {
      return handleAdminListSurveys(json.adminToken);
    }
    if (json.action === 'adminSaveSurvey') {
      return handleAdminSaveSurvey(json.adminToken, json.survey);
    }
    if (json.action === 'adminDeleteSurvey') {
      return handleAdminDeleteSurvey(json.adminToken, json.id);
    }
    if (json.action === 'adminSurveyResults') {
      return handleAdminSurveyResults(json.adminToken, json.surveyId);
    }

    // ①.07 予約をサーバーから取り直す(自分の未終了の予約はログイン証が要る。予約済みの席は、公開用で、会員の情報は返さない)
    if (json.action === 'getMyReservations') {
      return handleGetMyReservations(json.sessionToken);
    }
    if (json.action === 'getOccupiedSeats') {
      return handleGetOccupiedSeats(json.date, json.trainName, json.carNo);
    }
    // 初日の出号の、お試し会員(ログインなし)の席を押さえる・返す。受け付けるのは、決まった5本・受付の期間だけ
    if (json.action === 'holdTrialSeats') {
      return handleHoldTrialSeats(json);
    }
    if (json.action === 'releaseTrialSeats') {
      return handleReleaseTrialSeats(json.deviceId, json.receipt);
    }

    // ①.66 ご意見・不具合(アプリのフォーム)。送るのは、ログインなしでできる。管理用は、サーバー側で、管理トークンを確かめる
    if (json.action === 'submitFeedback') {
      return handleSubmitFeedback(json.feedback, json.sessionToken);
    }
    if (json.action === 'adminListFeedback') {
      return handleAdminListFeedback(json.adminToken);
    }
    if (json.action === 'adminReplyFeedback') {
      return handleAdminReplyFeedback(json.adminToken, json.id, json.text);
    }
    if (json.action === 'adminSetFeedbackStatus') {
      return handleAdminSetFeedbackStatus(json.adminToken, json.id, json.status);
    }

    // ② LINE Messaging APIからのWebhookイベント
    if (json.events && Array.isArray(json.events)) {
      // GAS は、リクエストの見出し(X-Line-Signature)を読めず、署名を検証できない。代わりに、Webhook の URL に付けた秘密の文字で確かめる
      if (!isLineWebhookAllowed(e)) return createJsonResponse({ status: 'ignored' });
      for (let i = 0; i < json.events.length; i++) {
        const event = json.events[i];
        if (event.type === 'message' && event.message.type === 'text') {
          handleLineMessage(event);
        }
      }
      return createJsonResponse({ status: 'success' });
    }

    return createJsonResponse({ status: 'ignored' });
  } catch (err) {
    // 例外の中身(関数名・例外の文・スタック)は、利用者に返さない。決まった短い文だけ返し、原因は、ログに残す
    return internalErrorResponse('doPost', err);
  }
}

// ---- LINE の Webhook の、秘密の文字による確認 ----
// Webhook の URL の末尾に `?secret=<長いランダムな文字>` を付ける(LINE Developers で設定)。GAS は e.parameter.secret で受け取り、
// スクリプトプロパティ LINE_WEBHOOK_SECRET と、定数時間(safeEqual)で比べる。段階的に入れる:
//  - LINE_WEBHOOK_SECRET が未設定: 確かめない(これまでと同じ。通す)
//  - 設定ずみ・LINE_WEBHOOK_ENFORCE が 'true' でない: 「確かめるだけ」。合わないイベントも、処理は通す。合わなかったことを、ログに残す
//  - 設定ずみ・LINE_WEBHOOK_ENFORCE が 'true': 合わない・無いものは、処理せずに、無視する
// 秘密そのもの(設定した文字・送られてきた文字)は、ログ・応答には、出さない。アプリからの操作(json.action)は、この確認の対象外
function isLineWebhookAllowed(e) {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('LINE_WEBHOOK_SECRET');
  if (!secret) return true;
  const given = e && e.parameter && typeof e.parameter.secret === 'string' ? e.parameter.secret : '';
  if (safeEqual(String(secret), given)) return true;
  const enforce = props.getProperty('LINE_WEBHOOK_ENFORCE') === 'true';
  Logger.log('LINE Webhook: 秘密が合わないリクエスト(' + (enforce ? '無視しました' : '確かめるだけのモード: 処理は通しました') + ')');
  return !enforce;
}

// 予期しない例外のときに返す、決まった文。アプリは status と message を見る
// (「混み合っています」を含めない: アプリは、その文のときだけ、送り直す。予期しない例外は、送り直しても直らない)
const INTERNAL_ERROR_MESSAGE = 'うまく処理できませんでした。しばらくしてからもう一度お試しください。';

// 例外の「種類」と、コードの場所(スタックの「at …」の行)だけをログに残す。
// 例外の文には、送られた値(メール・パスワードなど)が入ることがあるので、残さない
function logInternalError(where, err) {
  let name = 'Error';
  let frames = '';
  try {
    name = err && err.name ? String(err.name).slice(0, 40) : 'Error';
    frames = err && err.stack
      ? String(err.stack).split('\n').filter(function (l) { return /^\s*at /.test(l); }).slice(0, 3).map(function (l) { return l.trim(); }).join(' | ')
      : '';
  } catch (ignored) {
    // ログのために、さらに失敗しない
  }
  Logger.log(where + ': ' + name + (frames ? ' @ ' + frames : ''));
}

function internalErrorResponse(where, err) {
  logInternalError(where, err);
  return createJsonResponse({ status: 'error', code: 'server_error', message: INTERNAL_ERROR_MESSAGE });
}

/**
 * 簡易ヘルスチェック (GETリクエスト)
 */
function doGet(e) {
  return ContentService.createTextOutput("神埼鉄道 LINE Bot & 予約台帳システムは正常に稼働しています。");
}

/**
 * 業務データ用スプレッドシートを取得
 * ※Webアプリ経由(外部からのHTTPリクエスト)ではSpreadsheetApp.getActiveSpreadsheet()が
 *   常にnullを返すため、初回作成時のIDをスクリプトプロパティに保存して毎回同じ
 *   スプレッドシートを参照するようにする(でないと呼び出すたびに新しい使い捨て
 *   スプレッドシートが作られてしまい、書き込んだデータが二度と読み出せなくなる)
 */
function getDataSpreadsheet() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('DATA_SPREADSHEET_ID');

  if (savedId) {
    try {
      return SpreadsheetApp.openById(savedId);
    } catch (err) {
      logInternalError('保存済みスプレッドシートIDが無効です。新規作成します', err);
    }
  }

  const ss = SpreadsheetApp.create('神埼鉄道_業務データ');
  props.setProperty('DATA_SPREADSHEET_ID', ss.getId());
  return ss;
}

/**
 * LINEメッセージの振り分け処理
 */
function handleLineMessage(event) {
  const replyToken = event.replyToken;
  const userId = event.source ? event.source.userId : 'unknown';
  const text = event.message.text.trim();

  // 0. NIZAKI ID新規登録用の合言葉判定(最優先)
  const normalizedToken = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalizedToken.length === 6 && CacheService.getScriptCache().get('line_pending_' + normalizedToken)) {
    handleLineVerificationMessage(replyToken, userId, normalizedToken);
    return;
  }
  // 0.5 パスワード再設定用の合言葉判定
  if (normalizedToken.length === 6 && CacheService.getScriptCache().get('line_reset_pending_' + normalizedToken)) {
    handleLineResetMessage(replyToken, userId, normalizedToken);
    return;
  }

  // 0.7 ご意見の、返信希望の受付コード(待ち中のコードと一致したときだけ、返事をする。ふつうの言葉には、何も返さない)
  // (全角・小文字・空白・記号は、無視してそろえる。上の合言葉の判定は、半角の英数字だけを残すが、ここは全角も、半角に直す)
  const feedbackCode = normalizeFeedbackCode(text);
  if (feedbackCode.length === 6 && handleLineFeedbackCode(replyToken, userId, feedbackCode)) {
    return;
  }

  // 1. スタンプラリー合言葉の判定 (ミステリートレイン制覇コードなど)
  // ★ GAS側からは返信せず、スプレッドシートに記録するだけ（返信・クーポン表示はLINE公式の応答メッセージ機能に委ねる）
  const stampCourse = CONFIG.STAMP_KEYWORDS[text];
  if (stampCourse) {
    logCouponIssue(userId, stampCourse);
    return; // ← GASからは返信しない
  }

  // 2. 特急券予約照会 (「予約」「チケット」「特急券」「NZ-」など)
  if (text.includes('予約') || text.includes('チケット') || text.includes('特急券') || text.toUpperCase().startsWith('NZ-') || text.toUpperCase().startsWith('EQ-')) {
    handleReservationInquiry(replyToken, userId, text);
    return;
  }

  // 3. 運行情報の照会 (「運行」「遅延」「ダイヤ」など)
  if (text.includes('運行') || text.includes('遅延') || text.includes('ダイヤ') || text.includes('動いてる') || text.includes('止まってる')) {
    handleOperationStatus(replyToken);
    return;
  }

  // それ以外のメッセージ（スタンプラリー以外の通常トークなど）には何も返信せずスルー
}

/**
 * 特急券予約照会ロジック
 */
function handleReservationInquiry(replyToken, userId, text) {
  try {
    const ss = getDataSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_RESERVATIONS);
    
    if (!sheet) {
      replyToLine(replyToken, [{
        type: 'text',
        text: '現在予約台帳の準備中です。Webアプリ上の予約完了画面をご確認ください。'
      }]);
      return;
    }

    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) {
      replyToLine(replyToken, [{
        type: 'text',
        text: '現在ご予約データが見つかりません。神埼線アプリよりご予約をお願いいたします。'
      }]);
      return;
    }

    const headers = data[0];
    const idIndex = headers.indexOf('予約番号');
    const userIndex = headers.indexOf('LINE_USER_ID');
    const trainIndex = headers.indexOf('列車名');
    const seatIndex = headers.indexOf('座席番号');
    const totalIndex = headers.indexOf('合計金額');
    const statusIndex = headers.indexOf('ステータス');

    // 検索: このLINEアカウントに紐づく予約だけ(予約番号を送っても、他人の予約は見られない)
    const matched = [];
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const rowOrderId = idIndex !== -1 ? String(row[idIndex]) : '';
      const rowUserId = userIndex !== -1 ? String(row[userIndex]) : '';

      // キャンセル済み、または到着時刻を過ぎた予約は対象外
      if (statusIndex !== -1 && String(row[statusIndex]) === 'キャンセル') continue;
      if (isReservationRowExpired(headers, row)) continue;

      if (userId !== 'unknown' && rowUserId !== '' && rowUserId === userId) {
        matched.push({
          orderId: rowOrderId,
          train: trainIndex !== -1 ? row[trainIndex] : '特急めぐり号',
          seat: seatIndex !== -1 ? row[seatIndex] : '指定席',
          total: totalIndex !== -1 ? row[totalIndex] : '¥0'
        });
      }
    }

    if (matched.length === 0) {
      replyToLine(replyToken, [{
        type: 'text',
        text: 'お客様のLINEアカウントに紐づく有効なご予約が見つかりませんでした。\n神埼線アプリで、NIZAKI IDにログインした状態でご予約ください。'
      }]);
      return;
    }

    const latest = matched[matched.length - 1];
    const replyText = 
      `🎫【ご予約確認】\n` +
      `予約番号: ${latest.orderId}\n` +
      `ご乗車列車: ${latest.train}\n` +
      `指定座席: ${latest.seat}\n` +
      `お支払い額: ${typeof latest.total === 'number' ? '¥' + latest.total.toLocaleString() : latest.total}\n\n` +
      `ご乗車の際は車内改札またはアプリ画面をご提示ください。`;

    replyToLine(replyToken, [{ type: 'text', text: replyText }]);

  } catch (err) {
    logInternalError('予約照会エラー', err);
    replyToLine(replyToken, [{ type: 'text', text: '予約照会処理中にエラーが発生しました。' }]);
  }
}

/**
 * 予約台帳の1行が、到着時刻を過ぎているか(日付・時刻が無い古い行は期限なし扱い)
 */
function isReservationRowExpired(headers, row) {
  const dateIdx = headers.indexOf('予約日');
  const depIdx = headers.indexOf('出発時刻');
  const arrIdx = headers.indexOf('到着時刻');
  if (dateIdx === -1 || arrIdx === -1) return false;
  const toText = function (v, pattern) {
    return v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', pattern) : String(v || '');
  };
  const at = reservationArrivalMs(
    toText(row[dateIdx], 'yyyy-MM-dd'),
    depIdx === -1 ? '' : toText(row[depIdx], 'HH:mm'),
    toText(row[arrIdx], 'HH:mm')
  );
  return at !== null && Date.now() >= at;
}

// 予約の到着時刻(ミリ秒)。日付か到着時刻が読めなければ null。到着が出発より早い時刻なら、翌日
function reservationArrivalMs(date, departure, arrival) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(arrival)) return null;
  let ts = new Date(date + 'T' + (arrival.length === 4 ? '0' + arrival : arrival) + ':00+09:00').getTime();
  if (/^\d{1,2}:\d{2}$/.test(departure)) {
    const toMin = function (t) { const p = t.split(':'); return Number(p[0]) * 60 + Number(p[1]); };
    if (toMin(arrival) < toMin(departure)) ts += 24 * 60 * 60 * 1000;
  }
  return ts;
}

/**
 * 運行情報の配信
 */
function handleOperationStatus(replyToken) {
  const summary = buildDisruptionSummary();
  const statusText = "🚆【神埼鉄道 運行情報】\n\n" +
    summary.lines.map(l => `・${l.lineName}：${l.status} (${l.message})`).join('\n') +
    "\n\n" + summary.summary;

  replyToLine(replyToken, [{ type: 'text', text: statusText }]);
}

// アプリの管理者コンソール・LINE応答が共有する運行支障情報の保存キー
const DISRUPTIONS_PROPERTY_KEY = 'OPERATION_DISRUPTIONS';

const DISRUPTION_LINE_DEFS = [
  { id: 'kanzaki', name: '神埼線' },
  { id: 'kanzaki_kosoku', name: '神埼高速線' },
  { id: 'saichi', name: '埼千環状線' },
  { id: 'tsuchiura', name: '土浦線' },
];

// 高宮線(TK)の公開の日時。アプリ側(src/utils/tkLine.ts の TK_LAUNCH_AT)と、同じ日時にする
// (tests/gasTkLaunch.test.ts が、そろっているかを見張る)。GAS の時計は全員同じ。この時刻になるまで、高宮線は、
// LINE の運行情報の返信・アプリが取りに来る運行支障のデータの、どこにも出さない(公開の前に、先に見えてしまわないように)。
const TK_LAUNCH_AT = '2026-11-20T08:00:00+09:00';
const TK_LAUNCH_AT_MS = Date.parse(TK_LAUNCH_AT);
const DISRUPTION_LINE_TK = { id: 'takamiya', name: '高宮線' }; // アプリの運行支障の路線ID(disruptionManager.ts の 'takamiya')と同じ

function isTkLaunched() {
  return Date.now() >= TK_LAUNCH_AT_MS;
}

// 運行情報に載せる路線(公開の前は、4路線のまま)
function disruptionLineDefs() {
  return isTkLaunched() ? DISRUPTION_LINE_DEFS.concat([DISRUPTION_LINE_TK]) : DISRUPTION_LINE_DEFS;
}

/**
 * 保存済みの運行支障・運行予報データを取得(無ければ空)
 */
function getStoredDisruptionsData() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(DISRUPTIONS_PROPERTY_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const now = Date.now();
      // 自動解除の時刻を過ぎた運行支障・期限切れの予報は返さない(LINE返信・アプリ共通)
      const disruptions = {};
      const stored = parsed.disruptions || {};
      Object.keys(stored).forEach(function (key) {
        const d = stored[key];
        if (key === DISRUPTION_LINE_TK.id && !isTkLaunched()) return; // 高宮線は、公開の前は、返さない
        if (!d.expiresAtTimestamp || now < d.expiresAtTimestamp) disruptions[key] = d;
      });
      const forecasts = (parsed.forecasts || []).filter(function (f) {
        return f.isActive !== false && (!f.expiresAtTimestamp || now < f.expiresAtTimestamp);
      });
      return { disruptions: disruptions, forecasts: forecasts };
    } catch (err) {
      logInternalError('運行支障データの解析に失敗', err);
    }
  }
  return { disruptions: {}, forecasts: [] };
}

/**
 * ① アプリ・LINEからの運行支障情報取得
 */
function handleGetDisruptions() {
  const data = getStoredDisruptionsData();
  return createJsonResponse({ status: 'success', disruptions: data.disruptions, forecasts: data.forecasts });
}

/**
 * ② 管理者コンソールからの運行支障情報の保存
 */
function handleSetDisruptions(disruptions, forecasts, adminToken) {
  // 管理トークン(スクリプトプロパティ ADMIN_TOKEN)が未設定、または一致しなければ書き換えさせない(失敗が続けば、しばらく断る)
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const props = PropertiesService.getScriptProperties();
  const data = { disruptions: disruptions || {}, forecasts: forecasts || [] };
  props.setProperty(DISRUPTIONS_PROPERTY_KEY, JSON.stringify(data));
  return createJsonResponse({ status: 'success' });
}

/**
 * 保存済みデータから、LINE返信・アプリ双方で使える運行情報サマリーを生成
 */
function buildDisruptionSummary() {
  const disruptions = getStoredDisruptionsData().disruptions;
  let hasDelay = false;
  const delayedNames = [];

  const lines = disruptionLineDefs().map(function (def) {
    const d = disruptions[def.id] || (def.id === 'saichi' ? disruptions['saichi_loop'] : null);
    let status = '平常運転';
    let message = '現在、全線でほぼ平常通り運転しております。';

    if (d && d.statusType && d.statusType !== 'normal') {
      hasDelay = true;
      if (d.statusType === 'suspended') {
        status = '運転見合わせ';
        delayedNames.push(def.name + '(見合わせ)');
      } else if (d.statusType === 'partially_suspended') {
        status = '一部運休';
        delayedNames.push(def.name + '(一部運休)');
      } else {
        status = d.maxDelayMinutes > 0 ? ('遅延 (最大約' + d.maxDelayMinutes + '分)') : '一部遅延';
        delayedNames.push(def.name + '(遅延)');
      }

      if (d.useCustomMessage && d.customMessage && d.customMessage.trim()) {
        message = d.customMessage.trim();
      } else if (d.statusType === 'suspended') {
        message = '現在、' + (d.section || '全線') + 'での' + (d.reason || '安全確認') + 'の影響により、運転を見合わせております。' + (d.durationUntil ? ('（' + d.durationUntil + '再開見込み）') : '');
      } else if (d.statusType === 'partially_suspended') {
        message = '現在、' + (d.reason || '安全確認') + 'の影響により、' + (d.section || '全線') + 'で一部列車の運転を取り止めております。';
      } else {
        message = '現在、' + (d.section || '全線') + 'での' + (d.reason || '安全確認') + 'の影響により、最大約' + (d.maxDelayMinutes || 5) + '分の遅延が発生しております。' + (d.durationUntil ? ('（' + d.durationUntil + '復旧見込み）') : '');
      }
    }

    return { id: def.id, lineName: def.name, status: status, message: message };
  });

  const summary = hasDelay
    ? ('【運行支障情報】' + delayedNames.join('、') + 'が発生しております。')
    : '現在、神埼鉄道グループ全線でほぼ平常通り運転しております。\n(列車ごとの数分程度の遅れは、アプリの「列車位置」でご確認いただけます)';

  return { hasDelay: hasDelay, summary: summary, lines: lines };
}

/**
 * LINE Messaging API 返信実行
 */
function replyToLine(replyToken, messages) {
  const token = CONFIG.ACCESS_TOKEN;
  if (!token || token.includes('★')) {
    // お客様のLINEには何も出さず、GASの実行ログ(エラー)にだけ残す
    console.error('[LINE返信失敗] アクセストークンが未設定です(スクリプト プロパティ LINE_CHANNEL_ACCESS_TOKEN を確認してください)');
    return;
  }

  try {
    const res = UrlFetchApp.fetch(CONFIG.LINE_REPLY_URL, {
      method: 'post',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      payload: JSON.stringify({
        replyToken: replyToken,
        messages: messages
      }),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code !== 200) {
      console.error('[LINE返信失敗] status=' + code + ' ' + String(res.getContentText()).slice(0, 300));
    }
  } catch (err) {
    logInternalError('[LINE返信失敗]', err);
  }
}

/**
 * スプレッドシート「クーポン発行ログ」への自動記録（※GASからの自動返信はなし）
 */
function logCouponIssue(userId, course) {
  try {
    const ss = getDataSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_COUPON_LOGS);

    if (!sheet) {
      sheet = ss.insertSheet(SHEET_COUPON_LOGS);
      sheet.appendRow([
        '発行日時',
        'LINE_USER_ID',
        'コースID',
        'コース名',
        '特典内容',
        'ステータス'
      ]);
      sheet.getRange('A1:F1').setBackground('#06C755').setFontColor('#FFFFFF').setFontWeight('bold');
      sheet.setFrozenRows(1);
    }

    const timestamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
    sheet.appendRow([
      timestamp,
      sheetSafe(userId),
      course.courseId,
      course.courseName,
      course.reward,
      'キーワード受信'
    ]);
  } catch (err) {
    logInternalError('クーポンログ記録エラー', err);
  }
}

// 予約台帳の列(この順で作成。既存の台帳には不足している列だけ後ろへ追加する)
const RESERVATION_HEADERS = [
  '予約日時', '予約番号', 'LINE_USER_ID', '列車名', '号車', '座席番号', '席種',
  '乗車駅', '降車駅', '合計金額', 'ステータス', '会員ID', '予約日', '出発時刻', '到着時刻', '乗車日時', '初回登録日時', '初回の内容',
  '乗車駅番号', '降車駅番号' // 座席の重なりの判定に使う、列車の停車駅の並びの番号(アプリが送ったときだけ)
];

function getOrCreateReservationsSheet() {
  const ss = getDataSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_RESERVATIONS);
    sheet.appendRow(RESERVATION_HEADERS);
    sheet.getRange(1, 1, 1, RESERVATION_HEADERS.length).setBackground('#5B21B6').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else {
    // 古い台帳(11列)には、不足している見出しを後ろへ追加する
    const lastCol = Math.max(sheet.getLastColumn(), 1);
    const existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    RESERVATION_HEADERS.forEach(function (h) {
      if (existing.indexOf(h) === -1) {
        const col = existing.filter(function (v) { return v !== ''; }).length + 1;
        sheet.getRange(1, col).setValue(h);
        existing[col - 1] = h;
      }
    });
  }
  return sheet;
}

/**
 * アクセス数の記録用シート(日付, 端末ID, 起動回数, 初回起動, 最終起動, アプリ版数)
 * 横の「アクセス日計」シートに、日ごとの端末数・起動回数を自動集計する
 */
function getOrCreateAccessSheet() {
  const ss = getDataSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ACCESS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ACCESS);
    const headers = ['日付', '端末ID', '起動回数', '初回起動', '最終起動', 'アプリ版数'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setBackground('#5B21B6').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.getRange('A:A').setNumberFormat('@'); // 日付を文字列のまま保持する
    sheet.setFrozenRows(1);

    const summary = ss.insertSheet(SHEET_ACCESS_SUMMARY);
    summary.getRange('A1').setFormula(
      '=QUERY(\'' + SHEET_ACCESS + '\'!A:C, "select A, count(B), sum(C) where A is not null and A <> \'日付\' group by A order by A desc label A \'日付\', count(B) \'端末数\', sum(C) \'起動回数\'", 1)'
    );
  }
  return sheet;
}

/**
 * アプリを開いたことを1件記録する(同じ日・同じ端末は起動回数を増やす)
 * 保存するのは、端末ごとに自動で作られる乱数ID・日付・起動回数・アプリ版数のみ
 */
function handleAccessPing(deviceId, version) {
  const id = String(deviceId || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(id)) {
    return createJsonResponse({ status: 'ignored' });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'ignored' });
  }

  try {
    const sheet = getOrCreateAccessSheet();
    const now = new Date();
    const today = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd');
    const nowText = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
    const ver = limitText(version, 20);

    // 行は日付順に追記されるので、末尾から今日の分だけ調べる
    const lastRow = sheet.getLastRow();
    const startRow = Math.max(2, lastRow - 4999);
    const todayRows = [];
    let found = -1;
    if (lastRow >= 2) {
      const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, 3).getValues();
      for (let i = values.length - 1; i >= 0; i--) {
        const d = values[i][0] instanceof Date
          ? Utilities.formatDate(values[i][0], 'Asia/Tokyo', 'yyyy-MM-dd')
          : String(values[i][0]);
        if (d !== today) break;
        todayRows.push(i);
        if (String(values[i][1]) === id) { found = startRow + i; break; }
      }
    }

    if (found > 0) {
      const count = Number(sheet.getRange(found, 3).getValue()) || 0;
      sheet.getRange(found, 3).setValue(count + 1);
      sheet.getRange(found, 5, 1, 2).setValues([[nowText, sheetSafe(ver)]]);
    } else if (todayRows.length < 3000) {
      // 1日3000端末を超える記録は行わない(いたずらでシートが膨らむのを防ぐ)
      sheet.appendRow([today, id, 1, nowText, nowText, sheetSafe(ver)]);
    }
    return createJsonResponse({ status: 'success' });
  } finally {
    lock.releaseLock();
  }
}

function limitText(value, max) {
  return String(value === undefined || value === null ? '' : value).slice(0, max);
}

// シートに書く文字が「=」「+」「-」「@」で始まると、シートが式として動かす(外へデータを送る式も作れる)。
// 先頭に ' を付けて、ただの文字として書く(読み戻すと ' は付いていない)。
// 利用者・LINE から来る文字は、シートに書く前に、必ずこれを通す。文字の書式にしてある列には、通さない(' がそのまま残る)
function sheetSafe(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

// 予約台帳の1行が、まだ終わっていない予約か(取消でない・予約日と到着時刻が、まだ先)。
// 到着時刻が無い行は、予約日の終わり(翌日の0時)まで有効。予約日も無い行は、予約日時から24時間
function isReservationRowActive(headers, row) {
  const statusIdx = headers.indexOf('ステータス');
  if (statusIdx !== -1 && String(row[statusIdx]) === 'キャンセル') return false;
  const dateIdx = headers.indexOf('予約日');
  const arrIdx = headers.indexOf('到着時刻');
  const date = dateIdx === -1 ? '' : cellText(row[dateIdx], 'yyyy-MM-dd');
  const arrival = arrIdx === -1 ? '' : cellText(row[arrIdx], 'HH:mm');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{1,2}:\d{2}$/.test(arrival)) return !isReservationRowExpired(headers, row);
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return Date.now() < new Date(date + 'T00:00:00+09:00').getTime() + DAY_MS;
  const madeIdx = headers.indexOf('予約日時');
  const made = madeIdx === -1 ? '' : cellText(row[madeIdx], 'yyyy/MM/dd HH:mm:ss');
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(made);
  if (m) return Date.now() < new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + '+09:00').getTime() + DAY_MS;
  return true; // 日時が何も読めない行は、終わったとは言えない
}

// 停車駅の並びの番号(0以上の整数)。読めなければ null
function parseStopIndex(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'number' && !/^\d{1,3}$/.test(String(v))) return null;
  const n = Number(v);
  return isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 300 ? n : null;
}

// 乗車駅・降車駅の番号から、区間(半開区間 [乗車, 降車))を作る。どちらかが読めない・順番が逆のときは、全区間
function seatRange(boardIdx, destIdx) {
  const b = parseStopIndex(boardIdx);
  const d = parseStopIndex(destIdx);
  if (b === null || d === null || b >= d) return { from: -Infinity, to: Infinity };
  return { from: b, to: d };
}

// 区間が重なるか(降車駅 = 次の人の乗車駅 は、重ならない)
function seatRangesOverlap(a, b) {
  return a.from < b.to && b.from < a.to;
}

// 座席の並び(カンマ区切り)。自由席は、空(対象外)
function seatList(seatNo) {
  const text = normalizeSeatNo(seatNo);
  if (!text || FREE_SEAT_PATTERN.test(text)) return [];
  return text.split(',').map(function (v) { return v.trim(); }).filter(function (v) { return v !== ''; });
}

// 同じ日・同じ列車・同じ号車・同じ席で、区間が重なる、ほかの予約(取消でないもの。自分の予約番号は除く)があるか。呼ぶ側が、ロックを持っていること
function hasSeatConflict(headers, data, orderId, values, range) {
  const seats = seatList(values['座席番号']);
  if (seats.length === 0 || !values['予約日'] || !values['列車名'] || !values['号車']) return false;
  const col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    if (String(r[col['予約番号']]) === orderId) continue;
    if (String(r[col['ステータス']]) === 'キャンセル') continue;
    if (cellText(r[col['予約日']], 'yyyy-MM-dd') !== values['予約日']) continue;
    if (String(r[col['列車名']]) !== values['列車名']) continue;
    if (Number(r[col['号車']]) !== Number(values['号車'])) continue;
    const other = seatList(r[col['座席番号']]);
    if (!seats.some(function (x) { return other.indexOf(x) !== -1; })) continue;
    const otherRange = seatRange(col['乗車駅番号'] === undefined ? '' : r[col['乗車駅番号']], col['降車駅番号'] === undefined ? '' : r[col['降車駅番号']]);
    if (seatRangesOverlap(range, otherRange)) return true;
  }
  return false;
}

// 台帳の1行の、明細(デリバリーの商品・割引・N-POINT払い)。読めなければ、空
function readReservationDetail(headers, row) {
  const idx = headers.indexOf('明細');
  if (idx === -1 || !row[idx]) return { items: [], itemDiscount: 0, pointsUsed: 0 };
  try {
    const d = JSON.parse(String(row[idx]));
    return {
      items: Array.isArray(d.items) ? d.items : [],
      itemDiscount: Math.max(0, Math.floor(Number(d.itemDiscount)) || 0),
      pointsUsed: Math.max(0, Math.floor(Number(d.pointsUsed)) || 0)
    };
  } catch (err) {
    return { items: [], itemDiscount: 0, pointsUsed: 0 };
  }
}

/**
 * 自分の、未終了の予約(取消でない・到着時刻がまだ先)を返す。アプリが、画面を作り直すのに必要な項目だけ。ログイン証が要る。
 * LINE_USER_ID は返さない
 */
function handleGetMyReservations(sessionToken) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  try {
    const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
    if (!sheet || sheet.getLastRow() < 2) return createJsonResponse({ status: 'success', reservations: [] });
    const data = sheet.getDataRange().getValues();
    const headers = data[0];
    const col = {};
    headers.forEach(function (h, i) { col[h] = i; });
    const text = function (row, name, pattern) { return col[name] === undefined ? '' : cellText(row[col[name]], pattern); };
    const out = [];
    for (let i = data.length - 1; i >= 1 && out.length < MAX_ACTIVE_RESERVATIONS; i--) {
      const row = data[i];
      if (String(row[col['会員ID']]) !== a.memberId) continue;
      if (!isReservationRowActive(headers, row)) continue;
      const detail = readReservationDetail(headers, row);
      out.push({
        orderId: String(row[col['予約番号']]),
        trainName: text(row, '列車名'),
        carNo: Number(row[col['号車']]) || 0,
        seatNo: text(row, '座席番号'),
        seatType: text(row, '席種'),
        boardingStation: text(row, '乗車駅'),
        destinationStation: text(row, '降車駅'),
        departureTime: text(row, '出発時刻', 'HH:mm'),
        arrivalTime: text(row, '到着時刻', 'HH:mm'),
        reservedDate: text(row, '予約日', 'yyyy-MM-dd'),
        totalPrice: Number(row[col['合計金額']]) || 0,
        boardIdx: parseStopIndex(col['乗車駅番号'] === undefined ? '' : row[col['乗車駅番号']]),
        destIdx: parseStopIndex(col['降車駅番号'] === undefined ? '' : row[col['降車駅番号']]),
        items: detail.items,
        itemDiscount: detail.itemDiscount,
        pointsUsed: detail.pointsUsed,
        boarded: text(row, '乗車日時') !== ''
      });
    }
    return createJsonResponse({ status: 'success', reservations: out });
  } catch (err) {
    return internalErrorResponse('getMyReservations', err);
  }
}

const OCCUPIED_CACHE_SECONDS = 30;

/**
 * 公開用: 指定の日・列車・号車の、予約済みの席と、区間の番号だけを返す(取消でない予約。自由席は含めない)。会員の情報は、一切、返さない。30秒だけ覚える
 */
function handleGetOccupiedSeats(date, trainName, carNo) {
  const d = String(date === undefined || date === null ? '' : date);
  const train = limitText(trainName, 60).trim();
  const car = Number(carNo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !train || !isFinite(car) || Math.floor(car) !== car || car < 1 || car > 30) {
    return createJsonResponse({ status: 'error', code: 'invalid', message: '日付・列車・号車を、確かめてください。' });
  }
  try {
    const cache = CacheService.getScriptCache();
    const key = 'occupied_' + d + '|' + train + '|' + car;
    const cached = cache.get(key);
    if (cached) return createJsonResponse({ status: 'success', seats: JSON.parse(cached) });
    const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
    const seats = [];
    if (sheet && sheet.getLastRow() >= 2) {
      const data = sheet.getDataRange().getValues();
      const headers = data[0];
      const col = {};
      headers.forEach(function (h, i) { col[h] = i; });
      for (let i = 1; i < data.length; i++) {
        const r = data[i];
        if (String(r[col['ステータス']]) === 'キャンセル') continue;
        if (cellText(r[col['予約日']], 'yyyy-MM-dd') !== d) continue;
        if (String(r[col['列車名']]) !== train) continue;
        if (Number(r[col['号車']]) !== car) continue;
        const range = { from: parseStopIndex(col['乗車駅番号'] === undefined ? '' : r[col['乗車駅番号']]), to: parseStopIndex(col['降車駅番号'] === undefined ? '' : r[col['降車駅番号']]) };
        // 区間が読めない・順番が逆の行は、全区間(from / to を null)
        const full = range.from === null || range.to === null || range.from >= range.to;
        seatList(r[col['座席番号']]).forEach(function (seat) {
          seats.push({ seat: seat, from: full ? null : range.from, to: full ? null : range.to });
        });
      }
    }
    // 初日の出号は、お試し会員が押さえた席も(端末番号は返さない)
    if (isNewYearRide(d, train)) {
      readTrialRows().forEach(function (t) {
        if (t.train !== train || t.car !== car) return;
        t.seats.forEach(function (seat) { seats.push({ seat: seat, from: null, to: null }); });
      });
    }
    try {
      cache.put(key, JSON.stringify(seats), OCCUPIED_CACHE_SECONDS);
    } catch (ignored) {
      // 覚えられなくても、返す
    }
    return createJsonResponse({ status: 'success', seats: seats });
  } catch (err) {
    return internalErrorResponse('getOccupiedSeats', err);
  }
}

// ---- 初日の出号の、お試し会員(ログインなし)の席 ----
// 会員の予約の台帳・ポイントには混ぜず、別のシートに置く。残すのは、下の6列だけ(名前などは、受け取らない)。
// 席を手で空けるときは、このシートの行を消す(30秒ほどで反映)。
const SHEET_TRIAL_SEATS = 'お試し予約席';
const TRIAL_SEAT_HEADERS = ['日時', '列車名', '号車', '席', '端末番号', '控え番号'];
const NEW_YEAR_DATE = '2027-01-01';
const NEW_YEAR_TRAIN_NAMES = [1, 3, 5, 7, 9].map(function (n) { return '臨時特急 初日の出' + n + '号'; });
const TRIAL_OPENS_AT = '2026-12-20T10:00:00+09:00';
const TRIAL_CLOSES_AT = '2026-12-30T00:00:00+09:00'; // 12/29の23:59まで
// 1端末が、いま押さえていられる数(取り消すと戻る)
const TRIAL_MAX_TRAINS = 2;
const TRIAL_MAX_SEATS_PER_TRAIN = 6;
const TRIAL_MAX_SEATS = 12;

function isNewYearRide(date, trainName) {
  return date === NEW_YEAR_DATE && NEW_YEAR_TRAIN_NAMES.indexOf(trainName) !== -1;
}

// 1号車は 1〜8列の A〜C、2〜6号車は 1〜10列の A〜D
function isNewYearSeat(carNo, seat) {
  const m = /^([1-9]|10)([A-D])$/.exec(seat);
  if (!m) return false;
  return carNo === 1 ? Number(m[1]) <= 8 && m[2] !== 'D' : true;
}

function readTrialRows() {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_TRIAL_SEATS);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getDataRange().getValues().slice(1).map(function (r, i) {
    return { row: i + 2, train: String(r[1]), car: Number(r[2]), seats: seatList(r[3]), device: String(r[4]), receipt: String(r[5]) };
  });
}

function trialSeatsOverlap(rows, trainName, carNo, seats) {
  return rows.some(function (t) {
    return t.train === trainName && t.car === carNo && seats.some(function (x) { return t.seats.indexOf(x) !== -1; });
  });
}

// 会員の予約が、お試し会員の席と重なるか(呼ぶ側が、ロックを持っていること)
function hasTrialSeatConflict(values) {
  if (!isNewYearRide(values['予約日'], values['列車名'])) return false;
  return trialSeatsOverlap(readTrialRows(), values['列車名'], Number(values['号車']), seatList(values['座席番号']));
}

function clearOccupiedCache(trainName, carNo) {
  try {
    CacheService.getScriptCache().remove('occupied_' + NEW_YEAR_DATE + '|' + trainName + '|' + carNo);
  } catch (ignored) {
    // 消せなくても、30秒で切れる
  }
}

function trialError(code, message) {
  return createJsonResponse({ status: 'error', code: code, message: message });
}

function handleHoldTrialSeats(json) {
  const deviceId = String(json.deviceId || '');
  const receipt = String(json.receipt || '');
  const train = String(json.trainName || '');
  const car = Number(json.carNo);
  const seats = String(json.seatNo || '').slice(0, 60).split(',').map(function (v) { return v.trim(); });
  if (
    !/^[A-Za-z0-9-]{16,64}$/.test(deviceId) || !/^[A-Za-z0-9-]{3,40}$/.test(receipt) ||
    !isNewYearRide(json.date, train) || [1, 2, 3, 4, 5, 6].indexOf(car) === -1 ||
    seats.length > TRIAL_MAX_SEATS_PER_TRAIN ||
    !seats.every(function (x, i) { return isNewYearSeat(car, x) && seats.indexOf(x) === i; })
  ) {
    return trialError('invalid', '予約内容が正しくありません。');
  }
  const now = new Date().getTime();
  if (now < Date.parse(TRIAL_OPENS_AT) || now >= Date.parse(TRIAL_CLOSES_AT)) return trialError('closed', '受付の時間外です。');

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return trialError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
  }
  try {
    const rows = readTrialRows();
    const same = rows.filter(function (t) { return t.receipt === receipt; });
    if (same.length > 0) {
      // 同じ中身の送り直しは、成功にする
      const t = same[0];
      return t.device === deviceId && t.train === train && t.car === car && t.seats.join(',') === seats.join(',')
        ? createJsonResponse({ status: 'success' })
        : trialError('invalid', '予約内容が正しくありません。');
    }

    const mine = rows.filter(function (t) { return t.device === deviceId; });
    const count = function (list) { return list.reduce(function (n, t) { return n + t.seats.length; }, 0); };
    const trains = mine.map(function (t) { return t.train; }).filter(function (v, i, all) { return all.indexOf(v) === i; });
    if (trains.indexOf(train) === -1 && trains.length >= TRIAL_MAX_TRAINS) {
      return trialError('trial_limit', 'お試しの予約は、' + TRIAL_MAX_TRAINS + '列車までです。');
    }
    if (count(mine.filter(function (t) { return t.train === train; })) + seats.length > TRIAL_MAX_SEATS_PER_TRAIN) {
      return trialError('trial_limit', 'お試しの予約は、1列車' + TRIAL_MAX_SEATS_PER_TRAIN + '席までです。');
    }
    if (count(mine) + seats.length > TRIAL_MAX_SEATS) {
      return trialError('trial_limit', 'お試しの予約は、合計' + TRIAL_MAX_SEATS + '席までです。');
    }

    const members = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
    const data = members && members.getLastRow() >= 2 ? members.getDataRange().getValues() : null;
    const values = { '座席番号': seats.join(','), '予約日': NEW_YEAR_DATE, '列車名': train, '号車': car };
    if (trialSeatsOverlap(rows, train, car, seats) || (data && hasSeatConflict(data[0], data, '', values, seatRange('', '')))) {
      return trialError('seat_taken', 'その座席は、すでに予約されています。');
    }

    const sheet = getOrCreateSheetWithHeaders(SHEET_TRIAL_SEATS, TRIAL_SEAT_HEADERS, [1, 4, 5, 6]);
    sheet.appendRow([nowText(), train, car, seats.join(','), sheetSafe(deviceId), sheetSafe(receipt)]);
    clearOccupiedCache(train, car);
    return createJsonResponse({ status: 'success' });
  } finally {
    lock.releaseLock();
  }
}

// 端末番号と控え番号の両方が合う行だけを、消す
function handleReleaseTrialSeats(deviceId, receipt) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return trialError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
  }
  try {
    const found = readTrialRows().filter(function (t) { return t.device === String(deviceId || '') && t.receipt === String(receipt || ''); });
    if (found.length > 0) {
      const sheet = getDataSpreadsheet().getSheetByName(SHEET_TRIAL_SEATS);
      found.slice().reverse().forEach(function (t) {
        sheet.deleteRow(t.row);
        clearOccupiedCache(t.train, t.car);
      });
    }
    return createJsonResponse({ status: 'success' });
  } finally {
    lock.releaseLock();
  }
}

/**
 * 予約の登録・更新(予約番号が同じ行があれば更新する)
 */
function handleCreateReservation(sessionToken, order, awardPoints) {
  const memberId = verifySessionToken(sessionToken);
  if (!memberId) {
    return createJsonResponse({ status: 'error', code: 'session', message: 'ログインの有効期限が切れています。もう一度ログインしてください。' });
  }
  if (!order || typeof order !== 'object' || !/^[A-Za-z0-9-]{3,40}$/.test(String(order.orderId || ''))) {
    return createJsonResponse({ status: 'error', message: '予約内容が正しくありません。' });
  }

  const orderLimitError = checkOrderLimits(order) || (awardPoints === true ? checkOrderPrice(order) : null);
  if (orderLimitError) {
    return createJsonResponse({ status: 'error', code: 'order_limit', message: orderLimitError });
  }

  const member = findMemberById(memberId);
  if (!member) {
    return createJsonResponse({ status: 'error', message: '会員情報が見つかりません。' });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }

  try {
    const sheet = getOrCreateReservationsSheet();
    const data = sheet.getDataRange().getValues();
    const headers = data[0];
    const col = {};
    headers.forEach(function (h, i) { col[h] = i; });

    const values = {
      '予約日時': Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'),
      '予約番号': String(order.orderId),
      'LINE_USER_ID': member.lineUserId || '',
      '列車名': limitText(order.trainName, 60),
      '号車': Number(order.carNo) || '',
      '座席番号': normalizeSeatNo(order.seatNo),
      '席種': limitText(order.seatType, 20),
      '乗車駅': limitText(order.boardingStation, 30),
      '降車駅': limitText(order.destinationStation, 30),
      '合計金額': Math.max(0, Math.min(Number(order.totalPrice) || 0, 1000000)),
      'ステータス': '予約確定',
      '会員ID': memberId,
      '予約日': limitText(order.reservedDate, 10),
      '出発時刻': limitText(order.departureTime, 5),
      '到着時刻': limitText(order.arrivalTime, 5),
      '乗車駅番号': '',
      '降車駅番号': ''
    };
    // 座席の重なりの判定に使う、乗る駅・降りる駅の番号(アプリが送ったときだけ。順番が正しいときだけ保存する)
    const stopRange = seatRange(order.boardIdx, order.destIdx);
    if (isFinite(stopRange.from) && isFinite(stopRange.to)) {
      values['乗車駅番号'] = stopRange.from;
      values['降車駅番号'] = stopRange.to;
    }

    let firstRegisteredAt = nowText(); // 最初に登録された日時(更新では、変えない。イベントのごほうびの判定が、予約の時刻に使う)
    // 最初に登録された、列車・区間・日付・発車時刻(更新では、変えない)。イベントのごほうびの判定は、現在の列ではなく、これだけを見る
    // (更新で、判定に使う列を書き換えて、条件を迂回されないように)
    let firstContent = JSON.stringify({
      train: values['列車名'], from: values['乗車駅'], to: values['降車駅'], date: values['予約日'], dep: values['出発時刻']
    });
    let targetRow = -1;
    let previousTotal = null; // 更新のとき、更新前の合計金額(デリバリーを足したときのポイントを求める)
    let previousBasis = 0;    // これまでに、ポイントを計算した、いちばん大きい合計金額(下げて、また上げても、二重に付かない)
    let boardedAt = '';       // QR乗車券を「利用する」で乗車済みにした日時(更新で消すと、同じ QR がまた使えてしまう)
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][col['予約番号']]) === values['予約番号']) {
        if (String(data[i][col['会員ID']]) !== memberId) {
          return createJsonResponse({ status: 'error', message: 'この予約番号は使用できません。' });
        }
        // 取り消した予約は、同じ番号で出し直せない(取消で消したポイントを、また付けられてしまう)
        if (awardPoints && String(data[i][col['ステータス']]) === 'キャンセル') {
          return createJsonResponse({ status: 'error', message: 'この予約は取り消されています。新しく予約してください。' });
        }
        targetRow = i + 1;
        previousTotal = Number(data[i][col['合計金額']]) || 0;
        previousBasis = readPointBasis(col['明細'] !== undefined ? data[i][col['明細']] : '');
        boardedAt = col['乗車日時'] !== undefined ? cellText(data[i][col['乗車日時']]) : '';
        firstRegisteredAt = col['初回登録日時'] !== undefined ? cellText(data[i][col['初回登録日時']]) : '';
        firstContent = col['初回の内容'] !== undefined ? cellText(data[i][col['初回の内容']]) : '';
        break;
      }
    }

    // 公開後のアプリ: 同じ席の、重なる区間の予約は断る(ほかの会員も含む。自分の予約番号の更新は、自分の行を除いて調べる)
    if (awardPoints && ENFORCE_SEAT_CONFLICT && (hasSeatConflict(headers, data, values['予約番号'], values, stopRange) || hasTrialSeatConflict(values))) {
      // 新しい予約が断られたときは、その予約番号のために引いた N-POINT を戻す(すでにある予約の更新が断られたときは、予約が残っているので、戻さない)
      const refunded = targetRow === -1 ? refundSpentPoints(memberId, values['予約番号']) : 0;
      return createJsonResponse(refusalWithRefund({ status: 'error', code: 'seat_taken', message: 'その座席は、すでに予約されています。' }, refunded));
    }
    // 公開後のアプリ: 新しい予約は、同じ会員の未終了の予約が、MAX_ACTIVE_PER_MEMBER 件あれば断る。
    // 同じ日・同じ列車名の未終了の予約が、すでにあるときも断る(同時刻の別の列車は、止めない)。同じ予約番号の更新は、通す
    // どちらも、この1回の走査で調べる(シートを読み直さない)
    if (awardPoints && ENFORCE_ONE_ACTIVE && targetRow === -1) {
      let activeNow = 0;
      let sameTrain = false;
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][col['会員ID']]) !== memberId) continue;
        if (!isReservationRowActive(headers, data[i])) continue;
        activeNow++;
        if (
          String(data[i][col['列車名']]).trim() === values['列車名'] &&
          cellText(data[i][col['予約日']], 'yyyy-MM-dd') === values['予約日']
        ) sameTrain = true;
      }
      if (activeNow >= MAX_ACTIVE_PER_MEMBER) {
        const refunded = refundSpentPoints(memberId, values['予約番号']);
        return createJsonResponse(refusalWithRefund({ status: 'error', code: 'active_exists', message: 'ご予約は2件までです。' }, refunded));
      }
      if (sameTrain) {
        const refunded = refundSpentPoints(memberId, values['予約番号']);
        return createJsonResponse(refusalWithRefund({ status: 'error', code: 'same_train', message: 'その列車は、同じ日に、すでにご予約があります。' }, refunded));
      }
    }

    // 公開後のアプリ: 新しい予約は、まだ乗っていない予約が多すぎるときは受けない(シートが膨らむのを防ぐ)
    if (awardPoints && targetRow === -1) {
      let active = 0;
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][col['会員ID']]) !== memberId) continue;
        if (String(data[i][col['ステータス']]) === 'キャンセル') continue;
        if (isReservationRowExpired(headers, data[i])) continue;
        active++;
      }
      if (active >= MAX_ACTIVE_RESERVATIONS) {
        return createJsonResponse({ status: 'error', message: '一度に持てる予約の数の上限です。乗車後か、取消のあとに、もう一度お試しください。' });
      }
    }

    values['乗車日時'] = boardedAt;
    values['初回登録日時'] = firstRegisteredAt;
    values['初回の内容'] = firstContent;
    const row = headers.map(function (h) { return values[h] !== undefined ? sheetSafe(values[h]) : ''; });
    if (targetRow === -1) {
      sheet.appendRow(row);
      targetRow = sheet.getLastRow();
    } else {
      sheet.getRange(targetRow, 1, 1, row.length).setValues([row]);
    }
    // 日付・時刻は文字列のまま保存する(シートが日付型に変換しないように)
    ['予約日', '出発時刻', '到着時刻', '乗車日時', '初回登録日時', '初回の内容'].forEach(function (h) {
      const c = headers.indexOf(h);
      if (c !== -1) {
        const cell = sheet.getRange(targetRow, c + 1);
        cell.setNumberFormat('@');
        cell.setValue(values[h]);
      }
    });

    // 公開後のアプリ: 明細(デリバリーの商品と割引)を残し、ポイントをサーバーが付ける
    if (awardPoints) {
      // ポイントは、上限までの金額で計算する。前の金額は、「これまでに計算したいちばん大きい金額」と比べる
      const pointsTotal = Math.min(values['合計金額'], POINT_BASIS_CAP);
      const pointsFrom = previousTotal === null ? null : Math.min(Math.max(previousTotal, previousBasis), POINT_BASIS_CAP);
      saveReservationDetail(sheet, targetRow, order, Math.max(pointsTotal, pointsFrom || 0));
      // 還元率は、付ける時点のランク(この台帳の乗車済みの予約から数える)
      const percent = mileageSummary(rankRidesFrom(headers, data, memberId)).percent;
      awardReservationPoints(memberId, String(order.orderId), pointsTotal, pointsFrom, limitText(order.trainName, 60), percent);
    }

    return createJsonResponse({ status: 'success' });
  } finally {
    lock.releaseLock();
  }
}

// ---- 座席番号(複数席) ----
// 台帳の「座席番号」: 1席は '4B'、複数席は '4B,4C'(席ごとにカンマ)、自由席は '自由席' または '自由席×3'(人数)。
// 号車は1つ(同じ号車の席だけ)。席の数 = 人数(最大 MAX_SEATS)
const FREE_SEAT_PATTERN = /^自由席×(\d{1,3})$/;
const STRICT_SEAT_PATTERN = /^\d{1,2}[A-D]$/;

// 座席番号の文字から、席の名前の一覧を作る。自由席×3 は、自由席1・自由席2・自由席3(席ごとの利用の記録に使う)
function parseSeats(seatNo) {
  const text = String(seatNo === undefined || seatNo === null ? '' : seatNo).trim();
  const free = FREE_SEAT_PATTERN.exec(text);
  if (free) {
    const n = Math.min(Number(free[1]), MAX_SEATS);
    if (n <= 1) return ['自由席'];
    const seats = [];
    for (let i = 1; i <= n; i++) seats.push('自由席' + i);
    return seats;
  }
  const seats = text.split(',').map(function (v) { return v.trim(); }).filter(function (v) { return v !== ''; });
  return seats.length > 0 ? seats : [text];
}

// 席の数・重複・書式を調べる。問題があれば断りの文を返す(席が無い申告は、調べない)
function checkSeats(seatNo) {
  if (seatNo === undefined || seatNo === null || seatNo === '') return null;
  const text = String(seatNo).trim();
  const free = FREE_SEAT_PATTERN.exec(text);
  if (free) {
    const n = Number(free[1]);
    if (n > MAX_SEATS) return '座席は、' + MAX_SEATS + '席までです。';
    return n >= 1 ? null : '予約内容が正しくありません。';
  }
  const seats = text.split(',').map(function (v) { return v.trim(); }).filter(function (v) { return v !== ''; });
  if (seats.length > MAX_SEATS) return '座席は、' + MAX_SEATS + '席までです。';
  if (seats.length >= 2) {
    // 複数席のときだけ、書式を決める(席ごとの利用の記録に、席の名前をそのまま使うため)
    const seen = {};
    for (let i = 0; i < seats.length; i++) {
      if (!STRICT_SEAT_PATTERN.test(seats[i]) || seen[seats[i]]) return '予約内容が正しくありません。';
      seen[seats[i]] = true;
    }
  }
  return null;
}

// 台帳に書く座席番号(複数席は、空の席を除いて、カンマでつなぐ)
function normalizeSeatNo(seatNo) {
  const text = limitText(seatNo, 40).trim();
  if (FREE_SEAT_PATTERN.test(text) || text.indexOf(',') === -1) return text;
  return text.split(',').map(function (v) { return v.trim(); }).filter(function (v) { return v !== ''; }).join(',');
}

/**
 * 1回の注文の上限を調べる。問題があれば、断りの文を返す(無ければ null)。
 * 予約の登録・デリバリーの追加(同じ予約番号の更新)の、どちらも通る。ふつうの注文(駅弁数個)は、ここに届かない。
 * 明細(items)は、公開後のアプリだけが送るので、あるときだけ調べる。
 */
function checkOrderLimits(order) {
  const num = function (v) { return Number(v === undefined || v === null || v === '' ? 0 : v); };
  const total = num(order.totalPrice);
  const pointsUsed = num(order.pointsUsed);
  const discount = num(order.itemDiscount);
  if (!isFinite(total) || !isFinite(pointsUsed) || !isFinite(discount) || total < 0 || pointsUsed < 0 || discount < 0) {
    return '予約内容が正しくありません。';
  }
  if (total + pointsUsed > MAX_ORDER_TOTAL) {
    return '1回の注文の合計は、' + MAX_ORDER_TOTAL.toLocaleString() + '円までです。';
  }
  if (discount > MAX_ORDER_TOTAL) return '予約内容が正しくありません。';
  const seatError = checkSeats(order.seatNo);
  if (seatError) return seatError;
  if (order.items === undefined || order.items === null) return null;
  if (!Array.isArray(order.items) || order.items.length > MAX_ORDER_QUANTITY) {
    return '1回の注文は、合わせて' + MAX_ORDER_QUANTITY + '個までです。';
  }
  let quantitySum = 0;
  let itemsTotal = 0;
  for (let i = 0; i < order.items.length; i++) {
    const it = order.items[i];
    const q = it ? num(it.quantity) : 0;
    const price = it ? num(it.price) : 0;
    if (!isFinite(q) || !isFinite(price) || q < 0 || price < 0 || Math.floor(q) !== q) return '予約内容が正しくありません。';
    if (q > MAX_ITEM_QUANTITY) return '1つの商品は、' + MAX_ITEM_QUANTITY + '個までです。';
    quantitySum += q;
    itemsTotal += price * q;
  }
  if (quantitySum > MAX_ORDER_QUANTITY) return '1回の注文は、合わせて' + MAX_ORDER_QUANTITY + '個までです。';
  if (itemsTotal > MAX_ORDER_TOTAL + discount) return '1回の注文の合計は、' + MAX_ORDER_TOTAL.toLocaleString() + '円までです。';
  return null;
}

// ---- 予約の金額の「上限」の検査(ポイントが付く予約だけ) ----
// アプリが送る合計金額は、そのままでは信じられない(安い席の予約で、大きな金額を送れば、ポイントを水増しできる)。
// サーバーが、信頼できる形で持てる値(運賃表の最高の区分・特急料金・商品の価格)から、その予約の金額の上限を求め、超える申告は断る。
// 正しい予約を、1件も断らないことを優先する: 運賃は、距離を見ず、最高の区分(上限)で見る。クーポンの割引は、下限を見ない(割引で下がるだけ)。
// この表は、アプリの src/utils/fare.ts(運賃表)・ReservationTab.tsx(特急料金)・data/mockData.ts(商品)と同じ値にする
// (tests/gas.test.ts が、アプリ側の値と、そろっているかを見張る)。
const PRICE_FARE_MAX = 3300; // 運賃表の最高の区分(営業キロ200km超)。実際の路線は、最長でも約143km
// 特急料金(1席)。[列車名の頭, { 席種: 料金 }, 席種が表にないときの料金]。席種 special は、すみかぜの特別車
const EXPRESS_FEE_TABLE = [
  { prefix: '特急あやみ', fees: { standard: 750, reserved: 1150, green: 2200 }, other: 1150 },
  { prefix: '特急Nライナー', fees: {}, other: 1250 },
  { prefix: '特急(Nライナー)', fees: {}, other: 1250 },
  { prefix: '特急めぐり', fees: { megu: 2050 }, other: 1250 },
  // 高宮線の特急(全席指定・全区間一律)。普通車指定席 1,250円・特別車 2,200円
  { prefix: '特急すみかぜ', fees: { reserved: 1250, special: 2200 }, other: 1250 }
];
const EXPRESS_FEE_UNKNOWN_TRAIN = 2200; // 列車名が分からないときは、全種別の最高額
// 車内デリバリーの商品の価格(商品の番号 → 円)。表にない番号は断る
const EQUIP_ITEM_PRICES = { 'eq-01': 2850, 'eq-02': 2280, 'eq-03': 1250, 'eq-04': 780, 'eq-05': 2800, 'eq-06': 450 };

function expressFeeMax(trainName, seatType) {
  const name = String(trainName === undefined || trainName === null ? '' : trainName);
  for (let i = 0; i < EXPRESS_FEE_TABLE.length; i++) {
    const e = EXPRESS_FEE_TABLE[i];
    if (name.indexOf(e.prefix) !== 0) continue;
    const t = String(seatType === undefined || seatType === null ? '' : seatType);
    return Object.prototype.hasOwnProperty.call(e.fees, t) ? e.fees[t] : e.other;
  }
  return EXPRESS_FEE_UNKNOWN_TRAIN;
}

// その予約の、合計金額(N-POINTで払った分を含む)の上限を求めて、超えていれば断りの文を返す(無ければ null)。
// 上限 = (最高の運賃 + 特急料金) × 席の数 + 商品の合計(表の価格 × 個数)
function checkOrderPrice(order) {
  const seats = Math.min(Math.max(parseSeats(order.seatNo).length, 1), MAX_SEATS);
  let itemsTotal = 0;
  const items = Array.isArray(order.items) ? order.items : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const id = String(it.id === undefined || it.id === null ? '' : it.id);
    if (!Object.prototype.hasOwnProperty.call(EQUIP_ITEM_PRICES, id)) return '予約内容が正しくありません。';
    if (Number(it.price) !== EQUIP_ITEM_PRICES[id]) return '予約内容が正しくありません。';
    itemsTotal += EQUIP_ITEM_PRICES[id] * Math.floor(Number(it.quantity) || 0);
  }
  const gross = (Number(order.totalPrice) || 0) + (Number(order.pointsUsed) || 0);
  const upper = (PRICE_FARE_MAX + expressFeeMax(order.trainName, order.seatType)) * seats + itemsTotal;
  return gross > upper ? '予約内容が正しくありません。' : null;
}

/**
 * 予約の取消(行は残し、ステータスを「キャンセル」にする)
 */
function handleCancelReservation(sessionToken, orderId, awardPoints) {
  const memberId = verifySessionToken(sessionToken);
  if (!memberId) {
    return createJsonResponse({ status: 'error', code: 'session', message: 'ログインの有効期限が切れています。もう一度ログインしてください。' });
  }

  const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) return createJsonResponse({ status: 'success' });

  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const idCol = headers.indexOf('予約番号');
  const memberCol = headers.indexOf('会員ID');
  const statusCol = headers.indexOf('ステータス');
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === String(orderId) && String(data[i][memberCol]) === memberId) {
      sheet.getRange(i + 1, statusCol + 1).setValue('キャンセル');
    }
  }
  // 公開後のアプリ: その予約で付けたポイントを差し引く
  if (awardPoints) {
    revokeReservationPoints(memberId, String(orderId));
  }
  return createJsonResponse({ status: 'success' });
}

// ---- QR乗車券(署名つきの URL で、検札用の画面を開く。「利用する」で乗車済みにする) ----
// トークン = 予約番号 + '.' + 署名。署名は予約番号から、サーバーの鍵で作る(アプリは鍵を持てない)。
// 乗車済みかどうかは、予約台帳の「乗車日時」列が決める(トークンには入れない)。
const TICKET_SIG_LENGTH = 12;
const TICKET_TOKEN_PATTERN = /^([A-Za-z0-9-]{3,40})\.([A-Za-z0-9_-]{12})$/;

function ticketSignature(orderId) {
  // ログイン証の署名('会員ID.期限')と区別するため、接頭辞を付ける
  return signSessionPayload('ticket:' + orderId).slice(0, TICKET_SIG_LENGTH);
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 正しい署名なら予約番号を、そうでなければ null を返す
function verifyTicketToken(token) {
  if (typeof token !== 'string') return null;
  const m = TICKET_TOKEN_PATTERN.exec(token);
  if (!m) return null;
  return safeEqual(ticketSignature(m[1]), m[2]) ? m[1] : null;
}

// 予約台帳から、予約番号の行を探す(無ければ null)
function findTicketRow(sheet, orderId) {
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return null;
  const headers = data[0];
  const col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  if (col['予約番号'] === undefined) return null;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][col['予約番号']]) === orderId) {
      return { sheet: sheet, headers: headers, col: col, row: data[i], rowNumber: i + 1 };
    }
  }
  return null;
}

function ticketBoardedAt(found) {
  return found.col['乗車日時'] !== undefined ? cellText(found.row[found.col['乗車日時']]) : '';
}

// 「乗車日時」列の書き方:
//  - 1席の予約: 時刻だけ('2026/10/21 10:32:15')。昔からの書き方のまま
//  - 複数席の予約: 利用した席だけ '席=時刻' を ';' でつなぐ('4B=2026/10/21 10:32:15;4D=...')
//  - 昔の時刻だけが入った行は、その予約の全席が、その時刻に利用済みとして読む
const TICKET_TIME_PATTERN = /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/;

function ticketSeats(found) {
  return parseSeats(found.row[found.col['座席番号']]);
}

// 席ごとの利用時刻({ 席: 時刻 })。利用していない席は入らない
function ticketBoardings(found) {
  const cell = ticketBoardedAt(found).trim();
  const seats = ticketSeats(found);
  const result = {};
  if (!cell) return result;
  if (!TICKET_TIME_PATTERN.test(cell)) {
    cell.split(';').forEach(function (pair) {
      const i = pair.indexOf('=');
      if (i <= 0) return;
      const seat = pair.slice(0, i).trim();
      const time = pair.slice(i + 1).trim();
      if (time && seats.indexOf(seat) !== -1) result[seat] = time;
    });
    if (Object.keys(result).length > 0) return result;
  }
  // 昔の形(時刻だけ)や、読めない文字: 今までどおり、利用済みとして扱う
  seats.forEach(function (seat) { result[seat] = cell; });
  return result;
}

// 予約全体の状態(取消 → 期限切れ → 別の日 → 有効)。席ごとの利用は、ここに含めない
function reservationState(found) {
  if (String(found.row[found.col['ステータス']]) === 'キャンセル') return 'cancelled';
  if (isReservationRowExpired(found.headers, found.row)) return 'expired';
  // 予約日が今日より先 = 別の日(日またぎの夜行など、予約日が過去でも、到着前なら有効)
  const date = cellText(found.row[found.col['予約日']], 'yyyy-MM-dd');
  const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date > today) return 'otherDay';
  return 'valid';
}

// 券の状態: 取消 / 全席が利用済みなら used / それ以外は予約全体の状態
function ticketState(found) {
  const base = reservationState(found);
  if (base === 'cancelled') return base;
  const boardings = ticketBoardings(found);
  const allUsed = ticketSeats(found).every(function (seat) { return !!boardings[seat]; });
  return allUsed ? 'used' : base;
}

// 席ごとの状態: 取消なら全席 cancelled / 利用済みの席は used / それ以外は予約全体の状態
function ticketSeatList(found) {
  const base = reservationState(found);
  const boardings = ticketBoardings(found);
  return ticketSeats(found).map(function (seat) {
    if (base === 'cancelled') return { seat: seat, state: 'cancelled' };
    if (boardings[seat]) return { seat: seat, state: 'used', usedAt: boardings[seat].slice(11, 16) };
    return { seat: seat, state: base };
  });
}

// 検札の画面に返す項目だけを、1つずつ写す(会員ID・LINE_USER_ID・金額・明細は返さない)
function ticketView(found) {
  const r = found.row;
  const c = found.col;
  return {
    trainName: String(r[c['列車名']]),
    boardingStation: String(r[c['乗車駅']]),
    destinationStation: String(r[c['降車駅']]),
    carNo: Number(r[c['号車']]) || 0,
    seatNo: String(r[c['座席番号']]),
    seatType: String(r[c['席種']]),
    reservedDate: cellText(r[c['予約日']], 'yyyy-MM-dd'),
    departureTime: cellText(r[c['出発時刻']], 'HH:mm'),
    arrivalTime: cellText(r[c['到着時刻']], 'HH:mm')
  };
}

function ticketResponse(found, state, extra) {
  const res = { status: 'success', state: state };
  if (found) {
    res.ticket = ticketView(found);
    res.seats = ticketSeatList(found);
    if (state === 'used') {
      // 全席が済んだ券: いちばん遅い利用時刻
      const boardings = ticketBoardings(found);
      const times = Object.keys(boardings).map(function (seat) { return boardings[seat]; }).sort();
      res.usedAt = (times.length ? times[times.length - 1] : ticketBoardedAt(found)).slice(11, 16);
    }
  }
  Object.keys(extra || {}).forEach(function (k) { res[k] = extra[k]; });
  return createJsonResponse(res);
}

/**
 * 検札の画面: 署名を確かめ、列車・区間・座席(席ごとの状態)と状態だけを返す(読むだけ。ログイン証は要らない)
 */
function handleVerifyTicket(token) {
  const orderId = verifyTicketToken(token);
  if (!orderId) return ticketResponse(null, 'invalid');
  const found = findTicketRow(getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS), orderId);
  if (!found) return ticketResponse(null, 'invalid');
  return ticketResponse(found, ticketState(found));
}

/**
 * 「利用する」: 有効な券の、指定した席だけを利用済みにする(席ごと)。
 * 確認から書き込みまでをロックの中で行うので、同じ席を同時に押しても1回だけ成功する(あとの人には、利用済みが返る)。
 * 別の席は、それぞれ書ける(ロックの中で読み直してから足すので、先に書かれた席は消えない)。
 * 席を省略できるのは、1席の予約だけ(昔の呼び出しと同じ)
 */
function handleUseTicket(token, seat) {
  const orderId = verifyTicketToken(token);
  if (!orderId) return ticketResponse(null, 'invalid');
  return withScriptLock(function () {
    // 列が無い台帳には、ここで足す
    const found = findTicketRow(getOrCreateReservationsSheet(), orderId);
    if (!found) return ticketResponse(null, 'invalid');
    if (reservationState(found) !== 'valid') return ticketResponse(found, ticketState(found));
    const seats = ticketSeats(found);
    let target = typeof seat === 'string' ? seat.trim() : '';
    if (!target) {
      if (seats.length !== 1) return createJsonResponse({ status: 'error', code: 'seat_required', message: '席を指定してください。' });
      target = seats[0];
    }
    if (seats.indexOf(target) === -1) {
      return createJsonResponse({ status: 'error', code: 'seat_not_found', message: 'この予約に、その席はありません。' });
    }
    const boardings = ticketBoardings(found);
    if (boardings[target]) return ticketResponse(found, ticketState(found));
    const boardedAt = nowText();
    let text = boardedAt;
    if (seats.length > 1) {
      boardings[target] = boardedAt;
      text = seats.filter(function (s) { return !!boardings[s]; }).map(function (s) { return s + '=' + boardings[s]; }).join(';');
    }
    const cell = found.sheet.getRange(found.rowNumber, found.col['乗車日時'] + 1);
    cell.setNumberFormat('@');
    cell.setValue(text);
    found.row[found.col['乗車日時']] = text;
    return ticketResponse(found, ticketState(found), { justUsed: true, usedSeat: target });
  });
}

/**
 * アプリ(ログイン中の持ち主)に、自分の予約のトークンと今の状態を返す
 */
function handleGetTicket(sessionToken, orderId) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const id = String(orderId || '');
  const notReady = createJsonResponse({ status: 'error', code: 'ticket_not_ready', message: 'この予約がまだ登録されていません。少し待って、もう一度お試しください。' });
  if (!/^[A-Za-z0-9-]{3,40}$/.test(id)) return notReady;
  const found = findTicketRow(getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS), id);
  if (!found || String(found.row[found.col['会員ID']]) !== a.memberId) return notReady;
  return ticketResponse(found, ticketState(found), { token: id + '.' + ticketSignature(id) });
}

// シート名定義（会員台帳）
const SHEET_MEMBERS = '会員台帳';

/**
 * ③ ログイン
 */
function handleLogin(email, password) {
  email = normalizeLoginEmail(email);
  // 型違い・空・巨大な入力は、台帳も回数も見ずに断る(中身は、ふつうの失敗と同じ文言)
  if (!isAcceptableCredentials(email, password)) return wrongCredentialsResponse();
  // 試す回数は、先に1つ確保する(同時にたくさん送られても、5回を超えて試せない)
  const gate = reserveLoginAttempt(email);
  if (gate === 'locked') return loginLockedResponse();
  if (gate === 'busy') return loginBusyResponse();
  const member = findMemberByEmail(email);

  // パスワードの確認は、ロックの外で行う(計算が遅いので、ほかの処理を塞がない)。会員がいなくても、同じ程度の時間をかける
  if (!member) {
    burnPasswordHash(password);
    return wrongCredentialsResponse();
  }

  const check = verifyMemberPassword(password, member);
  if (!check.ok) {
    return wrongCredentialsResponse();
  }
  clearLoginFailures(email);
  // 古い方式で保存されていた会員は、ログインに成功したこのときに、新しい方式で保存し直す(失敗しても、ログインは通す)
  if (check.upgrade) upgradeMemberPassword(email, member.passwordHash, check.upgrade);

  return createJsonResponse({
    status: 'success',
    user: { memberId: member.memberId, name: member.name, email: member.email, rank: member.rank, joinDate: member.joinDate },
    sessionToken: createSessionToken(String(member.memberId))
  });
}

/**
 * ④ アカウント削除(パスワード再確認のうえ会員台帳から行ごと削除)
 */
function handleDeleteAccount(email, password) {
  email = normalizeLoginEmail(email);
  if (!isAcceptableCredentials(email, password)) return wrongCredentialsResponse();
  const gate = reserveLoginAttempt(email);
  if (gate === 'locked') return loginLockedResponse();
  if (gate === 'busy') return loginBusyResponse();
  const member = findMemberByEmail(email);

  if (!member) {
    burnPasswordHash(password);
    return wrongCredentialsResponse();
  }

  if (!verifyMemberPassword(password, member).ok) {
    return wrongCredentialsResponse();
  }
  clearLoginFailures(email);
  return removeMemberAccount(member, email);
}

// 本人確認ができた会員を、削除する(email は、そろえた形の、台帳のメールアドレス)
function removeMemberAccount(member, email) {
  // 台帳に残る記録からLINEユーザーIDを消し、個人と結びつかない形にする(失敗時は会員行を消さずエラーにして再試行できるようにする)
  anonymizeLineUserId(member.lineUserId, member.memberId);
  // NIZAKI 2.0 で作る、ポイント・使用済みクーポン・ミステリー進行の、この会員の行も消す(表が無ければ、何もしない)
  deleteCloudAccountData(member.memberId);

  const sheet = getOrCreateMembersSheet();
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const emailIdx = headers.indexOf('メールアドレス');

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][emailIdx]).trim().toLowerCase() === email) {
      sheet.deleteRow(i + 1); // シートの行番号は1始まり、かつヘッダー行(1行目)がある分+1
      break;
    }
  }

  return createJsonResponse({ status: 'success', message: 'アカウントを削除しました。' });
}

/**
 * 予約台帳・クーポン発行ログの該当LINEユーザーIDを「削除済み」に置き換える
 */
// この会員の、ポイント台帳・使用済みクーポン・ミステリー進行の行を消す(会員IDの列は、表ごとに違う)
function deleteCloudAccountData(memberId) {
  if (!memberId) return;
  const ss = getDataSpreadsheet();
  [[SHEET_POINTS, 1], [SHEET_USED_COUPONS, 0], [SHEET_MYSTERY, 0], [SHEET_EVENT_JOIN, 0]].forEach(function (def) {
    const sheet = ss.getSheetByName(def[0]);
    if (!sheet) return;
    const data = sheet.getDataRange().getValues();
    // 下から消す(行番号がずれないように)
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][def[1]]) === String(memberId)) sheet.deleteRow(i + 1);
    }
  });
}

function anonymizeLineUserId(lineUserId, memberId) {
  if (!lineUserId && !memberId) return;
  const ss = getDataSpreadsheet();
  [SHEET_RESERVATIONS, SHEET_COUPON_LOGS].forEach(function (sheetName) {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return;
    const idIdx = data[0].indexOf('LINE_USER_ID');
    const memberIdx = data[0].indexOf('会員ID');
    for (let i = 1; i < data.length; i++) {
      if (lineUserId && idIdx !== -1 && String(data[i][idIdx]) === String(lineUserId)) {
        sheet.getRange(i + 1, idIdx + 1).setValue('削除済み');
      }
      if (memberId && memberIdx !== -1 && String(data[i][memberIdx]) === String(memberId)) {
        sheet.getRange(i + 1, memberIdx + 1).setValue('削除済み');
      }
    }
  });
}

function findMemberByEmail(email) {
  return findMember(function (headers, row) {
    return String(row[headers.indexOf('メールアドレス')]).trim().toLowerCase() === email;
  });
}

function findMember(matches) {
  const ss = getDataSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_MEMBERS);
  if (!sheet) return null;

  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return null;
  const headers = data[0];
  const lineIdx = headers.indexOf('LINE_USER_ID');
  const googleIdx = headers.indexOf(GOOGLE_SUB_HEADER);

  for (let i = 1; i < data.length; i++) {
    if (matches(headers, data[i])) {
      return {
        memberId: data[i][headers.indexOf('会員ID')],
        name: data[i][headers.indexOf('表示名')],
        email: data[i][headers.indexOf('メールアドレス')],
        salt: data[i][headers.indexOf('パスワードソルト')],
        passwordHash: data[i][headers.indexOf('パスワードハッシュ')],
        rank: data[i][headers.indexOf('ランク')],
        joinDate: data[i][headers.indexOf('入会日')],
        lineUserId: lineIdx !== -1 ? data[i][lineIdx] : '',
        googleSub: googleIdx !== -1 ? String(data[i][googleIdx] || '') : ''
      };
    }
  }
  return null;
}

// ---- Google でログイン・会員登録 ----
// 画面からは、Google が発行した ID トークンだけを受け取り、Google に確かめてもらう(画面から来たメールや名前は使わない)。
// 会員は、Google 側の ID(sub)で見分ける。クライアント ID は、公開してよい値(src/utils/googleIdentity.ts と同じ)
const GOOGLE_CLIENT_ID = '871488268081-d9rt5lhsao3i36jpq0hcp3p77tc0d09o.apps.googleusercontent.com';
const GOOGLE_SUB_HEADER = 'GOOGLE_SUB'; // 会員台帳の列(無ければ、はじめて使うときに足す)
const GOOGLE_VERIFY_ALL = 300; // Google への確認は、全体で10分に300回まで(UrlFetch の1日の枠は、LINE の返信と共通)

function googleError(code, message, extra) {
  const body = { status: 'error', code: code, message: message };
  Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
  return createJsonResponse(body);
}

function googleInvalidResponse() {
  return googleError('google_invalid', 'Googleでの確認ができませんでした。もう一度お試しください。');
}

// 正しい ID トークンなら { sub, email, name } を、そうでなければ null を返す
function verifyGoogleIdToken(credential) {
  if (typeof credential !== 'string' || credential.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) return null;
  if (reserveCounter('google_verify_all', GOOGLE_VERIFY_ALL, 600) !== 'ok') return null;
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  const claims = JSON.parse(res.getContentText());
  if (claims.aud !== GOOGLE_CLIENT_ID) return null;
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') return null;
  if (!(Number(claims.exp) * 1000 > Date.now())) return null;
  if (String(claims.email_verified) !== 'true') return null;
  const email = normalizeLoginEmail(claims.email);
  if (!claims.sub || !email || email.length > MAX_EMAIL_LENGTH) return null;
  return { sub: String(claims.sub), email: email, name: typeof claims.name === 'string' ? claims.name.trim() : '' };
}

function findMemberByGoogleSub(sub) {
  return findMember(function (headers, row) {
    const i = headers.indexOf(GOOGLE_SUB_HEADER);
    return i !== -1 && String(row[i]) === sub;
  });
}

// GOOGLE_SUB の列の番号(0始まり)。無ければ、右端に足す
function ensureGoogleSubColumn(sheet) {
  const headers = sheet.getDataRange().getValues()[0];
  const i = headers.indexOf(GOOGLE_SUB_HEADER);
  if (i !== -1) return i;
  sheet.getRange(1, headers.length + 1).setValue(GOOGLE_SUB_HEADER);
  return headers.length;
}

// sub は数字だけなので、表が数として丸めないように、文字として書く
function googleSubCell(sub) {
  return "'" + sub;
}

function googleSessionResponse(member, extra) {
  const user = { memberId: member.memberId, name: member.name, email: member.email, rank: member.rank, joinDate: member.joinDate };
  if (!String(member.passwordHash || '')) user.noPassword = true;
  const body = { status: 'success', user: user, sessionToken: createSessionToken(String(member.memberId)) };
  Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
  return createJsonResponse(body);
}

function handleGoogleLogin(credential, password, agreed) {
  const google = verifyGoogleIdToken(credential);
  if (!google) return googleInvalidResponse();

  const linked = findMemberByGoogleSub(google.sub);
  if (linked) return googleSessionResponse(linked);

  const member = findMemberByEmail(google.email);
  if (!member) {
    // 会員規約・プライバシーポリシーに同意するまで、会員は作らない
    if (agreed !== true) return googleError('google_consent', '会員規約およびプライバシーポリシーへの同意が必要です。', { email: google.email });
    return createGoogleMember(google);
  }

  // 同じメールの会員がいる: 初回だけ、パスワードを確かめて結び付ける
  if (!String(member.passwordHash || '')) {
    return googleError('google_mismatch', 'このメールアドレスは、別のGoogleアカウントで登録されています。');
  }
  if (password === undefined || password === null || password === '') {
    return googleError('google_link', 'このメールアドレスは登録ずみです。パスワードを入力してください。', { email: google.email });
  }
  if (!isAcceptableCredentials(google.email, password)) return wrongCredentialsResponse();
  const gate = reserveLoginAttempt(google.email);
  if (gate === 'locked') return loginLockedResponse();
  if (gate === 'busy') return loginBusyResponse();
  const check = verifyMemberPassword(password, member);
  if (!check.ok) return wrongCredentialsResponse();
  clearLoginFailures(google.email);
  if (check.upgrade) upgradeMemberPassword(google.email, member.passwordHash, check.upgrade);

  return withScriptLock(function () {
    const sheet = getOrCreateMembersSheet();
    const col = ensureGoogleSubColumn(sheet);
    const data = sheet.getDataRange().getValues();
    const idCol = data[0].indexOf('会員ID');
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idCol]) !== String(member.memberId)) continue;
      sheet.getRange(i + 1, col + 1).setValue(googleSubCell(google.sub));
      return googleSessionResponse(member);
    }
    return googleInvalidResponse();
  });
}

// Google だけで会員登録する(パスワードと LINE の欄は、空)
function createGoogleMember(google) {
  return withScriptLock(function () {
    // ロックを待っている間に、登録されていないか
    const linked = findMemberByGoogleSub(google.sub);
    if (linked) return googleSessionResponse(linked);
    if (findMemberByEmail(google.email)) return googleInvalidResponse();

    const sheet = getOrCreateMembersSheet();
    const col = ensureGoogleSubColumn(sheet);
    const memberId = newMemberId(sheet.getDataRange().getValues());
    const joinDate = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
    const timestamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
    const userName = (google.name || google.email.split('@')[0]).slice(0, MAX_NAME_LENGTH);
    const row = [timestamp, sheetSafe(google.email), memberId, sheetSafe(userName), '', '', 'レギュラー', joinDate, ''];
    while (row.length < col) row.push('');
    row[col] = googleSubCell(google.sub);
    sheet.appendRow(row);

    return googleSessionResponse(
      { memberId: memberId, name: userName, email: google.email, rank: 'レギュラー', joinDate: joinDate, passwordHash: '' },
      { isNew: true }
    );
  });
}

// パスワードのない会員の削除: ログイン証の会員と、Google アカウントの会員が、同じときだけ
function handleDeleteAccountWithGoogle(sessionToken, credential) {
  const auth = authMember(sessionToken);
  if (auth.error) return auth.error;
  const google = verifyGoogleIdToken(credential);
  if (!google) return googleInvalidResponse();
  const member = findMemberByGoogleSub(google.sub);
  if (!member || String(member.memberId) !== String(auth.memberId)) {
    return googleError('google_mismatch', 'ログインしているものとは、別のGoogleアカウントです。');
  }
  return removeMemberAccount(member, String(member.email).trim().toLowerCase());
}

/**
 * 会員台帳シートを取得(無ければヘッダー付きで新規作成)
 */
function getOrCreateMembersSheet() {
  const ss = getDataSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_MEMBERS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_MEMBERS);
    sheet.appendRow(['登録日時', 'メールアドレス', '会員ID', '表示名', 'パスワードソルト', 'パスワードハッシュ', 'ランク', '入会日', 'LINE_USER_ID']);
    sheet.getRange('A1:I1').setBackground('#5B21B6').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * LINE経由のNIZAKI ID新規登録: 合言葉トークンの発行(登録ステップ1)
 */
// 認証コードを試す回数を、ロックの中で1つ増やして、何回目かを返す('busy' のときは、ロックを取れなかった)
function reserveOtpAttempt(failKey) {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(3000);
  } catch (err) {
    return 'busy';
  }
  try {
    const n = Number(cache.get(failKey) || 0) + 1;
    cache.put(failKey, String(n), 600);
    return n;
  } finally {
    lock.releaseLock();
  }
}

// ---- パスワードを忘れたときの再設定(LINE で本人確認) ----
// 流れ: ①アプリがメールアドレスを送る(startPasswordReset)→合言葉を返す。メールが登録されているかは、見ない・応答に出さない
//   ②利用者が、公式LINEに合言葉を送る→送った LINE ユーザーIDが、そのメールの会員に紐づく LINE ユーザーIDと同じときだけ、認証コードを返信
//   ③アプリが、メール・合言葉・認証コード・新しいパスワードを送る(resetPassword)→確かめて、パスワードを変える
// 合言葉と認証コードは、予測しにくい乱数(Utilities.getUuid)で作る。LINE ユーザーID・メール・コード・パスワードは、ログ・応答に出さない。
const RESET_TTL_SECONDS = 600;       // 合言葉・認証コードの有効期間(10分)
const RESET_START_PER_EMAIL = 5;     // 合言葉の発行は、メールごとに、10分に5回まで
const RESET_START_ALL = 200;         // 全体では、10分に200回まで(キャッシュを埋めさせない)
const RESET_CODE_ATTEMPTS = 5;       // 認証コードは、5回まで
const RESET_FAIL_REPLY = '確認できませんでした。登録のときに使ったLINEアカウントから、もう一度お試しください。';

// 乱数のバイト列(Utilities.getUuid は、UUID v4 で、固定のビット(4 と 8〜b)を除いた30桁の16進が、乱数)
function secureRandomBytes(n) {
  const out = [];
  while (out.length < n) {
    const hex = Utilities.getUuid().replace(/-/g, '');
    const free = hex.slice(0, 12) + hex.slice(13, 16) + hex.slice(17); // 固定の桁(12・16番目)を除く(30桁 = 15バイト)
    for (let i = 0; i + 1 < free.length && out.length < n; i += 2) out.push(parseInt(free.slice(i, i + 2), 16));
  }
  return out;
}

// 紛らわしい0/O, 1/I を除いた32文字から、len 文字(32 で割り切れるので、偏りがない)
function secureToken(len) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = secureRandomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += chars.charAt(bytes[i] & 31);
  return out;
}

// 6桁の数字(0〜999999 を、偏りなく。24ビットの値が 15,000,000 未満のものだけ使い、1,000,000 で割った余り)
function secureCode6() {
  for (;;) {
    const b = secureRandomBytes(3);
    const n = b[0] * 65536 + b[1] * 256 + b[2];
    if (n < 15000000) return ('000000' + String(n % 1000000)).slice(-6);
  }
}

function emailKey(prefix, email) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, prefix + ':' + email, Utilities.Charset.UTF_8);
  return prefix + '_' + Utilities.base64EncodeWebSafe(digest);
}

/**
 * ① 合言葉の発行。メールが登録されているかは、調べない(応答も、会員の有無で変えない)
 */
function handleStartPasswordReset(rawEmail) {
  const email = normalizeLoginEmail(rawEmail);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > MAX_EMAIL_LENGTH) {
    return createJsonResponse({ status: 'error', message: '有効なメールアドレスを入力してください。' });
  }
  const gate = reserveCounter(emailKey('reset_start', email), RESET_START_PER_EMAIL, RESET_TTL_SECONDS);
  const gateAll = gate === 'ok' ? reserveCounter('reset_start_all', RESET_START_ALL, RESET_TTL_SECONDS) : gate;
  if (gateAll === 'locked') {
    return createJsonResponse({ status: 'error', code: 'reset_locked', message: '合言葉の発行が続いたため、しばらくしてからお試しください(約10分)。' });
  }
  if (gateAll === 'busy') return loginBusyResponse();
  const token = secureToken(6);
  CacheService.getScriptCache().put('line_reset_pending_' + token, JSON.stringify({ email: email }), RESET_TTL_SECONDS);
  return createJsonResponse({ status: 'success', token: token });
}

/**
 * ② LINE にその合言葉が届いたとき(handleLineMessage から呼ばれる)。
 * 送った LINE ユーザーIDが、そのメールの会員に紐づく LINE ユーザーIDと同じときだけ、認証コードを返信する。
 * 一致しない・会員がいない・LINE の紐づけが無い、は、すべて同じ短い文を返す(会員の有無を、LINE から探れないように)
 */
function handleLineResetMessage(replyToken, userId, token) {
  const cache = CacheService.getScriptCache();
  const raw = cache.get('line_reset_pending_' + token);
  cache.remove('line_reset_pending_' + token); // 1回だけ使える
  let email = '';
  try {
    email = String(JSON.parse(raw).email || '');
  } catch (err) {
    email = '';
  }
  const member = email ? findMemberByEmail(email) : null;
  const memberLine = member && member.lineUserId ? String(member.lineUserId) : '';
  if (!memberLine || !userId || userId === 'unknown' || !safeEqual(memberLine, String(userId))) {
    replyToLine(replyToken, [{ type: 'text', text: RESET_FAIL_REPLY }]);
    return;
  }
  const code = secureCode6();
  cache.put('line_reset_otp_' + token, JSON.stringify({ email: email, code: code, lineUserId: memberLine }), RESET_TTL_SECONDS);
  replyToLine(replyToken, [{
    type: 'text',
    text:
      '🚆神埼線アプリ\n\n' +
      'パスワード再設定の認証コードです。\n\n' +
      '認証コード: ' + code + '\n\n' +
      'アプリの画面に入力してください。\n' +
      '※このコードの有効期限は発行から10分間です。心当たりがないときは、無視してください。'
  }]);
}

/**
 * ③ 認証コードを確かめて、新しいパスワードに変える
 */
function handleResetPassword(rawEmail, token, code, password) {
  const email = normalizeLoginEmail(rawEmail);
  const genericError = createJsonResponse({ status: 'error', message: '認証コードが正しくないか、有効期限が切れています。' });
  if (!email || email.length > MAX_EMAIL_LENGTH || typeof token !== 'string' || (code !== undefined && code !== null && typeof code !== 'string' && typeof code !== 'number')) {
    return genericError;
  }
  const passwordError = validatePasswordServer(password);
  if (passwordError) return createJsonResponse({ status: 'error', message: passwordError });

  const normalizedToken = token.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('line_reset_otp_' + normalizedToken);
  if (!raw) return genericError;
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return genericError;
  }
  // 認証コードの当てずっぽうを防ぐ(5回まで。試す回数は、確かめる前に、ロックの中で確保する。メールが違う試しも数える)
  const failKey = 'line_reset_fail_' + normalizedToken;
  const attempt = reserveOtpAttempt(failKey);
  if (attempt === 'busy') return loginBusyResponse();
  const dead = function () {
    cache.remove('line_reset_otp_' + normalizedToken);
    cache.remove(failKey);
    return createJsonResponse({ status: 'error', message: '認証コードの誤りが続いたため、無効にしました。最初からやり直してください。' });
  };
  if (attempt > RESET_CODE_ATTEMPTS) return dead();
  const given = String(code === undefined || code === null ? '' : code).trim();
  const codeOk = safeEqual(given, String(data.code || '')) && data.email === email;
  if (!codeOk) {
    if (attempt >= RESET_CODE_ATTEMPTS) return dead();
    return createJsonResponse({ status: 'error', message: '認証コードが正しくありません。' });
  }

  // 会員を確かめる(いまも、同じ LINE ユーザーIDに紐づいていること)。パスワードの計算は、遅いので、ロックの外で
  const member = findMemberByEmail(email);
  if (!member || !member.lineUserId || !safeEqual(String(member.lineUserId), String(data.lineUserId || ''))) return genericError;
  const newSalt = Utilities.getUuid();
  const newHash = hashPasswordV2(password, newSalt, currentPasswordIterations());
  // 台帳の書き換えは、短いロックの中。いまの保存が、確かめたときと同じときだけ書く
  if (!upgradeMemberPassword(email, member.passwordHash, { salt: newSalt, hash: newHash })) {
    return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  // 前に発行したログイン証は、ここで切る(失敗したら、認証コードは残るので、やり直せる)
  revokeSessions(String(member.memberId));
  cache.remove('line_reset_otp_' + normalizedToken);
  cache.remove(failKey);
  clearLoginFailures(email);
  return createJsonResponse({ status: 'success' });
}

function handleStartLineVerification() {
  const token = generateToken(6);
  CacheService.getScriptCache().put('line_pending_' + token, '1', 600); // 10分間有効
  return createJsonResponse({ status: 'success', token: token });
}

/**
 * LINEからその合言葉が届いたときの処理(handleLineMessageから呼ばれる)
 */
function handleLineVerificationMessage(replyToken, userId, token) {
  const cache = CacheService.getScriptCache();
  cache.remove('line_pending_' + token);

  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('line_otp_' + token, JSON.stringify({ code: code, lineUserId: userId }), 600); // 10分間有効

  replyToLine(replyToken, [{
    type: 'text',
    text:
      '🚆神埼線アプリ\n\n' +
      'NIZAKI ID新規登録の認証コードです。\n\n' +
      '認証コード: ' + code + '\n\n' +
      'アプリの画面に入力して登録を完了してください。\n' +
      '※このコードの有効期限は発行から10分間です。'
  }]);
}

/**
 * LINE経由のNIZAKI ID新規登録: コード検証＋本登録(登録ステップ2)
 * ※このタイミングでLINEのuserIdも同時に会員台帳へ紐付けられる
 */
function handleVerifyLineAndRegister(email, password, token, code, name) {
  email = normalizeLoginEmail(email);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return createJsonResponse({ status: 'error', message: 'メールアドレスの形式が正しくありません。' });
  }
  if (email.length > MAX_EMAIL_LENGTH) {
    return createJsonResponse({ status: 'error', message: 'メールアドレスは' + MAX_EMAIL_LENGTH + '文字以内で入力してください。' });
  }
  // 表示名は、渡されたときだけ調べる(いまのアプリは渡さない。そのときは、メールの@の前から作る)
  if (name !== undefined && name !== null && name !== '' && (typeof name !== 'string' || name.length > MAX_NAME_LENGTH)) {
    return createJsonResponse({ status: 'error', message: '表示名は' + MAX_NAME_LENGTH + '文字以内で入力してください。' });
  }
  if (typeof token !== 'string' || (code !== undefined && code !== null && typeof code !== 'string' && typeof code !== 'number')) {
    return createJsonResponse({ status: 'error', message: '認証コードが正しくないか、有効期限が切れています。' });
  }

  const passwordError = validatePasswordServer(password);
  if (passwordError) {
    return createJsonResponse({ status: 'error', message: passwordError });
  }

  const normalizedToken = token.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('line_otp_' + normalizedToken);
  if (!raw) {
    return createJsonResponse({ status: 'error', message: '認証コードが正しくないか、有効期限が切れています。' });
  }

  const data = JSON.parse(raw);
  // 認証コードの当てずっぽうを防ぐ(5回までしか試せない。試す回数は、確かめる前に、ロックの中で確保する)
  const failKey = 'line_otp_fail_' + normalizedToken;
  const attempt = reserveOtpAttempt(failKey);
  if (attempt === 'busy') {
    return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  if (attempt > 5) {
    cache.remove('line_otp_' + normalizedToken);
    cache.remove(failKey);
    return createJsonResponse({ status: 'error', message: '認証コードの誤りが続いたため、合言葉を無効にしました。最初からやり直してください。' });
  }
  if (String(code === undefined || code === null ? '' : code).trim() !== data.code) {
    if (attempt >= 5) {
      cache.remove('line_otp_' + normalizedToken);
      cache.remove(failKey);
      return createJsonResponse({ status: 'error', message: '認証コードの誤りが続いたため、合言葉を無効にしました。最初からやり直してください。' });
    }
    return createJsonResponse({ status: 'error', message: '認証コードが正しくありません。' });
  }

  // パスワードの計算は遅いので、ロックを取る前に済ませる(ロックの中で、ほかの処理を待たせない)
  const salt = Utilities.getUuid();
  const passwordHash = hashPasswordV2(password, salt, currentPasswordIterations());

  // 同時登録による重複(同じメール・同じ会員ID)を防ぐため、台帳への書き込み中は排他する
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }

  try {
    const registered = findMemberByEmail(email);
    if (registered) {
      if (!String(registered.passwordHash || '')) {
        return createJsonResponse({ status: 'error', message: 'このメールアドレスはGoogleで登録されています。「Googleでログイン」をお使いください。' });
      }
      return createJsonResponse({ status: 'error', message: 'このメールアドレスは既に登録されています。ログインをお試しください。' });
    }

    const sheet = getOrCreateMembersSheet();
    const memberId = newMemberId(sheet.getDataRange().getValues());

    const joinDate = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
    const timestamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
    const userName = String(name || email.split('@')[0]).slice(0, MAX_NAME_LENGTH); // 名前を渡さないときは、メールの@の前(長ければ切る)
    sheet.appendRow([timestamp, sheetSafe(email), memberId, sheetSafe(userName), salt, passwordHash, 'レギュラー', joinDate, sheetSafe(data.lineUserId || '')]);

    cache.remove('line_otp_' + normalizedToken);

    return createJsonResponse({
      status: 'success',
      user: { memberId: memberId, name: userName, email: email, rank: 'レギュラー', joinDate: joinDate },
      sessionToken: createSessionToken(memberId)
    });
  } finally {
    lock.releaseLock();
  }
}

// まだ使われていない会員ID(memberData は、会員台帳の中身)
function newMemberId(memberData) {
  const existingIds = {};
  const idCol = memberData[0].indexOf('会員ID');
  for (let i = 1; i < memberData.length; i++) existingIds[String(memberData[i][idCol])] = true;

  let memberId = 'NZ-' + Math.floor(10000 + Math.random() * 90000);
  for (let tries = 0; existingIds[memberId] && tries < 50; tries++) {
    memberId = 'NZ-' + Math.floor(10000 + Math.random() * 90000);
  }
  return memberId;
}

/**
 * ランダムな合言葉トークンを生成(紛らわしい0/O, 1/Iは除外)
 */
function generateToken(len) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

// ログイン証(署名つき・有効90日)。保存はせず、署名で正しさを確かめる。
// 有効なログイン証でアプリが同期するたびに、新しい証(そこから90日)を返して、延長する(handleSyncAccount)。期限が切れた証は、延長しない。
// パスワードを再設定すると、それより前の証は使えなくなる(下の「世代」)。
// 期限は、ログイン証の中に入っているので、前に発行したもの(14日・30日)は、その期限まで、そのまま有効
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function getSessionSecret() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SESSION_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SESSION_SECRET', secret);
  }
  return secret;
}

function signSessionPayload(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, getSessionSecret()));
}

// パスワードを再設定したら、それより前に発行したログイン証を切る。
// 会員ごとの「世代」(再設定のたびに変わる値)を署名に混ぜる。保存先はスクリプトプロパティ(シートの列は増やさない)。
// 一度も再設定していない会員は世代なし = これまでと同じ署名なので、配ってある証はそのまま有効
const SESSION_GENERATION_PREFIX = 'SESSION_GEN_';

function getSessionGeneration(memberId) {
  return PropertiesService.getScriptProperties().getProperty(SESSION_GENERATION_PREFIX + memberId) || '';
}

function revokeSessions(memberId) {
  PropertiesService.getScriptProperties().setProperty(SESSION_GENERATION_PREFIX + memberId, Utilities.getUuid());
}

function signSessionToken(payload, generation) {
  return signSessionPayload(generation ? payload + '#' + generation : payload);
}

// generation を渡すと、その世代で署名する(延長用。省くと、いまの世代)
function createSessionToken(memberId, generation) {
  const payload = memberId + '.' + (Date.now() + SESSION_TTL_MS);
  return payload + '.' + signSessionToken(payload, generation === undefined ? getSessionGeneration(memberId) : generation);
}

// 正しく期限内なら会員IDを、そうでなければ null を返す
function verifySessionToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payload = parts[0] + '.' + parts[1];
  if (signSessionToken(payload, getSessionGeneration(parts[0])) !== parts[2]) return null;
  if (!(Number(parts[1]) > Date.now())) return null;
  return parts[0];
}

function findMemberById(memberId) {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_MEMBERS);
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return null;
  const headers = data[0];
  const idCol = headers.indexOf('会員ID');
  const lineCol = headers.indexOf('LINE_USER_ID');
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === String(memberId)) {
      const regCol = headers.indexOf('登録日時');
      return { memberId: String(memberId), lineUserId: lineCol !== -1 ? data[i][lineCol] : '', registeredAt: regCol !== -1 ? cellText(data[i][regCol]) : '' };
    }
  }
  return null;
}

function hashPassword(password, salt) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password + ':' + salt, Utilities.Charset.UTF_8);
  return raw.map(function (byte) {
    const v = (byte < 0 ? byte + 256 : byte).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

// ---- パスワードの保存方式 ----
// 新しい方式(v2): PBKDF2-HMAC-SHA256(出力32バイト)。保存する文字は 'v2$回数$ハッシュ(16進)'。ソルトは、会員ごとの別の列。
// 古い方式(印なし): ソルトつき SHA-256 を1回(hashPassword)。ログインに成功したとき、v2 に保存し直す。
// GAS には、Argon2id・bcrypt・scrypt や Web Crypto が無いので、純 JS で書いた SHA-256 から組み立てる(外部のサービスは、呼ばない)。
// 計算が遅いので、ロック(LockService)の中では呼ばない。
const PASSWORD_HASH_VERSION = 'v2';
const PASSWORD_HASH_ITERATIONS = 100000; // 既定の回数。スクリプトプロパティ PASSWORD_HASH_ITERATIONS(10000〜1000000)で変えられる。保存した文字に回数が入るので、あとで変えても、古い会員は、そのままログインできる
const PASSWORD_HASH_MIN_ITERATIONS = 10000;
const PASSWORD_HASH_MAX_ITERATIONS = 1000000;

const SHA256_K = new Int32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const SHA256_INIT = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];

function sha256Block(st, w) {
  for (let i = 16; i < 64; i++) {
    const a = w[i - 15], b = w[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let a = st[0], b = st[1], c = st[2], d = st[3], e = st[4], f = st[5], g = st[6], h = st[7];
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + S1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  st[0] = (st[0] + a) | 0; st[1] = (st[1] + b) | 0; st[2] = (st[2] + c) | 0; st[3] = (st[3] + d) | 0;
  st[4] = (st[4] + e) | 0; st[5] = (st[5] + f) | 0; st[6] = (st[6] + g) | 0; st[7] = (st[7] + h) | 0;
}

function utf8Bytes(str) {
  const s = unescape(encodeURIComponent(String(str)));
  const out = new Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// 先頭の prefixBytes バイト(64の倍数)をすでに処理した状態 st から、bytes を続けて処理して、最後のハッシュ(8語)を返す
function sha256Finish(st, bytes, prefixBytes) {
  const state = Int32Array.from(st);
  const total = prefixBytes + bytes.length;
  const padded = bytes.concat([0x80]);
  while ((padded.length % 64) !== 56) padded.push(0);
  const bits = total * 8;
  for (let i = 7; i >= 0; i--) padded.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 0xff);
  const w = new Int32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (padded[off + i * 4] << 24) | (padded[off + i * 4 + 1] << 16) | (padded[off + i * 4 + 2] << 8) | padded[off + i * 4 + 3];
    }
    sha256Block(state, w);
  }
  return state;
}

function wordsToBytes(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) out.push((words[i] >>> 24) & 0xff, (words[i] >>> 16) & 0xff, (words[i] >>> 8) & 0xff, words[i] & 0xff);
  return out;
}

// PBKDF2-HMAC-SHA256(出力32バイト)。16進の文字列で返す
function pbkdf2Sha256Hex(password, salt, iterations) {
  let key = utf8Bytes(password);
  if (key.length > 64) key = wordsToBytes(sha256Finish(SHA256_INIT, key, 0));
  while (key.length < 64) key.push(0);
  const ipad = new Int32Array(64), opad = new Int32Array(64);
  for (let i = 0; i < 16; i++) {
    const k = (key[i * 4] << 24) | (key[i * 4 + 1] << 16) | (key[i * 4 + 2] << 8) | key[i * 4 + 3];
    ipad[i] = k ^ 0x36363636;
    opad[i] = k ^ 0x5c5c5c5c;
  }
  const innerState = Int32Array.from(SHA256_INIT); sha256Block(innerState, ipad);
  const outerState = Int32Array.from(SHA256_INIT); sha256Block(outerState, opad);
  // U1 = HMAC(password, salt || 0x00000001)
  const msg = utf8Bytes(salt).concat([0, 0, 0, 1]);
  const u = Int32Array.from(sha256Finish(outerState, wordsToBytes(sha256Finish(innerState, msg, 64)), 64));
  const t = Int32Array.from(u);
  const w = new Int32Array(64);
  const st = new Int32Array(8);
  for (let n = 1; n < iterations; n++) {
    // 内側: 64バイトの鍵ブロックのあとに、32バイトのU を続ける
    st.set(innerState);
    for (let i = 0; i < 8; i++) w[i] = u[i];
    w[8] = 0x80000000; for (let i = 9; i < 15; i++) w[i] = 0; w[15] = (64 + 32) * 8;
    sha256Block(st, w);
    // 外側
    for (let i = 0; i < 8; i++) w[i] = st[i];
    w[8] = 0x80000000; for (let i = 9; i < 15; i++) w[i] = 0; w[15] = (64 + 32) * 8;
    st.set(outerState);
    sha256Block(st, w);
    for (let i = 0; i < 8; i++) { u[i] = st[i]; t[i] ^= st[i]; }
  }
  let hex = '';
  for (let i = 0; i < 8; i++) hex += ('00000000' + (t[i] >>> 0).toString(16)).slice(-8);
  return hex;
}

function isPasswordHashV2(stored) {
  return /^v2\$\d+\$[0-9a-f]{64}$/.test(String(stored));
}

// これから作るハッシュの回数
function currentPasswordIterations() {
  const v = Number(PropertiesService.getScriptProperties().getProperty('PASSWORD_HASH_ITERATIONS'));
  return isFinite(v) && Math.floor(v) === v && v >= PASSWORD_HASH_MIN_ITERATIONS && v <= PASSWORD_HASH_MAX_ITERATIONS ? v : PASSWORD_HASH_ITERATIONS;
}

function hashPasswordV2(password, salt, iterations) {
  return PASSWORD_HASH_VERSION + '$' + iterations + '$' + pbkdf2Sha256Hex(password, salt, iterations);
}

// 会員がいないメールでも、会員がいるときと同じ程度の時間をかける(時間の差で、会員の有無が分からないように)
function burnPasswordHash(password) {
  pbkdf2Sha256Hex(String(password), 'timing-equalizer-salt', currentPasswordIterations());
}

// 会員のパスワードを確かめる。{ ok, upgrade }。upgrade は、古い方式の会員が成功したときの、新しい方式の { salt, hash }
function verifyMemberPassword(password, member) {
  const stored = String(member.passwordHash === undefined || member.passwordHash === null ? '' : member.passwordHash);
  if (isPasswordHashV2(stored)) {
    const parts = stored.split('$');
    const iterations = Number(parts[1]);
    if (iterations < PASSWORD_HASH_MIN_ITERATIONS || iterations > PASSWORD_HASH_MAX_ITERATIONS) {
      burnPasswordHash(password);
      return { ok: false };
    }
    const expected = pbkdf2Sha256Hex(password, String(member.salt), iterations);
    return { ok: safeEqual(expected, parts[2]) };
  }
  // 古い方式。新しい方式の計算も、毎回行う(成功したときの保存し直しに使う。失敗したときは、時間をそろえるだけ)
  const legacyOk = safeEqual(hashPassword(password, member.salt), stored);
  const newSalt = Utilities.getUuid();
  const newHash = hashPasswordV2(password, newSalt, currentPasswordIterations());
  return legacyOk ? { ok: true, upgrade: { salt: newSalt, hash: newHash } } : { ok: false };
}

// 古い方式の会員の、ソルトとハッシュを、新しい方式で書き換える。いまの保存が、確かめたときと同じときだけ書く(短いロックの中。書けなくても、次のログインでやり直す)
function upgradeMemberPassword(email, oldStoredHash, upgrade) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(3000);
  } catch (err) {
    return false;
  }
  try {
    const sheet = getOrCreateMembersSheet();
    const data = sheet.getDataRange().getValues();
    const headers = data[0];
    const emailIdx = headers.indexOf('メールアドレス');
    const saltIdx = headers.indexOf('パスワードソルト');
    const hashIdx = headers.indexOf('パスワードハッシュ');
    if (emailIdx === -1 || saltIdx === -1 || hashIdx === -1) return false;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][emailIdx]).trim().toLowerCase() !== email) continue;
      if (String(data[i][hashIdx]) !== String(oldStoredHash)) return false;
      sheet.getRange(i + 1, saltIdx + 1).setValue(upgrade.salt);
      sheet.getRange(i + 1, hashIdx + 1).setValue(upgrade.hash);
      return true;
    }
    return false;
  } catch (err) {
    Logger.log('パスワードの保存し直しに失敗しました');
    return false;
  } finally {
    lock.releaseLock();
  }
}

// 手で1回だけ実行する計測(GAS のエディタから)。回数ごとの1回あたりの時間を、実行ログに出す。ログインの目安は、1秒以内
function benchmarkPasswordHash() {
  [10000, 50000, 100000, 300000, 600000].forEach(function (n) {
    const t0 = Date.now();
    pbkdf2Sha256Hex('benchmark-password', 'benchmark-salt', n);
    console.log('回数 ' + n + ': ' + (Date.now() - t0) + 'ms');
  });
}

/**
 * 管理トークンの照合(スクリプトプロパティ ADMIN_TOKEN と一致するか)。比較は、途中で止めずに、最後まで行う
 */
function isValidAdminToken(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  if (!expected || typeof token !== 'string') return false;
  const a = String(expected);
  const b = token.slice(0, a.length + 1);
  let diff = a.length === token.length ? 0 : 1;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// 管理トークンの失敗の回数制限(全体で、10分に5回。メールのような単位が無いため、1つだけ数える)
const ADMIN_MAX_FAILURES = 5;
const ADMIN_LOCK_SECONDS = 600;
const ADMIN_FAIL_KEY = 'admin_token_fail';

/**
 * 管理トークンを確かめて、回数を数える。'ok' | 'denied' | 'locked' | 'busy'
 * 数えるところは、同時に送られても数え漏れないよう、ロックの中で行う。ロックを取れなければ、通さない('busy')
 */
function checkAdminToken(token) {
  const cache = CacheService.getScriptCache();
  // すでに止めているときは、ロックを待たずに断る(連打でロックを塞がせない)
  if (Number(cache.get(ADMIN_FAIL_KEY) || 0) >= ADMIN_MAX_FAILURES) return 'locked';
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(3000);
  } catch (err) {
    return 'busy';
  }
  try {
    const count = Number(cache.get(ADMIN_FAIL_KEY) || 0);
    if (count >= ADMIN_MAX_FAILURES) return 'locked';
    if (isValidAdminToken(token)) {
      cache.remove(ADMIN_FAIL_KEY);
      return 'ok';
    }
    cache.put(ADMIN_FAIL_KEY, String(count + 1), ADMIN_LOCK_SECONDS);
    return 'denied';
  } finally {
    lock.releaseLock();
  }
}

// 'ok' のときは null。それ以外は、断りの応答(code で、アプリが見分ける)
function adminTokenErrorResponse(result) {
  if (result === 'ok') return null;
  if (result === 'locked') {
    return createJsonResponse({ status: 'error', code: 'admin_locked', message: '管理トークンの失敗が続いたため、しばらくしてからお試しください(約10分)。' });
  }
  if (result === 'busy') {
    return createJsonResponse({ status: 'error', code: 'admin_busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  return createJsonResponse({ status: 'error', code: 'admin', message: '管理トークンが正しくないか、サーバーに設定されていません。' });
}

function handleVerifyAdminToken(adminToken) {
  return adminTokenErrorResponse(checkAdminToken(adminToken)) || createJsonResponse({ status: 'success' });
}

// ==============================================================================
// 運転整理(ダイヤ整理案)の、入り・切り(トグル1つ)
//  - 保存: スクリプトプロパティ REARRANGE_ENABLED(文字の 'true' / 'false')。一度も設定されていなければ、切れている(enabled: false)
//  - 読む(getRearrangeFlag): 認証なし。30秒だけ覚える。書くときに、覚えを消すので、切り替えは、すぐ反映される
//  - 書く(adminSetRearrangeFlag): 管理トークンを、サーバー側で必ず確かめる。enabled は、真偽(boolean)だけ。ロックの中で書く
// ==============================================================================
const REARRANGE_PROPERTY = 'REARRANGE_ENABLED';
const REARRANGE_CACHE_KEY = 'rearrange_flag_v1';
const REARRANGE_CACHE_SECONDS = 30;

// 入り・切り(30秒の覚えつき)。読めなければ、例外を投げる
function readRearrangeEnabled() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(REARRANGE_CACHE_KEY);
  if (cached === '1' || cached === '0') return cached === '1';
  const enabled = PropertiesService.getScriptProperties().getProperty(REARRANGE_PROPERTY) === 'true';
  try {
    cache.put(REARRANGE_CACHE_KEY, enabled ? '1' : '0', REARRANGE_CACHE_SECONDS);
  } catch (ignored) {
    // 覚えられなくても、読み出しは続ける
  }
  return enabled;
}

function handleGetRearrangeFlag() {
  try {
    return createJsonResponse({ status: 'success', enabled: readRearrangeEnabled() });
  } catch (err) {
    return internalErrorResponse('getRearrangeFlag', err);
  }
}

function handleAdminSetRearrangeFlag(adminToken, enabled) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  if (typeof enabled !== 'boolean') {
    return createJsonResponse({ status: 'error', code: 'invalid', message: '入り・切りは、true か false で渡してください。' });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    PropertiesService.getScriptProperties().setProperty(REARRANGE_PROPERTY, enabled ? 'true' : 'false');
    CacheService.getScriptCache().remove(REARRANGE_CACHE_KEY); // 切り替えを、すぐ反映する
    return createJsonResponse({ status: 'success', enabled: enabled });
  } catch (err) {
    return internalErrorResponse('adminSetRearrangeFlag', err);
  } finally {
    lock.releaseLock();
  }
}

// ==============================================================================
// 通知(アプリのメニューの「通知」)
//  - シート「通知」(なければ自動で作る)。1行が1件。消すときは、行を消さず、「削除」の列に 1 を入れる(論理削除)
//  - 公開用(getNotices): 公開日時が、いま以前で、消されていない通知を、新しい順に、最大20件。ログイン不要。60秒だけ覚える
//  - 管理用(adminListNotices / adminSaveNotice / adminDeleteNotice): 管理トークンを、必ず、サーバー側で確かめる(既存の checkAdminToken)
//  - 入力の長さ: 題名60文字・本文1000文字・URL 500文字。画像・リンクは https:// だけ
// ==============================================================================
const SHEET_NOTICES = '通知';
const NOTICE_HEADERS = ['通知ID', '種類', '題名', '本文', '画像URL', 'リンクURL', '公開日時(ms)', '公開日時', '更新日時', '削除'];
const NOTICE_KINDS = ['normal', 'event', 'important'];
const NOTICE_TITLE_MAX = 60;
const NOTICE_BODY_MAX = 1000;
const NOTICE_URL_MAX = 500;
const NOTICE_PUBLIC_LIMIT = 20;
const NOTICE_ADMIN_LIMIT = 200;
const NOTICE_CACHE_KEY = 'notices_public_v1';
const NOTICE_CACHE_SECONDS = 60;

function getOrCreateNoticeSheet() {
  const ss = getDataSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NOTICES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NOTICES);
    sheet.appendRow(NOTICE_HEADERS);
    sheet.getRange(1, 1, 1, NOTICE_HEADERS.length).setBackground('#5B21B6').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function formatNoticeTime(ms) {
  return Utilities.formatDate(new Date(ms), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm');
}

// 通知の画像は、最大4枚。シートの「画像URL」の列に、アドレスを、改行区切りで入れる(1つだけの、いままでの通知も、そのまま読める)
const NOTICE_IMAGE_MAX_COUNT = 4;
function parseNoticeImageUrls(cell) {
  return String(cell === undefined || cell === null ? '' : cell).split(/\r?\n/).map(function (u) { return u.trim(); }).filter(function (u) { return u !== ''; }).slice(0, NOTICE_IMAGE_MAX_COUNT);
}

// 消されていない通知を、すべて読む(新しい公開日時が先)
function readNotices() {
  const sheet = getOrCreateNoticeSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, NOTICE_HEADERS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (String(v[9]) === '1' || !v[0]) continue;
    const publishAt = Number(v[6]);
    if (!isFinite(publishAt)) continue;
    out.push({
      id: String(v[0]),
      kind: NOTICE_KINDS.indexOf(String(v[1])) >= 0 ? String(v[1]) : 'normal',
      title: String(v[2]),
      body: String(v[3]),
      imageUrl: parseNoticeImageUrls(v[4])[0] || '', // 最初の1枚(古いアプリは、これだけを読む)
      imageUrls: parseNoticeImageUrls(v[4]),
      linkUrl: String(v[5]),
      publishAt: publishAt
    });
  }
  out.sort(function (a, b) { return b.publishAt - a.publishAt; });
  return out;
}

function handleGetNotices() {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(NOTICE_CACHE_KEY);
    if (cached) return createJsonResponse({ status: 'success', notices: JSON.parse(cached) });
    const now = Date.now();
    const notices = readNotices().filter(function (n) { return n.publishAt <= now; }).slice(0, NOTICE_PUBLIC_LIMIT);
    try {
      cache.put(NOTICE_CACHE_KEY, JSON.stringify(notices), NOTICE_CACHE_SECONDS);
    } catch (ignored) {
      // 大きすぎて覚えられなくても、読み出しは続ける
    }
    return createJsonResponse({ status: 'success', notices: notices });
  } catch (err) {
    return internalErrorResponse('getNotices', err);
  }
}

function handleAdminListNotices(adminToken) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  try {
    return createJsonResponse({ status: 'success', notices: readNotices().slice(0, NOTICE_ADMIN_LIMIT) });
  } catch (err) {
    return internalErrorResponse('adminListNotices', err);
  }
}

// https:// で始まり、空白を含まず、ユーザー名・パスワード(@)を含まない
function isHttpsNoticeUrl(url) {
  return url.length <= NOTICE_URL_MAX && /^https:\/\/[^\s\/?#@]+([\/?#]\S*)?$/.test(url);
}

// 入力を確かめて、整える。問題があれば { error: 文 }
function cleanNoticeInput(n) {
  if (!n || typeof n !== 'object') return { error: '通知の内容がありません。' };
  const kind = String(n.kind || '');
  if (NOTICE_KINDS.indexOf(kind) < 0) return { error: '種類が正しくありません。' };
  const title = String(n.title === undefined || n.title === null ? '' : n.title).trim();
  if (!title) return { error: '題名を入れてください。' };
  if (title.length > NOTICE_TITLE_MAX) return { error: '題名は ' + NOTICE_TITLE_MAX + ' 文字までです。' };
  const body = String(n.body === undefined || n.body === null ? '' : n.body);
  if (body.length > NOTICE_BODY_MAX) return { error: '本文は ' + NOTICE_BODY_MAX + ' 文字までです。' };
  // 画像: imageUrls(配列)を受ける。無ければ、imageUrl(1つ)を、配列1個として扱う。両方あれば、imageUrls を優先する
  let rawImages;
  if (n.imageUrls !== undefined && n.imageUrls !== null) {
    if (!Array.isArray(n.imageUrls)) return { error: '画像の一覧が正しくありません。' };
    rawImages = n.imageUrls;
  } else {
    rawImages = [n.imageUrl === undefined || n.imageUrl === null ? '' : n.imageUrl];
  }
  const imageUrls = [];
  for (let i = 0; i < rawImages.length; i++) {
    if (typeof rawImages[i] !== 'string' && !(rawImages.length === 1 && n.imageUrls === undefined)) return { error: '画像のアドレスが正しくありません。' };
    const url = String(rawImages[i] === undefined || rawImages[i] === null ? '' : rawImages[i]).trim();
    if (!url) continue;
    if (!isHttpsNoticeUrl(url)) return { error: '画像のアドレスは、https:// で始まる ' + NOTICE_URL_MAX + ' 文字までです。' };
    if (imageUrls.indexOf(url) >= 0) return { error: '同じ画像のアドレスが、重なっています。' };
    imageUrls.push(url);
  }
  if (imageUrls.length > NOTICE_IMAGE_MAX_COUNT) return { error: '画像は、' + NOTICE_IMAGE_MAX_COUNT + ' 枚までです。' };
  const linkUrl = String(n.linkUrl === undefined || n.linkUrl === null ? '' : n.linkUrl).trim();
  if (linkUrl && !isHttpsNoticeUrl(linkUrl)) return { error: 'リンクのアドレスは、https:// で始まる ' + NOTICE_URL_MAX + ' 文字までです。' };
  const publishAt = Number(n.publishAt);
  const now = Date.now();
  if (!isFinite(publishAt) || publishAt < now - 10 * 365 * 86400000 || publishAt > now + 5 * 365 * 86400000) {
    return { error: '公開する日時が正しくありません。' };
  }
  return { value: { kind: kind, title: title, body: body, imageUrl: imageUrls[0] || '', imageUrls: imageUrls, linkUrl: linkUrl, publishAt: Math.floor(publishAt) } };
}

function findNoticeRow(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  const del = sheet.getRange(2, 10, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id && String(del[i][0]) !== '1') return i + 2;
  }
  return -1;
}

// 消されていない通知が、いま使っている画像のアドレス(すべて)。呼ぶ側が、ロックを持っていること
function collectLiveNoticeImageUrls(sheet) {
  const live = {};
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return live;
  const imgs = sheet.getRange(2, 5, lastRow - 1, 1).getValues();
  const del = sheet.getRange(2, 10, lastRow - 1, 1).getValues();
  for (let i = 0; i < imgs.length; i++) {
    if (String(del[i][0]) === '1') continue;
    parseNoticeImageUrls(imgs[i][0]).forEach(function (u) { live[u] = true; });
  }
  return live;
}

// 通知の画像(https://lh3.googleusercontent.com/d/<ID>)を、ゴミ箱に入れる。
// フォルダ「神埼線アプリ_通知画像」の中のファイルだけ(外部のアドレス・ほかのファイルは、触らない)。失敗しても、呼んだ側の処理は、続ける
function trashNoticeImageByUrl(url) {
  try {
    const m = /^https:\/\/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,100})$/.exec(String(url));
    if (!m) return;
    const folderId = PropertiesService.getScriptProperties().getProperty(NOTICE_IMAGE_FOLDER_PROPERTY);
    if (!folderId) return;
    let file;
    try {
      file = DriveApp.getFileById(m[1]);
    } catch (err) {
      return; // もう無い・見えない
    }
    let inFolder = false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (String(parents.next().getId()) === String(folderId)) inFolder = true;
    }
    if (inFolder) file.setTrashed(true);
  } catch (err) {
    logInternalError('trashNoticeImageByUrl', err);
  }
}

// 外れた画像(before にあって、after に無いもの)のうち、ほかの通知が使っていないものを、ゴミ箱に入れる
function trashRemovedNoticeImages(sheet, before, after) {
  try {
    const keep = {};
    after.forEach(function (u) { keep[u] = true; });
    const removed = before.filter(function (u) { return !keep[u]; });
    if (removed.length === 0) return;
    const live = collectLiveNoticeImageUrls(sheet);
    removed.forEach(function (u) { if (!live[u]) trashNoticeImageByUrl(u); });
  } catch (err) {
    logInternalError('trashRemovedNoticeImages', err);
  }
}

function handleAdminSaveNotice(adminToken, notice) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const cleaned = cleanNoticeInput(notice);
  if (cleaned.error) return createJsonResponse({ status: 'error', code: 'invalid', message: cleaned.error });
  const v = cleaned.value;
  const id = String(notice.id || '');
  if (id && !/^n[0-9a-f]{12}$/.test(id)) return createJsonResponse({ status: 'error', code: 'invalid', message: '通知IDが正しくありません。' });

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const sheet = getOrCreateNoticeSheet();
    const nowText = formatNoticeTime(Date.now());
    const cols = [v.kind, sheetSafe(v.title), sheetSafe(v.body), sheetSafe(v.imageUrls.join('\n')), sheetSafe(v.linkUrl), v.publishAt, formatNoticeTime(v.publishAt), nowText];
    let savedId = id;
    let previousImages = [];
    if (id) {
      const row = findNoticeRow(sheet, id);
      if (row < 0) return createJsonResponse({ status: 'error', code: 'not_found', message: '通知が見つかりません(消されたかもしれません)。' });
      previousImages = parseNoticeImageUrls(sheet.getRange(row, 5, 1, 1).getValues()[0][0]);
      sheet.getRange(row, 2, 1, cols.length).setValues([cols]);
    } else {
      savedId = 'n' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
      sheet.appendRow([savedId].concat(cols).concat(['']));
    }
    CacheService.getScriptCache().remove(NOTICE_CACHE_KEY);
    // 編集で、画像の一覧から外れたものは、ゴミ箱へ(失敗しても、保存は成功)
    trashRemovedNoticeImages(sheet, previousImages, v.imageUrls);
    return createJsonResponse({ status: 'success', id: savedId });
  } catch (err) {
    return internalErrorResponse('adminSaveNotice', err);
  } finally {
    lock.releaseLock();
  }
}

// 消す(論理削除): 行は残して、「削除」の列に 1 を入れる
function handleAdminDeleteNotice(adminToken, id) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const noticeId = String(id || '');
  if (!/^n[0-9a-f]{12}$/.test(noticeId)) return createJsonResponse({ status: 'error', code: 'invalid', message: '通知IDが正しくありません。' });

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const sheet = getOrCreateNoticeSheet();
    const row = findNoticeRow(sheet, noticeId);
    if (row < 0) return createJsonResponse({ status: 'error', code: 'not_found', message: '通知が見つかりません。' });
    const imagesOfNotice = parseNoticeImageUrls(sheet.getRange(row, 5, 1, 1).getValues()[0][0]);
    sheet.getRange(row, 9, 1, 2).setValues([[formatNoticeTime(Date.now()), '1']]);
    CacheService.getScriptCache().remove(NOTICE_CACHE_KEY);
    // 付いていた画像は、ゴミ箱へ(ほかの通知が使っているものは、残す。失敗しても、削除は成功)
    trashRemovedNoticeImages(sheet, imagesOfNotice, []);
    return createJsonResponse({ status: 'success' });
  } catch (err) {
    return internalErrorResponse('adminDeleteNotice', err);
  } finally {
    lock.releaseLock();
  }
}

// ==============================================================================
// ご意見・不具合(アプリのフォーム / Googleフォーム)
//  - シート「ご意見」(なければ自動で作る)。1行が1件。返信がほしい人は、受付コード(6文字)を、公式LINEに送ってもらい、LINEで返信する
//  - 公開用(submitFeedback): ログインなしで送れる。返信希望のときだけ、会員ID(ログイン証があれば)を保存し、受付コードを返す。連投は、同じ端末の印で、1時間に5回まで
//  - 受付コード: 英数字6文字(大文字小文字は同じ。O/0・I/1/l は使わない。英字を1文字以上)。有効は10分間・使い捨て。待ち中のほかの合言葉と、重ならない
//  - LINE(handleLineFeedbackCode): 待ち中のコードと一致したときだけ、返信先(LINE_USER_ID)を結びつけて返事をする。順番が逆(LINEが先)でも、10分以内なら結びつく
//  - 管理用(adminListFeedback / adminReplyFeedback / adminSetFeedbackStatus): 管理トークンを、必ず、サーバー側で確かめる。LINE_USER_ID は返さない
// ==============================================================================
const SHEET_FEEDBACK = 'ご意見';
const FEEDBACK_HEADERS = ['受付ID', '受付日時', '入口', '対象の画面', '種類', '内容', '返信希望', '受付コード', 'コードの状態', 'コードの期限(ms)', 'LINE_USER_ID', '会員ID', '利用環境', '状態', '返信日時'];
const FB_COL = { id: 1, time: 2, entry: 3, screen: 4, kind: 5, message: 6, wantReply: 7, code: 8, codeState: 9, codeExpiry: 10, lineUser: 11, memberId: 12, env: 13, status: 14, repliedAt: 15 };
const FEEDBACK_SCREEN_MAX = 60;
const FEEDBACK_KIND_MAX = 40;
const FEEDBACK_MESSAGE_MAX = 1000;
const FEEDBACK_ENV_MAX = 1500;
const FEEDBACK_REPLY_MAX = 1000;
const FEEDBACK_ADMIN_LIMIT = 200;
const FEEDBACK_STATUSES = ['未対応', '対応済'];
const FEEDBACK_CODE_TTL_SECONDS = 600; // 受付コードの有効(10分)
const FEEDBACK_RATE_MAX = 5; // 同じ端末の印で、1時間に
const FEEDBACK_RATE_SECONDS = 3600;
const FEEDBACK_LINE_TRY_MAX = 10; // 同じ LINE ユーザーIDで、10分に
const FEEDBACK_LINE_TRY_SECONDS = 600;
const FEEDBACK_CODE_ACCEPTED_TEXT = 'ご意見を、受け付けました。内容を確認して、お返事します。';

function getOrCreateFeedbackSheet() {
  return getOrCreateSheetWithHeaders(SHEET_FEEDBACK, FEEDBACK_HEADERS, [2, 8, 9, 10, 15]);
}

// 受付コードにするために、文字をそろえる(全角→半角・大文字・英数字だけ)
function normalizeFeedbackCode(raw) {
  const half = String(raw === undefined || raw === null ? '' : raw).replace(/[！-～]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
  });
  return half.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isFeedbackCodeShape(code) {
  return /^[A-Z0-9]{6}$/.test(code);
}

// いま待ち中の合言葉(登録・パスワード再設定・ご意見の受付コード)と、重ならないか
function isFeedbackCodeFree(code) {
  const cache = CacheService.getScriptCache();
  return !cache.get('line_pending_' + code) && !cache.get('line_reset_pending_' + code) && !cache.get('fb_code_' + code) && !cache.get('fb_line_' + code);
}

// 受付コードを作る(英字を1文字以上・待ち中のほかの合言葉と重ならない)。作れなければ ''
function makeFeedbackCode() {
  for (let i = 0; i < 20; i++) {
    const code = secureToken(6); // 英数字のうち、O/0・I/1 は使わない並び
    if (/[A-Z]/.test(code) && isFeedbackCodeFree(code)) return code;
  }
  return '';
}

function readFeedbackRows() {
  const sheet = getOrCreateFeedbackSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { sheet: sheet, rows: [] };
  const values = sheet.getRange(2, 1, lastRow - 1, FEEDBACK_HEADERS.length).getValues();
  return { sheet: sheet, rows: values };
}

function findFeedbackRow(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) return i + 2;
  }
  return -1;
}

function newFeedbackId() {
  return 'f' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

// 1件を書く。codeInfo = { code, expiry } があれば、受付コードも書く。呼ぶ側が、ロックを持っていること
function appendFeedbackRow(entry, f, memberId, codeInfo, lineUserId) {
  const sheet = getOrCreateFeedbackSheet();
  const id = newFeedbackId();
  sheet.appendRow([
    id,
    nowText(),
    entry,
    sheetSafe(f.screen),
    sheetSafe(f.kind),
    sheetSafe(f.message),
    f.wantReply ? 1 : 0,
    codeInfo ? codeInfo.code : '',
    codeInfo ? (lineUserId ? 'matched' : 'waiting') : '',
    codeInfo ? (lineUserId ? '' : codeInfo.expiry) : '',
    sheetSafe(lineUserId || ''),
    memberId ? sheetSafe(memberId) : '',
    sheetSafe(f.env),
    FEEDBACK_STATUSES[0],
    ''
  ]);
  return id;
}

function cleanFeedbackText(value, max) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, max);
}

// 公開用: ご意見を受け付ける(ログイン不要)
function handleSubmitFeedback(feedback, sessionToken) {
  if (!feedback || typeof feedback !== 'object') {
    return createJsonResponse({ status: 'error', code: 'invalid', message: 'ご意見の内容がありません。' });
  }
  const message = cleanFeedbackText(feedback.message, FEEDBACK_MESSAGE_MAX + 1);
  if (!message) return createJsonResponse({ status: 'error', code: 'invalid', message: 'ご意見の内容を入れてください。' });
  if (message.length > FEEDBACK_MESSAGE_MAX) {
    return createJsonResponse({ status: 'error', code: 'invalid', message: 'ご意見は ' + FEEDBACK_MESSAGE_MAX + ' 文字までです。' });
  }
  const deviceId = cleanFeedbackText(feedback.deviceId, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId)) {
    return createJsonResponse({ status: 'error', code: 'invalid', message: '送れませんでした。アプリを開き直して、もう一度お試しください。' });
  }
  const f = {
    screen: cleanFeedbackText(feedback.screen, FEEDBACK_SCREEN_MAX),
    kind: cleanFeedbackText(feedback.kind, FEEDBACK_KIND_MAX),
    message: message,
    env: cleanFeedbackText(feedback.env, FEEDBACK_ENV_MAX),
    wantReply: feedback.wantReply === true
  };

  const gate = reserveCounter('fb_rate_' + deviceId, FEEDBACK_RATE_MAX, FEEDBACK_RATE_SECONDS);
  if (gate === 'locked') {
    return createJsonResponse({ status: 'error', code: 'rate_limited', message: '短い時間に、たくさん送られたため、しばらくしてからお試しください。' });
  }
  if (gate === 'busy') return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });

  // 会員ID: 返信希望で、ログインの証が本物のときだけ保存する(返信希望でなければ、匿名)
  const memberId = f.wantReply && sessionToken ? verifySessionToken(sessionToken) || '' : '';

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    if (!f.wantReply) {
      appendFeedbackRow('app', f, '', null, '');
      return createJsonResponse({ status: 'success' });
    }
    const code = makeFeedbackCode();
    if (!code) return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
    const expiry = Date.now() + FEEDBACK_CODE_TTL_SECONDS * 1000;
    const id = appendFeedbackRow('app', f, memberId, { code: code, expiry: expiry }, '');
    CacheService.getScriptCache().put('fb_code_' + code, id, FEEDBACK_CODE_TTL_SECONDS);
    return createJsonResponse({ status: 'success', replyCode: code, expiresAt: expiry });
  } catch (err) {
    return internalErrorResponse('submitFeedback', err);
  } finally {
    lock.releaseLock();
  }
}

// LINE にコードが届いたとき(handleLineMessage から)。返事をしたとき(コードが一致したとき)だけ true。それ以外は、何も返さない
function handleLineFeedbackCode(replyToken, userId, code) {
  if (!isFeedbackCodeShape(code) || !userId || userId === 'unknown') return false;
  const cache = CacheService.getScriptCache();
  // 同じ LINE ユーザーIDからの試行の制限(超えたら、何も返さない)
  const gate = reserveCounter('fb_line_try_' + userId, FEEDBACK_LINE_TRY_MAX, FEEDBACK_LINE_TRY_SECONDS);
  if (gate !== 'ok') return false;

  const id = cache.get('fb_code_' + code);
  if (!id) {
    // 待ち中のコードが、まだ無い(LINEが先に届いた): 10分だけ覚えておき、あとから同じコードの意見が来たら結びつける
    cache.put('fb_line_' + code, userId, FEEDBACK_CODE_TTL_SECONDS);
    return false;
  }
  if (!matchFeedbackCode(id, code, userId)) return false;
  replyToLine(replyToken, [{ type: 'text', text: FEEDBACK_CODE_ACCEPTED_TEXT }]);
  return true;
}

// 待ち中のコード(意見ID)に、LINE の返信先を結びつける。結びつけたら true。期限切れ・すでに使用ずみは false
function matchFeedbackCode(id, code, userId) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return false;
  }
  try {
    const sheet = getOrCreateFeedbackSheet();
    const row = findFeedbackRow(sheet, id);
    if (row < 0) return false;
    const v = sheet.getRange(row, 1, 1, FEEDBACK_HEADERS.length).getValues()[0];
    const expiry = Number(v[FB_COL.codeExpiry - 1]);
    if (String(v[FB_COL.codeState - 1]) !== 'waiting' || String(v[FB_COL.code - 1]).toUpperCase() !== code || !isFinite(expiry) || Date.now() > expiry) {
      sheet.getRange(row, FB_COL.codeState, 1, 1).setValues([['expired']]);
      CacheService.getScriptCache().remove('fb_code_' + code);
      return false;
    }
    // 結びつける。コードは消す(使い捨て)
    sheet.getRange(row, FB_COL.code, 1, 3).setValues([['', 'matched', '']]);
    sheet.getRange(row, FB_COL.lineUser, 1, 1).setValues([[sheetSafe(userId)]]);
    CacheService.getScriptCache().remove('fb_code_' + code);
    return true;
  } catch (err) {
    logInternalError('matchFeedbackCode', err);
    return false;
  } finally {
    lock.releaseLock();
  }
}

// Googleフォームの、質問の見出し(前方一致)
const FEEDBACK_FORM_TITLES = { screen: '対象の画面', kind: '種類', message: '内容', wantReply: '返信の希望', env: '利用環境', code: 'LINEで利用する合言葉' };

function feedbackFormAnswers(response) {
  const out = {};
  const items = response.getItemResponses();
  for (let i = 0; i < items.length; i++) {
    const title = String(items[i].getItem().getTitle());
    const answer = items[i].getResponse();
    Object.keys(FEEDBACK_FORM_TITLES).forEach(function (key) {
      if (title.indexOf(FEEDBACK_FORM_TITLES[key]) === 0 && out[key] === undefined) {
        out[key] = Array.isArray(answer) ? answer.join(', ') : answer;
      }
    });
  }
  return out;
}

// Googleフォームの、送信時のトリガーから呼ばれる(e.response が、フォームの回答)
function onFeedbackFormSubmit(e) {
  try {
    if (!e || !e.response) return;
    const a = feedbackFormAnswers(e.response);
    const message = cleanFeedbackText(a.message, FEEDBACK_MESSAGE_MAX);
    if (!message) return;
    const wantReply = String(a.wantReply === undefined ? '' : a.wantReply).indexOf('する') === 0;
    const f = {
      screen: cleanFeedbackText(a.screen, FEEDBACK_SCREEN_MAX),
      kind: cleanFeedbackText(a.kind, FEEDBACK_KIND_MAX),
      message: message,
      env: cleanFeedbackText(a.env, FEEDBACK_ENV_MAX),
      wantReply: wantReply
    };
    const code = normalizeFeedbackCode(a.code);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (!wantReply || !isFeedbackCodeShape(code)) {
        appendFeedbackRow('form', f, '', null, '');
        return;
      }
      const cache = CacheService.getScriptCache();
      // 待ち中のほかの合言葉と重なるコードは、受け付けない(意見だけ残す)
      const clash = cache.get('line_pending_' + code) || cache.get('line_reset_pending_' + code) || cache.get('fb_code_' + code);
      if (clash) {
        const id0 = appendFeedbackRow('form', f, '', { code: '', expiry: '' }, '');
        const sheet0 = getOrCreateFeedbackSheet();
        const row0 = findFeedbackRow(sheet0, id0);
        if (row0 > 0) sheet0.getRange(row0, FB_COL.codeState, 1, 1).setValues([['expired']]);
        return;
      }
      const stash = cache.get('fb_line_' + code); // LINE が先に届いていた
      const expiry = Date.now() + FEEDBACK_CODE_TTL_SECONDS * 1000;
      const id = appendFeedbackRow('form', f, '', { code: stash ? '' : code, expiry: expiry }, stash || '');
      if (stash) {
        cache.remove('fb_line_' + code);
        // 結びつけたことを、LINE に知らせる(返信用のトークンは無いので、プッシュ)
        pushToLine(stash, [{ type: 'text', text: FEEDBACK_CODE_ACCEPTED_TEXT }]);
      } else {
        cache.put('fb_code_' + code, id, FEEDBACK_CODE_TTL_SECONDS);
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    logInternalError('onFeedbackFormSubmit', err);
  }
}

// ユーザーが、1回だけ実行する: フォームの、送信時のトリガーを作る(前に作ったものは、先に消す)
function setupFeedbackFormTrigger(formId) {
  const form = FormApp.openById(String(formId));
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'onFeedbackFormSubmit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onFeedbackFormSubmit').forForm(form).onFormSubmit().create();
}

// LINE にプッシュで送る(返信用のトークンが無いとき・管理者からの返信)。送れたら true
function pushToLine(userId, messages) {
  const token = CONFIG.ACCESS_TOKEN;
  if (!token || token.includes('★') || !userId) return false;
  try {
    const res = UrlFetchApp.fetch(CONFIG.LINE_PUSH_URL, {
      method: 'post',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      payload: JSON.stringify({ to: userId, messages: messages }),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      console.error('[LINEプッシュ失敗] status=' + res.getResponseCode() + ' ' + String(res.getContentText()).slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    logInternalError('[LINEプッシュ失敗]', err);
    return false;
  }
}

function handleAdminListFeedback(adminToken) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  try {
    const rows = readFeedbackRows().rows;
    const out = [];
    for (let i = rows.length - 1; i >= 0 && out.length < FEEDBACK_ADMIN_LIMIT; i--) {
      const v = rows[i];
      if (!v[0]) continue;
      out.push({
        id: String(v[FB_COL.id - 1]),
        receivedAt: cellText(v[FB_COL.time - 1]),
        entry: String(v[FB_COL.entry - 1]),
        screen: String(v[FB_COL.screen - 1]),
        kind: String(v[FB_COL.kind - 1]),
        message: String(v[FB_COL.message - 1]),
        wantReply: String(v[FB_COL.wantReply - 1]) === '1',
        codeState: String(v[FB_COL.codeState - 1]),
        canReply: !!String(v[FB_COL.lineUser - 1]), // 返信先(LINE)がある印だけ。LINE_USER_ID は返さない
        env: String(v[FB_COL.env - 1]),
        status: String(v[FB_COL.status - 1]),
        repliedAt: cellText(v[FB_COL.repliedAt - 1])
      });
    }
    return createJsonResponse({ status: 'success', feedback: out });
  } catch (err) {
    return internalErrorResponse('adminListFeedback', err);
  }
}

function handleAdminReplyFeedback(adminToken, id, text) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const feedbackId = String(id || '');
  if (!/^f[0-9a-f]{12}$/.test(feedbackId)) return createJsonResponse({ status: 'error', code: 'invalid', message: 'ご意見のIDが正しくありません。' });
  const reply = String(text === undefined || text === null ? '' : text).trim();
  if (!reply) return createJsonResponse({ status: 'error', code: 'invalid', message: '返信の文を入れてください。' });
  if (reply.length > FEEDBACK_REPLY_MAX) return createJsonResponse({ status: 'error', code: 'invalid', message: '返信は ' + FEEDBACK_REPLY_MAX + ' 文字までです。' });

  // 返信先を読む(短いロックの中で)。LINE への送信は、ロックの外で行う
  let lineUserId = '';
  let row = -1;
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const sheet = getOrCreateFeedbackSheet();
    row = findFeedbackRow(sheet, feedbackId);
    if (row < 0) return createJsonResponse({ status: 'error', code: 'not_found', message: 'ご意見が見つかりません。' });
    lineUserId = String(sheet.getRange(row, FB_COL.lineUser, 1, 1).getValues()[0][0] || '');
  } catch (err) {
    return internalErrorResponse('adminReplyFeedback', err);
  } finally {
    lock.releaseLock();
  }
  if (!lineUserId) return createJsonResponse({ status: 'error', code: 'no_line', message: '返信先(LINE)が、まだ結びついていません。' });
  if (!pushToLine(lineUserId, [{ type: 'text', text: reply }])) {
    return createJsonResponse({ status: 'error', code: 'push_failed', message: 'LINE に送れませんでした。しばらくしてから、もう一度お試しください。' });
  }
  try {
    lock.waitLock(5000);
    try {
      const sheet = getOrCreateFeedbackSheet();
      const r = findFeedbackRow(sheet, feedbackId);
      if (r > 0) {
        sheet.getRange(r, FB_COL.status, 1, 1).setValues([[FEEDBACK_STATUSES[1]]]);
        sheet.getRange(r, FB_COL.repliedAt, 1, 1).setValues([[nowText()]]);
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    // LINE には送れている。記録の更新だけ失敗した
    logInternalError('adminReplyFeedback(記録)', err);
  }
  return createJsonResponse({ status: 'success' });
}

function handleAdminSetFeedbackStatus(adminToken, id, status) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const feedbackId = String(id || '');
  if (!/^f[0-9a-f]{12}$/.test(feedbackId)) return createJsonResponse({ status: 'error', code: 'invalid', message: 'ご意見のIDが正しくありません。' });
  const next = String(status || '');
  if (FEEDBACK_STATUSES.indexOf(next) < 0) return createJsonResponse({ status: 'error', code: 'invalid', message: '状態が正しくありません。' });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const sheet = getOrCreateFeedbackSheet();
    const row = findFeedbackRow(sheet, feedbackId);
    if (row < 0) return createJsonResponse({ status: 'error', code: 'not_found', message: 'ご意見が見つかりません。' });
    sheet.getRange(row, FB_COL.status, 1, 1).setValues([[next]]);
    return createJsonResponse({ status: 'success' });
  } catch (err) {
    return internalErrorResponse('adminSetFeedbackStatus', err);
  } finally {
    lock.releaseLock();
  }
}

// ==============================================================================
// 通知の画像(管理者コンソールから送った画像を、Google ドライブに保存して、アドレスを返す)
//  - adminUploadNoticeImage: 管理トークンを、サーバー側で必ず確かめる。中身は1.5MBまで。JPEG・PNG・WebP だけ
//    (申告の mimeType だけでなく、先頭のバイト(マジックナンバー)も確かめる)。1時間に20回まで
//  - 保存先: ドライブのフォルダ「神埼線アプリ_通知画像」(なければ作り、IDをスクリプトプロパティ NOTICE_IMAGE_FOLDER_ID に覚える)
//  - ファイル名は、サーバーが決める(ユーザーのファイル名は使わない)。共有は「リンクを知っている全員が、見られる」(閲覧のみ)
//  - 返すアドレス: https://lh3.googleusercontent.com/d/<ID>(通知の画像アドレスの検査 isHttpsNoticeUrl を通る形)
//  - adminDeleteNoticeImage: 上のフォルダにあるファイルだけ、ゴミ箱に入れる
// ==============================================================================
const NOTICE_IMAGE_FOLDER_NAME = '神埼線アプリ_通知画像';
const NOTICE_IMAGE_FOLDER_PROPERTY = 'NOTICE_IMAGE_FOLDER_ID';
const NOTICE_IMAGE_MAX_BYTES = 1572864; // 1.5MB
const NOTICE_IMAGE_RATE_MAX = 20;
const NOTICE_IMAGE_RATE_SECONDS = 3600;
const NOTICE_IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function noticeImageUrl(fileId) {
  return 'https://lh3.googleusercontent.com/d/' + fileId;
}

// 先頭のバイトから、画像の種類を見分ける('image/jpeg' など)。画像でなければ ''
function detectImageMime(bytes) {
  const b = function (i) { return (bytes[i] === undefined ? -1 : bytes[i] & 0xFF); };
  if (b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF) return 'image/jpeg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47 && b(4) === 0x0D && b(5) === 0x0A && b(6) === 0x1A && b(7) === 0x0A) return 'image/png';
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
  return '';
}

// 通知の画像を入れるフォルダ(なければ作る)。呼ぶ側が、ロックを持っていること
function getOrCreateNoticeImageFolder() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(NOTICE_IMAGE_FOLDER_PROPERTY);
  if (savedId) {
    try {
      return DriveApp.getFolderById(savedId);
    } catch (err) {
      // 消された・見つからないときは、名前で探し直す
    }
  }
  const found = DriveApp.getFoldersByName(NOTICE_IMAGE_FOLDER_NAME);
  const folder = found.hasNext() ? found.next() : DriveApp.createFolder(NOTICE_IMAGE_FOLDER_NAME);
  props.setProperty(NOTICE_IMAGE_FOLDER_PROPERTY, folder.getId());
  return folder;
}

function handleAdminUploadNoticeImage(adminToken, fileName, mimeType, dataBase64) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const invalid = function (message) { return createJsonResponse({ status: 'error', code: 'invalid', message: message }); };

  const gate = reserveCounter('notice_image_upload', NOTICE_IMAGE_RATE_MAX, NOTICE_IMAGE_RATE_SECONDS);
  if (gate === 'locked') {
    return createJsonResponse({ status: 'error', code: 'rate_limited', message: '画像の送信が続いたため、しばらくしてからお試しください(1時間に' + NOTICE_IMAGE_RATE_MAX + '回まで)。' });
  }
  if (gate === 'busy') return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });

  const mime = String(mimeType === undefined || mimeType === null ? '' : mimeType);
  const ext = Object.prototype.hasOwnProperty.call(NOTICE_IMAGE_TYPES, mime) ? NOTICE_IMAGE_TYPES[mime] : '';
  if (!ext) return invalid('画像は、JPEG・PNG・WebP だけです。');
  if (typeof dataBase64 !== 'string' || dataBase64 === '') return invalid('画像の中身がありません。');
  const tooLarge = createJsonResponse({ status: 'error', code: 'too_large', message: '画像は 1.5MB までです。' });
  // 文字の長さから、先に大きさを見積もる(巨大な文字を、読み解かずに断る)
  if (dataBase64.length > Math.ceil(NOTICE_IMAGE_MAX_BYTES / 3) * 4 + 16) return tooLarge;
  const clean = dataBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+\/]+={0,2}$/.test(clean)) return invalid('画像の中身が、正しくありません。');
  let bytes;
  try {
    bytes = Utilities.base64Decode(clean);
  } catch (err) {
    return invalid('画像の中身が、正しくありません。');
  }
  if (!bytes || bytes.length === 0) return invalid('画像の中身がありません。');
  if (bytes.length > NOTICE_IMAGE_MAX_BYTES) return tooLarge;
  // 先頭のバイトが、申告どおりの画像であること(名前や申告だけを、信じない)
  if (detectImageMime(bytes) !== mime) return invalid('画像の中身が、' + ext.toUpperCase() + ' ではありません。');

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const folder = getOrCreateNoticeImageFolder();
    // ファイル名は、サーバーが決める(元のファイル名は、使わない)
    const name = 'n' + Date.now() + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10) + '.' + ext;
    const file = folder.createFile(Utilities.newBlob(bytes, mime, name));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const id = String(file.getId());
    return createJsonResponse({ status: 'success', url: noticeImageUrl(id), id: id });
  } catch (err) {
    return internalErrorResponse('adminUploadNoticeImage', err);
  } finally {
    lock.releaseLock();
  }
}

// 通知の画像を、ゴミ箱に入れる。上のフォルダの中のファイルだけ(ほかのファイルは、触れない)
function handleAdminDeleteNoticeImage(adminToken, id) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const fileId = String(id === undefined || id === null ? '' : id);
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(fileId)) return createJsonResponse({ status: 'error', code: 'invalid', message: '画像のIDが正しくありません。' });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const folderId = PropertiesService.getScriptProperties().getProperty(NOTICE_IMAGE_FOLDER_PROPERTY);
    const notFound = createJsonResponse({ status: 'error', code: 'not_found', message: '画像が見つかりません。' });
    if (!folderId) return notFound;
    let file;
    try {
      file = DriveApp.getFileById(fileId);
    } catch (err) {
      return notFound;
    }
    let inFolder = false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (String(parents.next().getId()) === String(folderId)) inFolder = true;
    }
    if (!inFolder) return notFound;
    file.setTrashed(true);
    return createJsonResponse({ status: 'success' });
  } catch (err) {
    return internalErrorResponse('adminDeleteNoticeImage', err);
  } finally {
    lock.releaseLock();
  }
}

// ==============================================================================
// アンケート(通知のリンクから、アプリ内の専用画面 ?survey=<アンケートID> を開いて答える)
//  - 匿名: 名前・メール・会員ID・IP は、保存しない。端末の印(deviceMark)も、そのままでなく、アンケートごとのハッシュ(HMAC)にして保存する
//  - 結果は、管理者だけ(adminSurveyResults)。公開用(getSurvey / submitSurvey)は、集計も管理用の中身も返さない
//  - シート「アンケート」(定義)・「アンケート回答」(回答)。なければ自動で作る
//  - 質問は5問まで。型は5つ: single(1つ選ぶ)・multi(複数選ぶ)・scale5(1〜5)・singleOther(1つ選ぶ + その他の短文)・text(短い自由記述)
//  - 回答は、定義に照らして、サーバー側で、全部検査する。同じアンケートに、同じ印の回答は、1回だけ(完全には、防げない)
// ==============================================================================
const SHEET_SURVEYS = 'アンケート';
const SURVEY_HEADERS = ['アンケートID', '題名', '説明', '質問', '状態', '作成日時', '更新日時', '削除', '月の印']; // 月の印: 毎月の満足度アンケートだけ('monthly:2026-12')
const SHEET_SURVEY_ANSWERS = 'アンケート回答';
const SURVEY_ANSWER_HEADERS = ['回答ID', 'アンケートID', '回答日時', '端末の印(ハッシュ)', '回答'];
const SURVEY_TITLE_MAX = 60;
const SURVEY_DESCRIPTION_MAX = 300;
const SURVEY_QUESTION_MAX = 5;
const SURVEY_QUESTION_TEXT_MAX = 100;
const SURVEY_OPTION_MIN = 2;
const SURVEY_OPTION_MAX = 8;
const SURVEY_OPTION_TEXT_MAX = 40;
const SURVEY_TEXT_ANSWER_MAX = 200;
const SURVEY_OTHER_ANSWER_MAX = 100;
const SURVEY_ANSWERS_PER_SURVEY_MAX = 5000;
const SURVEY_TYPES = ['single', 'multi', 'scale5', 'singleOther', 'text'];
const SURVEY_TYPES_WITH_OPTIONS = ['single', 'multi', 'singleOther'];
const SURVEY_STATUSES = ['open', 'closed'];
const SURVEY_ID_PATTERN = /^s[0-9a-f]{12}$/;
const SURVEY_MARK_PATTERN = /^[A-Za-z0-9]{16,64}$/;
const SURVEY_RATE_PER_MARK = 20; // 同じ端末の印で、1時間に(検査で断られた試しも数える)
const SURVEY_RATE_ALL = 600;     // 全体で、1時間に
const SURVEY_RATE_SECONDS = 3600;
const SURVEY_RESULT_TEXT_MAX = 200; // 結果の、自由記述・その他の短文の一覧の件数

function getOrCreateSurveySheet() {
  const sheet = getOrCreateSheetWithHeaders(SHEET_SURVEYS, SURVEY_HEADERS, [1, 6, 7, 9]);
  // 前からあるシート(8列)には、「月の印」の見出しを足す(値は、毎月のアンケートの行にだけ入る)
  const head = sheet.getRange(1, SURVEY_HEADERS.length, 1, 1).getValues()[0][0];
  if (head !== SURVEY_HEADERS[SURVEY_HEADERS.length - 1]) {
    sheet.getRange(1, SURVEY_HEADERS.length, 1, 1).setValues([[SURVEY_HEADERS[SURVEY_HEADERS.length - 1]]]);
  }
  return sheet;
}
function getOrCreateSurveyAnswerSheet() {
  return getOrCreateSheetWithHeaders(SHEET_SURVEY_ANSWERS, SURVEY_ANSWER_HEADERS, [1, 2, 3, 4]);
}

function surveyError(code, message) {
  return createJsonResponse({ status: 'error', code: code, message: message });
}

// 端末の印を、アンケートごとのハッシュにする(元の値は、どこにも残さない。ほかのアンケートの回答と、結びつけられない)
function surveyDeviceHash(surveyId, deviceMark) {
  return signSessionPayload('survey:' + surveyId + ':' + deviceMark);
}

function parseSurveyQuestions(cell) {
  try {
    const q = JSON.parse(String(cell));
    return Array.isArray(q) ? q : [];
  } catch (err) {
    return [];
  }
}

// 定義の1行を、扱いやすい形にする(消されていなければ)。row = シートの1行
function surveyFromRow(v) {
  if (!v[0] || String(v[7]) === '1') return null;
  const month = monthlySurveyMonthOf(v[8]);
  let status = SURVEY_STATUSES.indexOf(String(v[4])) >= 0 ? String(v[4]) : 'closed';
  // 毎月の満足度アンケートは、その月(日本時間)が過ぎたら、状態の列に関係なく、受付終了として扱う(遅れて届いた回答も、受け付けない)
  if (month && month !== jstMonthKey()) status = 'closed';
  return {
    id: String(v[0]),
    title: String(v[1]),
    description: String(v[2]),
    questions: parseSurveyQuestions(v[3]),
    status: status,
    createdAt: cellText(v[5]),
    updatedAt: cellText(v[6])
  };
}

// 消されていないアンケートを、すべて読む(行番号つき)
function readSurveys() {
  const sheet = getOrCreateSurveySheet();
  const lastRow = sheet.getLastRow();
  const out = [];
  if (lastRow < 2) return { sheet: sheet, surveys: out };
  const values = sheet.getRange(2, 1, lastRow - 1, SURVEY_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const sv = surveyFromRow(values[i]);
    if (sv) {
      sv.row = i + 2;
      out.push(sv);
    }
  }
  return { sheet: sheet, surveys: out };
}

function findSurvey(surveyId) {
  const id = String(surveyId === undefined || surveyId === null ? '' : surveyId);
  if (!SURVEY_ID_PATTERN.test(id)) return { sheet: null, survey: null };
  const all = readSurveys();
  for (let i = 0; i < all.surveys.length; i++) {
    if (all.surveys[i].id === id) return { sheet: all.sheet, survey: all.surveys[i] };
  }
  return { sheet: all.sheet, survey: null };
}

// 回答の数(アンケートごと)。回答のシートの「アンケートID」の列だけを読む
function countSurveyAnswers() {
  const sheet = getOrCreateSurveyAnswerSheet();
  const lastRow = sheet.getLastRow();
  const counts = {};
  if (lastRow < 2) return counts;
  const ids = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) counts[String(ids[i][0])] = (counts[String(ids[i][0])] || 0) + 1;
  return counts;
}

// ---- 質問の検査 ----
// 問題があれば { error: 文 }。よければ { value: 整えた質問の配列 }
function cleanSurveyQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < 1) return { error: '質問を、1つ以上入れてください。' };
  if (raw.length > SURVEY_QUESTION_MAX) return { error: '質問は、' + SURVEY_QUESTION_MAX + ' 問までです。' };
  const out = [];
  const ids = Object.create(null);
  for (let i = 0; i < raw.length; i++) {
    const q = raw[i];
    const no = (i + 1) + '問目';
    if (!q || typeof q !== 'object' || Array.isArray(q)) return { error: no + 'の質問が正しくありません。' };
    const id = typeof q.id === 'string' ? q.id.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(id)) return { error: no + 'の質問のIDが正しくありません。' };
    if (ids[id]) return { error: '質問のIDが、重なっています。' };
    ids[id] = true;
    if (typeof q.type !== 'string' || SURVEY_TYPES.indexOf(q.type) < 0) return { error: no + 'の質問の型が正しくありません。' };
    const text = typeof q.text === 'string' ? q.text.trim() : '';
    if (!text) return { error: no + 'の質問の文を入れてください。' };
    if (text.length > SURVEY_QUESTION_TEXT_MAX) return { error: no + 'の質問の文は、' + SURVEY_QUESTION_TEXT_MAX + ' 文字までです。' };
    if (q.required !== undefined && typeof q.required !== 'boolean') return { error: no + 'の「必須」が正しくありません。' };
    const clean = { id: id, type: q.type, text: text, required: q.required === true };
    if (SURVEY_TYPES_WITH_OPTIONS.indexOf(q.type) >= 0) {
      if (!Array.isArray(q.options) || q.options.length < SURVEY_OPTION_MIN || q.options.length > SURVEY_OPTION_MAX) {
        return { error: no + 'の選択肢は、' + SURVEY_OPTION_MIN + '〜' + SURVEY_OPTION_MAX + ' 個にしてください。' };
      }
      const options = [];
      for (let j = 0; j < q.options.length; j++) {
        const o = typeof q.options[j] === 'string' ? q.options[j].trim() : '';
        if (!o) return { error: no + 'の選択肢に、空のものがあります。' };
        if (o.length > SURVEY_OPTION_TEXT_MAX) return { error: no + 'の選択肢は、' + SURVEY_OPTION_TEXT_MAX + ' 文字までです。' };
        if (options.indexOf(o) >= 0) return { error: no + 'の選択肢が、重なっています。' };
        options.push(o);
      }
      clean.options = options;
    }
    out.push(clean);
  }
  return { value: out };
}

// ---- 回答の検査 ----
// 問題があれば { error: 文 }。よければ { value: 整えた回答 }(質問のIDごと。答えていない任意の質問は、入れない)
function cleanSurveyAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return { error: '回答の形が正しくありません。' };
  const known = Object.create(null); // 'constructor' などの、もとからある名前を、質問のIDと取り違えない
  questions.forEach(function (q) { known[q.id] = true; });
  const extra = Object.keys(answers).filter(function (k) { return !known[k]; });
  if (extra.length > 0) return { error: '質問にない項目が、回答に含まれています。' };
  const out = {};
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const no = (i + 1) + '問目';
    const a = Object.prototype.hasOwnProperty.call(answers, q.id) ? answers[q.id] : undefined;
    const missing = function () { return q.required ? { error: no + 'は、必須です。' } : null; };
    if (a === undefined || a === null) {
      const m = missing();
      if (m) return m;
      continue;
    }
    if (q.type === 'single') {
      if (typeof a !== 'string') return { error: no + 'の答えが正しくありません。' };
      if (q.options.indexOf(a) < 0) return { error: no + 'の答えが、選択肢にありません。' };
      out[q.id] = a;
    } else if (q.type === 'multi') {
      if (!Array.isArray(a)) return { error: no + 'の答えが正しくありません。' };
      const picked = [];
      for (let j = 0; j < a.length; j++) {
        if (typeof a[j] !== 'string' || q.options.indexOf(a[j]) < 0) return { error: no + 'の答えが、選択肢にありません。' };
        if (picked.indexOf(a[j]) >= 0) return { error: no + 'の答えが、重なっています。' };
        picked.push(a[j]);
      }
      if (picked.length === 0) {
        const m = missing();
        if (m) return m;
        continue;
      }
      out[q.id] = picked;
    } else if (q.type === 'scale5') {
      if (typeof a !== 'number' || Math.floor(a) !== a || a < 1 || a > 5) return { error: no + 'は、1〜5 の整数で答えてください。' };
      out[q.id] = a;
    } else if (q.type === 'singleOther') {
      // { choice: 選択肢 } か { other: 短い文 } の、どちらか1つ
      if (typeof a !== 'object' || Array.isArray(a)) return { error: no + 'の答えが正しくありません。' };
      const keys = Object.keys(a);
      if (keys.some(function (k) { return k !== 'choice' && k !== 'other'; })) return { error: no + 'の答えが正しくありません。' };
      const hasChoice = a.choice !== undefined && a.choice !== null && a.choice !== '';
      const otherText = typeof a.other === 'string' ? a.other.trim() : '';
      const hasOther = a.other !== undefined && a.other !== null && a.other !== '' && (typeof a.other !== 'string' || otherText !== '');
      if (hasChoice && hasOther) return { error: no + 'は、選択肢か「その他」の、どちらか1つにしてください。' };
      if (hasChoice) {
        if (typeof a.choice !== 'string' || q.options.indexOf(a.choice) < 0) return { error: no + 'の答えが、選択肢にありません。' };
        out[q.id] = { choice: a.choice };
      } else if (hasOther) {
        if (typeof a.other !== 'string') return { error: no + 'の答えが正しくありません。' };
        if (otherText.length > SURVEY_OTHER_ANSWER_MAX) return { error: no + 'の「その他」は、' + SURVEY_OTHER_ANSWER_MAX + ' 文字までです。' };
        out[q.id] = { other: otherText };
      } else {
        const m = missing();
        if (m) return m;
      }
    } else if (q.type === 'text') {
      if (typeof a !== 'string') return { error: no + 'の答えが正しくありません。' };
      const t = a.trim();
      if (!t) {
        const m = missing();
        if (m) return m;
        continue;
      }
      if (t.length > SURVEY_TEXT_ANSWER_MAX) return { error: no + 'は、' + SURVEY_TEXT_ANSWER_MAX + ' 文字までです。' };
      out[q.id] = t;
    }
  }
  return { value: out };
}

// 公開用に返す形(題名・説明・質問だけ)
function publicSurvey(sv) {
  return {
    id: sv.id,
    title: sv.title,
    description: sv.description,
    questions: sv.questions.map(function (q) {
      const o = { id: q.id, type: q.type, text: q.text, required: q.required === true };
      if (q.options) o.options = q.options.slice();
      return o;
    })
  };
}

// ---- 毎月の満足度アンケート ----
//  - 全員同じ。日本時間で、毎月10日から出す(10日より前は、survey: null)。答えは、既存の submitSurvey(1台につき、そのアンケートに1回 = 月に1回)
//  - 月ごとに、ふつうのアンケートを1つ作る(一覧・集計は、既存の管理用で、月ごとに見られる)。月は、シートの「月の印」の列('monthly:YYYY-MM')で見分ける
//  - 前の月のアンケートは、翌月になったら、読むときに、受付終了(closed)として扱う(surveyFromRow)
//  - 管理者が、その月のアンケートを消したら、その月は、もう作り直さない(survey: null)。受付終了(closed)にしたときも、その月は null
const MONTHLY_SURVEY_START_DAY = 10;
const MONTHLY_SURVEY_PREFIX = 'monthly:';
const MONTHLY_SURVEY_QUESTIONS = [
  { id: 'q1', type: 'scale5', text: '神埼線アプリの満足度を教えてください', required: true },
  { id: 'q2', type: 'text', text: 'ご意見・ご要望があればお聞かせください', required: false }
];

// 日本時間の、いまの年・月・日
function jstNowParts() {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
function jstMonthKey() {
  const p = jstNowParts();
  return p.year + '-' + (p.month < 10 ? '0' : '') + p.month;
}
// 「月の印」の列から、月('YYYY-MM')を取り出す。毎月のアンケートでなければ ''
function monthlySurveyMonthOf(cell) {
  const m = /^monthly:(\d{4}-\d{2})$/.exec(String(cell === undefined || cell === null ? '' : cell));
  return m ? m[1] : '';
}

// その月の、毎月のアンケートの行を探す(消したものも含めて。消したものは survey: null)。{ row, survey } か null
function findMonthlySurveyRow(sheet, monthKey) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const values = sheet.getRange(2, 1, lastRow - 1, SURVEY_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (monthlySurveyMonthOf(values[i][8]) !== monthKey || !values[i][0]) continue;
    return { row: i + 2, survey: surveyFromRow(values[i]) };
  }
  return null;
}

// 見つかった、その月のアンケートを、公開用の返事にする(消した・受付終了なら null)
function monthlySurveyResponse(found) {
  if (!found || !found.survey || found.survey.status !== 'open') {
    return createJsonResponse({ status: 'success', survey: null });
  }
  return createJsonResponse({ status: 'success', survey: publicSurvey(found.survey) });
}

function handleGetMonthlySurvey() {
  try {
    const now = jstNowParts();
    if (now.day < MONTHLY_SURVEY_START_DAY) return createJsonResponse({ status: 'success', survey: null });
    const monthKey = jstMonthKey();
    const sheet = getOrCreateSurveySheet();
    const existing = findMonthlySurveyRow(sheet, monthKey);
    if (existing) return monthlySurveyResponse(existing);

    // 無ければ作る。ロックの中で、もう一度あるかを確かめる(同時に呼ばれても、同じ月に2つ作らない)
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
    } catch (err) {
      return surveyError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
    }
    try {
      const again = findMonthlySurveyRow(sheet, monthKey);
      if (again) return monthlySurveyResponse(again);
      const questions = cleanSurveyQuestions(MONTHLY_SURVEY_QUESTIONS).value;
      const id = 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
      const title = now.year + '年' + now.month + '月 アプリの満足度';
      const stamp = nowText();
      sheet.appendRow([id, title, '', JSON.stringify(questions), 'open', stamp, stamp, '', MONTHLY_SURVEY_PREFIX + monthKey]);
      return monthlySurveyResponse(findMonthlySurveyRow(sheet, monthKey));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return internalErrorResponse('getMonthlySurvey', err);
  }
}

// 公開用: 答える画面に出す、題名・説明・質問(状態が open で、消されていないものだけ)
function handleGetSurvey(surveyId) {
  try {
    const found = findSurvey(surveyId);
    if (!found.survey) return surveyError('not_found', 'アンケートが見つかりません。');
    if (found.survey.status !== 'open') return surveyError('closed', 'このアンケートは、受付を終了しました。');
    return createJsonResponse({ status: 'success', survey: publicSurvey(found.survey) });
  } catch (err) {
    return internalErrorResponse('getSurvey', err);
  }
}

// 公開用: 回答を受け付ける(匿名)
function handleSubmitSurvey(surveyId, deviceMark, answers) {
  const id = String(surveyId === undefined || surveyId === null ? '' : surveyId);
  if (!SURVEY_ID_PATTERN.test(id)) return surveyError('not_found', 'アンケートが見つかりません。');
  if (typeof deviceMark !== 'string' || !SURVEY_MARK_PATTERN.test(deviceMark)) {
    return surveyError('invalid', '送れませんでした。アプリを開き直して、もう一度お試しください。');
  }
  const hash = surveyDeviceHash(id, deviceMark);
  // 回数の制限(同じ印・全体)。検査で断られる試しも数える
  const g1 = reserveCounter('survey_rate_' + hash.slice(0, 24), SURVEY_RATE_PER_MARK, SURVEY_RATE_SECONDS);
  const g2 = g1 === 'ok' ? reserveCounter('survey_rate_all', SURVEY_RATE_ALL, SURVEY_RATE_SECONDS) : g1;
  if (g2 === 'locked') return surveyError('rate_limited', '短い時間に、たくさん送られたため、しばらくしてからお試しください。');
  if (g2 === 'busy') return surveyError('busy', '混み合っています。しばらくしてからもう一度お試しください。');

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return surveyError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
  }
  try {
    const found = findSurvey(id);
    if (!found.survey) return surveyError('not_found', 'アンケートが見つかりません。');
    if (found.survey.status !== 'open') return surveyError('closed', 'このアンケートは、受付を終了しました。');
    const cleaned = cleanSurveyAnswers(found.survey.questions, answers);
    if (cleaned.error) return surveyError('invalid', cleaned.error);

    const sheet = getOrCreateSurveyAnswerSheet();
    const lastRow = sheet.getLastRow();
    let total = 0;
    if (lastRow >= 2) {
      const rows = sheet.getRange(2, 2, lastRow - 1, 3).getValues(); // アンケートID・回答日時・端末の印(ハッシュ)
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i][0]) !== id) continue;
        total++;
        if (String(rows[i][2]) === hash) return surveyError('already_answered', 'このアンケートには、すでに回答されています。ありがとうございました。');
      }
    }
    if (total >= SURVEY_ANSWERS_PER_SURVEY_MAX) return surveyError('full', 'このアンケートは、回答の受け付けが、上限に達しました。');
    const answerId = 'a' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    sheet.appendRow([answerId, id, nowText(), hash, sheetSafe(JSON.stringify(cleaned.value))]);
    return createJsonResponse({ status: 'success' });
  } catch (err) {
    return internalErrorResponse('submitSurvey', err);
  } finally {
    lock.releaseLock();
  }
}

function adminSurveyView(sv, counts) {
  return {
    id: sv.id,
    title: sv.title,
    description: sv.description,
    questions: sv.questions,
    status: sv.status,
    createdAt: sv.createdAt,
    updatedAt: sv.updatedAt,
    responseCount: counts[sv.id] || 0
  };
}

function handleAdminListSurveys(adminToken) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  try {
    const all = readSurveys();
    const counts = countSurveyAnswers();
    const list = all.surveys.map(function (sv) { return adminSurveyView(sv, counts); });
    list.reverse(); // 新しい作成が先
    return createJsonResponse({ status: 'success', surveys: list });
  } catch (err) {
    return internalErrorResponse('adminListSurveys', err);
  }
}

function handleAdminSaveSurvey(adminToken, survey) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  if (!survey || typeof survey !== 'object' || Array.isArray(survey)) return surveyError('invalid', 'アンケートの内容がありません。');
  const title = typeof survey.title === 'string' ? survey.title.trim() : '';
  if (!title) return surveyError('invalid', '題名を入れてください。');
  if (title.length > SURVEY_TITLE_MAX) return surveyError('invalid', '題名は ' + SURVEY_TITLE_MAX + ' 文字までです。');
  if (survey.description !== undefined && survey.description !== null && typeof survey.description !== 'string') return surveyError('invalid', '説明が正しくありません。');
  const description = typeof survey.description === 'string' ? survey.description.trim() : '';
  if (description.length > SURVEY_DESCRIPTION_MAX) return surveyError('invalid', '説明は ' + SURVEY_DESCRIPTION_MAX + ' 文字までです。');
  const status = survey.status === undefined || survey.status === null ? 'open' : survey.status;
  if (typeof status !== 'string' || SURVEY_STATUSES.indexOf(status) < 0) return surveyError('invalid', '状態が正しくありません。');
  const cleaned = cleanSurveyQuestions(survey.questions);
  if (cleaned.error) return surveyError('invalid', cleaned.error);
  const id = survey.id === undefined || survey.id === null || survey.id === '' ? '' : String(survey.id);
  if (id && !SURVEY_ID_PATTERN.test(id)) return surveyError('invalid', 'アンケートIDが正しくありません。');

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return surveyError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
  }
  try {
    const questionsJson = JSON.stringify(cleaned.value);
    const now = nowText();
    if (id) {
      const found = findSurvey(id);
      if (!found.survey) return surveyError('not_found', 'アンケートが見つかりません(消されたかもしれません)。');
      // 回答が1件でもあれば、質問の中身(型・選択肢・数・文・必須)は、変えられない(集計が、合わなくなるため)
      if ((countSurveyAnswers()[id] || 0) > 0 && JSON.stringify(found.survey.questions) !== questionsJson) {
        return surveyError('has_answers', '回答がすでにあるため、質問は、変えられません(題名・説明・状態は、変えられます)。');
      }
      const keepQuestions = (countSurveyAnswers()[id] || 0) > 0 ? JSON.stringify(found.survey.questions) : questionsJson;
      found.sheet.getRange(found.survey.row, 2, 1, 3).setValues([[sheetSafe(title), sheetSafe(description), keepQuestions]]);
      found.sheet.getRange(found.survey.row, 5, 1, 1).setValues([[status]]);
      found.sheet.getRange(found.survey.row, 7, 1, 1).setValues([[now]]);
      return createJsonResponse({ status: 'success', id: id });
    }
    const sheet = getOrCreateSurveySheet();
    const newId = 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    sheet.appendRow([newId, sheetSafe(title), sheetSafe(description), questionsJson, status, now, now, '']);
    return createJsonResponse({ status: 'success', id: newId });
  } catch (err) {
    return internalErrorResponse('adminSaveSurvey', err);
  } finally {
    lock.releaseLock();
  }
}

// 消した扱い(「削除」の列に 1)。回答は、残す
function handleAdminDeleteSurvey(adminToken, id) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const surveyId = String(id === undefined || id === null ? '' : id);
  if (!SURVEY_ID_PATTERN.test(surveyId)) return surveyError('invalid', 'アンケートIDが正しくありません。');
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return surveyError('busy', '混み合っています。しばらくしてからもう一度お試しください。');
  }
  try {
    const found = findSurvey(surveyId);
    if (!found.survey) return surveyError('not_found', 'アンケートが見つかりません。');
    found.sheet.getRange(found.survey.row, 7, 1, 2).setValues([[nowText(), '1']]);
    return createJsonResponse({ status: 'success' });
  } catch (err) {
    return internalErrorResponse('adminDeleteSurvey', err);
  } finally {
    lock.releaseLock();
  }
}

// 管理用: 回答数と、質問ごとの集計。文は、そのまま(エスケープしない)返す。表示で安全にするのは、アプリ側
function handleAdminSurveyResults(adminToken, surveyId) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  try {
    const found = findSurvey(surveyId);
    if (!found.survey) return surveyError('not_found', 'アンケートが見つかりません。');
    const sv = found.survey;
    const sheet = getOrCreateSurveyAnswerSheet();
    const lastRow = sheet.getLastRow();
    const answers = []; // 新しい回答が先
    if (lastRow >= 2) {
      const rows = sheet.getRange(2, 2, lastRow - 1, 4).getValues(); // アンケートID・回答日時・端末の印・回答
      for (let i = rows.length - 1; i >= 0; i--) {
        if (String(rows[i][0]) !== sv.id) continue;
        try {
          const a = JSON.parse(String(rows[i][3]));
          if (a && typeof a === 'object') answers.push(a);
        } catch (err) {
          // 読めない行は、数えない
        }
      }
    }
    const results = sv.questions.map(function (q) {
      const r = { id: q.id, type: q.type, text: q.text, answered: 0 };
      if (q.type === 'single' || q.type === 'multi' || q.type === 'singleOther') {
        r.options = q.options.map(function (o) { return { option: o, count: 0 }; });
      }
      if (q.type === 'singleOther') { r.otherCount = 0; r.others = []; }
      if (q.type === 'scale5') { r.counts = [0, 0, 0, 0, 0]; r.average = null; }
      if (q.type === 'text') r.texts = [];
      let sum = 0;
      answers.forEach(function (a) {
        const v = Object.prototype.hasOwnProperty.call(a, q.id) ? a[q.id] : undefined;
        if (v === undefined || v === null) return;
        const bump = function (opt) {
          for (let i = 0; i < r.options.length; i++) if (r.options[i].option === opt) { r.options[i].count++; return; }
        };
        if (q.type === 'single' && typeof v === 'string') { r.answered++; bump(v); }
        else if (q.type === 'multi' && Array.isArray(v)) { r.answered++; v.forEach(bump); }
        else if (q.type === 'scale5' && typeof v === 'number' && v >= 1 && v <= 5) { r.answered++; r.counts[v - 1]++; sum += v; }
        else if (q.type === 'singleOther' && typeof v === 'object') {
          if (typeof v.choice === 'string') { r.answered++; bump(v.choice); }
          else if (typeof v.other === 'string') { r.answered++; r.otherCount++; if (r.others.length < SURVEY_RESULT_TEXT_MAX) r.others.push(v.other); }
        } else if (q.type === 'text' && typeof v === 'string') { r.answered++; if (r.texts.length < SURVEY_RESULT_TEXT_MAX) r.texts.push(v); }
      });
      if (q.type === 'scale5' && r.answered > 0) r.average = Math.round((sum / r.answered) * 100) / 100;
      return r;
    });
    return createJsonResponse({
      status: 'success',
      survey: { id: sv.id, title: sv.title, description: sv.description, status: sv.status },
      responseCount: answers.length,
      results: results
    });
  } catch (err) {
    return internalErrorResponse('adminSurveyResults', err);
  }
}

// ==============================================================================
// 運転整理の結果(短い形 CompactResult。src/utils/rearrange.ts)の、保存と配信
//  - 管理者の端末が、運行乱れを保存したときに、エンジンを1回動かし、その結果を、保存する(adminSaveRearrangeResult)。利用者の端末は、読むだけ(getRearrangeResult。認証なし)
//  - 入り・切り(REARRANGE_ENABLED。上のトグル)が切れているときは、保存も取得も、何もしない(取得は null)
//  - 保存先: シート「ダイヤ整理」の、2行目の1行(最新の1件だけ)。スクリプトプロパティは、1つの値が 9KB までなので、使えない(結果は、約22,000字・最大5万字未満)
//  - 解除: 保存したときの、「いま有効な運行乱れ」の印(指紋)を、一緒に持つ。読むときに、いまの運行乱れの指紋と、違えば(解除された・自動解除の時刻が来た・内容が変わった)、null を返す。
//    運行乱れの保存・取得・自動解除の仕組み(handleSetDisruptions・getStoredDisruptionsData)は、変えない
//  - 形の検査: v:1・cancelled・trains・pass・hold だけ。ほかの項目や、形の違うものは断る。大きさは5万字未満。保存したものは、文字として扱う(実行しない)
// ==============================================================================
const SHEET_REARRANGE = 'ダイヤ整理';
const REARRANGE_RESULT_HEADERS = ['保存日時', '保存日時(ms)', '運行乱れの印', '保存した側の印', '結果'];
const REARRANGE_RESULT_CACHE_KEY = 'rearrange_result_v1';
const REARRANGE_RESULT_CACHE_SECONDS = 30;
const REARRANGE_RESULT_MAX_CHARS = 50000; // 5万字未満
const REARRANGE_LIST_MAX = 2000;          // cancelled・trains・pass・hold の、それぞれの件数の上限
const REARRANGE_STOPS_PER_TRAIN_MAX = 200;
const REARRANGE_BASIS_MAX = 100;
const REARRANGE_TRAIN_NO = /^[0-9A-Za-z回_-]{1,16}$/; // 列車番号('回' で始まる回送もある)

function getOrCreateRearrangeResultSheet() {
  return getOrCreateSheetWithHeaders(SHEET_REARRANGE, REARRANGE_RESULT_HEADERS, [1, 3, 4, 5]);
}

// いま有効な運行乱れの印。平常でないものの、路線・種類・区間・遅れ・方向・連動・更新・自動解除の時刻から作る
// (自動解除の時刻を過ぎたものは、getStoredDisruptionsData が、もう返さないので、入らない)
function rearrangeDisruptionFingerprint() {
  const data = getStoredDisruptionsData();
  const active = Object.keys(data.disruptions).sort().filter(function (k) {
    const d = data.disruptions[k];
    return d && d.statusType && d.statusType !== 'normal';
  });
  if (active.length === 0) return '';
  const parts = active.map(function (k) {
    const d = data.disruptions[k];
    return [k, d.statusType, d.section || '', Number(d.maxDelayMinutes) || 0, d.targetDirection || '', d.linkToSystem !== false, d.updatedAt || '', Number(d.expiresAtTimestamp) || 0];
  });
  return signSessionPayload('rearrange:' + JSON.stringify(parts));
}

function isIntInRange(v, min, max) {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min && v <= max;
}

// 短い形の検査。問題があれば { error: 文 }。よければ { value: 整えた結果 }(受け取った項目だけを、新しく組み立てる)
function cleanRearrangeResult(r) {
  const bad = function (m) { return { error: m }; };
  if (!r || typeof r !== 'object' || Array.isArray(r)) return bad('結果の形が正しくありません。');
  const keys = Object.keys(r);
  const allowed = ['v', 'cancelled', 'trains', 'pass', 'hold'];
  if (keys.length !== allowed.length || keys.some(function (k) { return allowed.indexOf(k) < 0; })) return bad('結果の項目が正しくありません。');
  if (r.v !== 1) return bad('結果の版(v)が正しくありません。');
  const tooMany = function (a) { return !Array.isArray(a) || a.length > REARRANGE_LIST_MAX; };
  if (tooMany(r.cancelled) || tooMany(r.trains) || tooMany(r.pass) || tooMany(r.hold)) return bad('結果の件数が正しくありません。');
  const isNo = function (v) { return typeof v === 'string' && REARRANGE_TRAIN_NO.test(v); };

  const cancelled = [];
  for (let i = 0; i < r.cancelled.length; i++) {
    if (!isNo(r.cancelled[i])) return bad('運休の列車番号が正しくありません。');
    cancelled.push(r.cancelled[i]);
  }
  const trains = [];
  for (let i = 0; i < r.trains.length; i++) {
    const t = r.trains[i];
    if (!t || typeof t !== 'object' || Array.isArray(t)) return bad('列車の形が正しくありません。');
    if (Object.keys(t).some(function (k) { return ['no', 'o', 'd', 'x'].indexOf(k) < 0; })) return bad('列車の項目が正しくありません。');
    if (!isNo(t.no)) return bad('列車番号が正しくありません。');
    const e = { no: t.no };
    if (t.o !== undefined) {
      if (!isIntInRange(t.o, 0, 999)) return bad('始発の駅番号が正しくありません。');
      e.o = t.o;
    }
    if (t.d !== undefined) {
      if (!isIntInRange(t.d, 0, 999)) return bad('行先の駅番号が正しくありません。');
      e.d = t.d;
    }
    if (t.x !== undefined) {
      if (!Array.isArray(t.x) || t.x.length > REARRANGE_STOPS_PER_TRAIN_MAX) return bad('駅ごとの遅れが正しくありません。');
      e.x = [];
      for (let j = 0; j < t.x.length; j++) {
        const q = t.x[j];
        if (!Array.isArray(q) || q.length !== 3 || !isIntInRange(q[0], 0, 999) || !isIntInRange(q[1], -86400, 172800) || !isIntInRange(q[2], -86400, 172800)) {
          return bad('駅ごとの遅れが正しくありません。');
        }
        e.x.push([q[0], q[1], q[2]]);
      }
    }
    trains.push(e);
  }
  const pass = [];
  for (let i = 0; i < r.pass.length; i++) {
    const q = r.pass[i];
    if (!Array.isArray(q) || q.length !== 3 || !isNo(q[0]) || !isNo(q[1]) || !isIntInRange(q[2], 0, 999)) return bad('待避の形が正しくありません。');
    pass.push([q[0], q[1], q[2]]);
  }
  const hold = [];
  for (let i = 0; i < r.hold.length; i++) {
    const q = r.hold[i];
    if (!Array.isArray(q) || q.length !== 3 || !isNo(q[0]) || !isIntInRange(q[1], 0, 999) || !isIntInRange(q[2], 0, 86400)) return bad('待機の形が正しくありません。');
    hold.push([q[0], q[1], q[2]]);
  }
  return { value: { v: 1, cancelled: cancelled, trains: trains, pass: pass, hold: hold } };
}

// 保存してある結果(最新の1件)を読む。無ければ null。30秒だけ覚える
function readStoredRearrangeResult() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(REARRANGE_RESULT_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (ignored) {
      // 覚えが壊れていたら、シートから読む
    }
  }
  const sheet = getOrCreateRearrangeResultSheet();
  let stored = null;
  if (sheet.getLastRow() >= 2) {
    const v = sheet.getRange(2, 1, 1, REARRANGE_RESULT_HEADERS.length).getValues()[0];
    if (v[2] && v[4]) stored = { savedAt: Number(v[1]) || 0, fingerprint: String(v[2]), json: String(v[4]) };
  }
  try {
    cache.put(REARRANGE_RESULT_CACHE_KEY, JSON.stringify(stored || { none: true }), REARRANGE_RESULT_CACHE_SECONDS);
  } catch (ignored) {
    // 大きすぎて覚えられなくても、読み出しは続ける
  }
  return stored;
}

// 公開用: 保存された結果を返す(認証なし)。無い・解除された(運行乱れの印が、保存したときと違う)・入り・切りが切れているときは、null
function handleGetRearrangeResult() {
  try {
    if (!readRearrangeEnabled()) return createJsonResponse({ status: 'success', result: null });
    const stored = readStoredRearrangeResult();
    if (!stored || stored.none) return createJsonResponse({ status: 'success', result: null });
    const fingerprint = rearrangeDisruptionFingerprint();
    if (!fingerprint || fingerprint !== stored.fingerprint) return createJsonResponse({ status: 'success', result: null });
    let result = null;
    try {
      result = JSON.parse(stored.json);
    } catch (err) {
      result = null; // 壊れた保存は、返さない
    }
    return createJsonResponse({ status: 'success', result: result });
  } catch (err) {
    return internalErrorResponse('getRearrangeResult', err);
  }
}

// 管理用: 結果を保存する(最新の1件だけ。前のものは、置き換える)。result が null のときは、保存してある結果を消す
//  basedOn: 保存する側が、元にした運行乱れを識別するための印(任意。100文字まで。台帳にだけ残す)
function handleAdminSaveRearrangeResult(adminToken, result, basedOn) {
  const denied = adminTokenErrorResponse(checkAdminToken(adminToken));
  if (denied) return denied;
  const invalid = function (message) { return createJsonResponse({ status: 'error', code: 'invalid', message: message }); };
  let enabled;
  try {
    enabled = readRearrangeEnabled();
  } catch (err) {
    return internalErrorResponse('adminSaveRearrangeResult', err);
  }
  if (!enabled) return createJsonResponse({ status: 'error', code: 'disabled', message: '運転整理は、いま、切れています。' });
  if (basedOn !== undefined && basedOn !== null && (typeof basedOn !== 'string' || basedOn.length > REARRANGE_BASIS_MAX)) {
    return invalid('元にした運行乱れの印が正しくありません(' + REARRANGE_BASIS_MAX + ' 文字までの文字)。');
  }
  const clearing = result === null;
  let json = '';
  if (!clearing) {
    const cleaned = cleanRearrangeResult(result);
    if (cleaned.error) return invalid(cleaned.error);
    json = JSON.stringify(cleaned.value);
    if (json.length >= REARRANGE_RESULT_MAX_CHARS) {
      return createJsonResponse({ status: 'error', code: 'too_large', message: '結果が大きすぎます(5万字未満)。' });
    }
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return createJsonResponse({ status: 'error', code: 'busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    const sheet = getOrCreateRearrangeResultSheet();
    let row;
    if (clearing) {
      row = ['', '', '', '', ''];
    } else {
      // 元にする運行乱れが、いま、無ければ、保存しない(解除されたあとに、遅れて届いた結果を、残さない)
      const fingerprint = rearrangeDisruptionFingerprint();
      if (!fingerprint) return createJsonResponse({ status: 'error', code: 'no_disruption', message: 'いま有効な運行乱れが、保存されていません。先に運行乱れを保存してください。' });
      row = [nowText(), Date.now(), fingerprint, sheetSafe(basedOn || ''), sheetSafe(json)];
    }
    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, 1, REARRANGE_RESULT_HEADERS.length).setValues([row]);
    } else if (!clearing) {
      sheet.appendRow(row);
    }
    CacheService.getScriptCache().remove(REARRANGE_RESULT_CACHE_KEY); // 切り替えを、すぐ反映する
    return createJsonResponse({ status: 'success', saved: !clearing });
  } catch (err) {
    return internalErrorResponse('adminSaveRearrangeResult', err);
  } finally {
    lock.releaseLock();
  }
}

/**
 * パスワード規則のサーバー側チェック(クライアントと同じ条件)
 */
function validatePasswordServer(pw) {
  if (typeof pw !== 'string') return 'パスワードを入力してください。';
  if (pw.length < MIN_PASSWORD_LENGTH) return 'パスワードは' + MIN_PASSWORD_LENGTH + '文字以上で入力してください。';
  if (pw.length > MAX_PASSWORD_LENGTH) return 'パスワードは' + MAX_PASSWORD_LENGTH + '文字以内で入力してください。';
  if (!/[a-z]/.test(pw)) return 'パスワードには英字の小文字を1文字以上含めてください。';
  if (!/[A-Z]/.test(pw)) return 'パスワードには英字の大文字を1文字以上含めてください。';
  if (!/[0-9]/.test(pw)) return 'パスワードには数字を1文字以上含めてください。';
  if (!/[!-\/:-@\[-`{-~]/.test(pw)) return 'パスワードには記号を1文字以上含めてください。';
  return null;
}

// 入力の長さの上限(メールは RFC の最大。画面の入力欄の maxLength も、同じ数字)
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8; // 新規登録のときだけ。すでにある会員のログインは、文字数では断らない
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 30;

function normalizeLoginEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

// ログイン・アカウント削除に渡された、メールとパスワードが、受け付けられる形か(文字で、空でなく、長すぎない)
function isAcceptableCredentials(email, password) {
  return email !== '' && email.length <= MAX_EMAIL_LENGTH &&
    typeof password === 'string' && password.length > 0 && password.length <= MAX_PASSWORD_LENGTH;
}

function wrongCredentialsResponse() {
  return createJsonResponse({ status: 'error', message: 'メールアドレスまたはパスワードが正しくありません。' });
}

function loginBusyResponse() {
  return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
}

// ログイン失敗の回数制限(同一メールで10分間に5回まで)
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_SECONDS = 600;

function loginFailureKey(email) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'login_fail:' + email, Utilities.Charset.UTF_8);
  return 'login_fail_' + Utilities.base64EncodeWebSafe(digest);
}

function isLoginLocked(email) {
  const count = Number(CacheService.getScriptCache().get(loginFailureKey(email)) || 0);
  return count >= LOGIN_MAX_FAILURES;
}

// パスワードを確かめる前に、試す回数を1つ確保する。'ok' | 'locked' | 'busy'
// 数えるところは、ロックの中(読む→足す→書く)。同時に送られても、数え漏れず、5回を超えて試せない。
// 成功したら、clearLoginFailures で消す。止まっているときは、ロックを待たずに断る(連打でロックを塞がせない)
function reserveLoginAttempt(email) {
  return reserveCounter(loginFailureKey(email), LOGIN_MAX_FAILURES, LOGIN_LOCK_SECONDS);
}

// 試す回数を1つ確保する共通の数え方。'ok' | 'locked' | 'busy'。数えるところは、ロックの中
function reserveCounter(key, max, seconds) {
  const cache = CacheService.getScriptCache();
  if (Number(cache.get(key) || 0) >= max) return 'locked';
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(3000);
  } catch (err) {
    return 'busy';
  }
  try {
    const count = Number(cache.get(key) || 0);
    if (count >= max) return 'locked';
    cache.put(key, String(count + 1), seconds);
    return 'ok';
  } finally {
    lock.releaseLock();
  }
}

function clearLoginFailures(email) {
  CacheService.getScriptCache().remove(loginFailureKey(email));
}

function loginLockedResponse() {
  return createJsonResponse({ status: 'error', message: 'ログインの失敗が続いたため、しばらくしてからお試しください(約10分)。' });
}

/**
 * JSONレスポンスユーティリティ
 */
function createJsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==============================================================================
// NIZAKI 2.0: アカウントのデータ(ポイント・クーポン・ミステリー・予約の履歴)をクラウドで持つ
// 公開前のアプリは、これらの処理を呼ばない。createReservation / cancelReservation も、
// 公開後のアプリが awardPoints: true を付けたときだけ、ポイント台帳に触れる。
// ==============================================================================
const SHEET_POINTS = 'ポイント台帳';
const POINT_HEADERS = ['日時', '会員ID', '種別', '名札', 'ポイント', 'タイトル'];
const SHEET_USED_COUPONS = '使用済みクーポン';
const USED_COUPON_HEADERS = ['会員ID', 'コード', '日時'];
const SHEET_MYSTERY = 'ミステリー進行';
const MYSTERY_HEADERS = ['会員ID', '解放した幕', 'スタンプ', '制覇', '更新日時'];
// 公開記念イベントに参加した時刻(会員ごとに1行。最初の参加だけ)。ポイント・名札には関係しない
const SHEET_EVENT_JOIN = 'イベント参加';
const EVENT_JOIN_HEADERS = ['会員ID', 'イベント', '参加時刻(ms)', '日時'];
const EVENT_TARE_ID = 'tare';

const MIGRATION_POINT_CAP = 3000; // 端末のポイントを引き継ぐ上限
const WELCOME_POINTS = 500;
const MYSTERY_STAGE_COUNT = 3;
// 1回限りのイベント報酬(アカウントごとに1回。名札は 'event:' + id)
const EVENT_REWARD_TABLE = {
  stage1: { points: 150, title: '神埼奇譚 第1幕解明報奨' },
  stage2: { points: 150, title: '神埼奇譚 第2幕解明報奨' },
  stage3: { points: 150, title: '神埼奇譚 第3幕解明報奨' },
  mashin: { points: 300, title: 'ミステリートレイン完全制覇' },
  launch2: { points: 300, title: 'NIZAKI 2.0 公開記念ボーナス' }
};
const RESERVATION_POINT_RATE = 0.03; // レギュラーの還元率(上のランクは MEMBER_RANKS)
const RESERVATION_POINT_MIN = 50;
// 申告の金額を信じすぎないための上限(ポイントの決まりは変えない。ふつうの予約は、ここに届かない)
const POINT_BASIS_CAP = 100000;          // 1つの予約で、ポイントを計算する合計金額の上限
const DAILY_RESERVATION_POINT_CAP = 10000; // 1会員が、予約で付くポイントを、1日(日本時間)に受け取れる上限
const MAX_ACTIVE_RESERVATIONS = 20;       // 1会員の、まだ乗っていない(取消でない)予約の上限
const MAX_ACTIVE_PER_MEMBER = 2;           // 1会員の、未終了(取消でない・到着時刻がまだ先)の予約の数。新しい予約は、これを超えるときは受けない。断りの文(ご予約は2件までです)も、これに合わせる
// 再デプロイのあとに、止めたいときの保険(false にすると、その判定をしない)。公開後のアプリ(awardPoints: true)の予約だけが対象
var ENFORCE_ONE_ACTIVE = true;           // 同じ会員の未終了の予約は、MAX_ACTIVE_PER_MEMBER 件まで
var ENFORCE_SEAT_CONFLICT = true;        // 同じ日・同じ列車・同じ号車・同じ席で、区間が重なる予約は、ほかの会員も含めて断る
// 1回の注文(予約・デリバリーの追加)の上限。超える申告は、予約の保存ごと断る(画面にも同じ上限を置く)
const MAX_ORDER_TOTAL = 100000; // 合計金額(N-POINTで払った分を含む)
const MAX_SEATS = 6;            // 1つの予約の座席の数(人数)
const MAX_ITEM_QUANTITY = 9;    // 1商品の個数
const MAX_ORDER_QUANTITY = 20;  // 1注文の個数の合計
const HISTORY_LIMIT = 30;
const ORDER_HISTORY_LIMIT = 30;
const RIDE_LOG_LIMIT = 500; // マイレージ・乗車記録に使う、乗車済みの予約の上限(新しい順)
// ポイントの付与コード(アプリのソースには置かず、ここだけに持つ)
const POINT_CODE_TABLE = {
  GIVE300: { points: 300, title: '【ミステリー制覇特典】消えた試運転列車の謎' }
};
const VALID_COUPON_CODES = ['AYAMI300', 'DISH20'];

function cellText(v, pattern) {
  return v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', pattern || 'yyyy/MM/dd HH:mm:ss') : String(v === undefined || v === null ? '' : v);
}

function nowText() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
}

function getOrCreateSheetWithHeaders(name, headers, textColumns) {
  const ss = getDataSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setBackground('#5B21B6').setFontColor('#FFFFFF').setFontWeight('bold');
    // 日時などを、シートが日付に変えてしまわないよう、文字のまま保つ
    (textColumns || []).forEach(function (c) { sheet.getRange(1, c, 1000, 1).setNumberFormat('@'); });
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function authMember(sessionToken) {
  const memberId = verifySessionToken(sessionToken);
  if (!memberId) {
    return { error: createJsonResponse({ status: 'error', code: 'session', message: 'ログインの有効期限が切れています。もう一度ログインしてください。' }) };
  }
  if (!findMemberById(memberId)) {
    return { error: createJsonResponse({ status: 'error', message: '会員情報が見つかりません。' }) };
  }
  return { memberId: memberId };
}

function notSyncedYetResponse() {
  return createJsonResponse({ status: 'error', message: '最初の同期が終わっていません。少し待って、もう一度お試しください。' });
}

function withScriptLock(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return createJsonResponse({ status: 'error', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// ---- ポイント台帳 ----
function readMemberPoints(memberId) {
  const sheet = getOrCreateSheetWithHeaders(SHEET_POINTS, POINT_HEADERS, [1]);
  const data = sheet.getDataRange().getValues();
  const rows = [];
  const keys = {};
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]) !== memberId) continue;
    const row = {
      ts: cellText(data[i][0]),
      kind: String(data[i][2]),
      key: String(data[i][3]),
      points: Number(data[i][4]) || 0,
      title: String(data[i][5])
    };
    rows.push(row);
    keys[row.key] = row;
  }
  return { sheet: sheet, rows: rows, keys: keys };
}

// 同じ会員・同じ名札は、1つだけ。すでにあれば、何もしない(二重に付かない)。呼ぶ側が、ロックを持っていること
function addPointEntry(ledger, memberId, kind, key, points, title) {
  if (ledger.keys[key]) return false;
  const ts = nowText();
  ledger.sheet.appendRow([ts, memberId, kind, sheetSafe(key), points, sheetSafe(title)]);
  const row = { ts: ts, kind: kind, key: key, points: points, title: title };
  ledger.rows.push(row);
  ledger.keys[key] = row;
  return true;
}

function ledgerBalance(ledger) {
  let total = 0;
  ledger.rows.forEach(function (r) { total += r.points; });
  return Math.max(0, total);
}

function normalizePointCodeServer(raw) {
  return String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase().replace(/[\s_-]/g, '');
}

// 公開(2026-11-01 0:00 日本時間)より前は、受け取れない報酬。サーバーの時刻で見る(開始は、claimEventTare と同じ
// eventTareStartMs。スクリプトプロパティ EVENT_TARE_START_MS で前にずらせる)。終わりの日は、サーバーでは見ない
const EVENT_REWARDS_OPEN_AT_LAUNCH = ['launch2'];

function isEventRewardOpen(id) {
  return EVENT_REWARDS_OPEN_AT_LAUNCH.indexOf(id) === -1 || nowMs() >= eventTareStartMs();
}

function eventRewardsFrom(local) {
  const out = [];
  const arr = local && Array.isArray(local.eventRewards) ? local.eventRewards : [];
  arr.forEach(function (v) {
    const id = String(v);
    // 公開前は、端末の申告でも、受け取り済みの印でも、公開記念ボーナスを扱わない
    if (EVENT_REWARD_TABLE[id] && isEventRewardOpen(id) && out.indexOf(id) === -1) out.push(id);
  });
  return out;
}

function redeemedCodesFrom(local) {
  const out = [];
  const arr = local && Array.isArray(local.redeemedCodes) ? local.redeemedCodes : [];
  arr.forEach(function (v) {
    const code = normalizePointCodeServer(v);
    if (POINT_CODE_TABLE[code] && out.indexOf(code) === -1) out.push(code);
  });
  return out;
}

function usedCouponsFrom(local) {
  const out = [];
  const arr = local && Array.isArray(local.usedCoupons) ? local.usedCoupons : [];
  arr.forEach(function (v) {
    const code = normalizePointCodeServer(v);
    if (VALID_COUPON_CODES.indexOf(code) !== -1 && out.indexOf(code) === -1) out.push(code);
  });
  return out;
}

// 初めてのとき1回だけ: 端末のポイントがあれば、上限つきで引き継ぐ。無ければ、ウェルカムボーナス
function ensureAccountInitialized(ledger, memberId, local) {
  if (ledger.keys['welcome'] || ledger.keys['migration']) return;
  const raw = local && typeof local.balance === 'number' && isFinite(local.balance) && local.balance >= 0 ? Math.floor(local.balance) : null;
  if (raw === null) {
    addPointEntry(ledger, memberId, 'welcome', 'welcome', WELCOME_POINTS, 'NIZAKI ID 新規登録ウェルカムボーナス');
    return;
  }
  const credited = Math.min(raw, MIGRATION_POINT_CAP);
  const note = raw > MIGRATION_POINT_CAP ? '(申告' + raw + 'pt・上限適用)' : '(申告' + raw + 'pt)';
  addPointEntry(ledger, memberId, 'migration', 'migration', credited, '端末のポイントの引き継ぎ' + note);
  // 端末の残高にすでに含まれている1回限りの報酬は、重ねて付かないよう、0ptの印だけを残す
  eventRewardsFrom(local).forEach(function (id) {
    addPointEntry(ledger, memberId, 'event', 'event:' + id, 0, '引き継ぎ済み: ' + EVENT_REWARD_TABLE[id].title);
  });
  redeemedCodesFrom(local).forEach(function (code) {
    addPointEntry(ledger, memberId, 'code', 'code:' + code, 0, '引き継ぎ済み: コード' + code);
  });
}

// 2台目以降の端末などで、まだ台帳にない1回限りの報酬を、サーバーの金額で付ける(残高は、引き継がない)
function mergeLocalClaims(ledger, memberId, local) {
  if (!local) return;
  eventRewardsFrom(local).forEach(function (id) {
    addPointEntry(ledger, memberId, 'event', 'event:' + id, EVENT_REWARD_TABLE[id].points, EVENT_REWARD_TABLE[id].title);
  });
  redeemedCodesFrom(local).forEach(function (code) {
    addPointEntry(ledger, memberId, 'code', 'code:' + code, POINT_CODE_TABLE[code].points, POINT_CODE_TABLE[code].title);
  });
}

// ---- 使用済みクーポン ----
function readMemberCoupons(memberId) {
  const sheet = getOrCreateSheetWithHeaders(SHEET_USED_COUPONS, USED_COUPON_HEADERS, [3]);
  const data = sheet.getDataRange().getValues();
  const codes = [];
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === memberId) codes.push(String(data[i][1]));
  }
  return { sheet: sheet, codes: codes };
}

function addUsedCoupon(cs, memberId, code) {
  if (cs.codes.indexOf(code) !== -1) return false;
  cs.sheet.appendRow([memberId, code, nowText()]);
  cs.codes.push(code);
  return true;
}

// ---- ミステリー進行(先へ進むときだけ書き換える) ----
function sanitizeMystery(p) {
  const stage = p && Math.floor(Number(p.stage)) >= 1 ? Math.min(Math.floor(Number(p.stage)), MYSTERY_STAGE_COUNT) : 1;
  const stamps = [];
  (p && Array.isArray(p.stamps) ? p.stamps : []).forEach(function (s) {
    const n = s ? Math.floor(Number(s.stageNumber)) : 0;
    if (n >= 1 && n <= MYSTERY_STAGE_COUNT && !stamps.some(function (x) { return x.stageNumber === n; })) {
      stamps.push({
        stageNumber: n,
        stationId: limitText(s.stationId, 30),
        stationName: limitText(s.stationName, 30),
        stampedAt: limitText(s.stampedAt, 40)
      });
    }
  });
  return { stage: stage, stamps: stamps, cleared: !!(p && p.cleared) };
}

function readMemberMystery(memberId) {
  const sheet = getOrCreateSheetWithHeaders(SHEET_MYSTERY, MYSTERY_HEADERS, [5]);
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) !== memberId) continue;
    let stamps = [];
    try { stamps = JSON.parse(String(data[i][2] || '[]')); } catch (err) { stamps = []; }
    const m = sanitizeMystery({ stage: data[i][1], stamps: stamps, cleared: String(data[i][3]) === 'true' || data[i][3] === true });
    m.row = i + 1;
    m.sheet = sheet;
    return m;
  }
  return { stage: 1, stamps: [], cleared: false, row: -1, sheet: sheet };
}

function mergeMystery(memberId, localProgress) {
  const current = readMemberMystery(memberId);
  if (!localProgress) return current;
  const incoming = sanitizeMystery(localProgress);
  const stamps = current.stamps.slice();
  incoming.stamps.forEach(function (s) {
    if (!stamps.some(function (x) { return x.stageNumber === s.stageNumber; })) stamps.push(s);
  });
  stamps.sort(function (a, b) { return a.stageNumber - b.stageNumber; });
  const merged = {
    stage: Math.max(current.stage, incoming.stage),
    stamps: stamps,
    cleared: current.cleared || incoming.cleared
  };
  const changed = merged.stage !== current.stage || merged.cleared !== current.cleared || merged.stamps.length !== current.stamps.length;
  if (changed || current.row === -1) {
    const values = [memberId, merged.stage, JSON.stringify(merged.stamps), merged.cleared ? 'true' : 'false', nowText()];
    if (current.row === -1) {
      current.sheet.appendRow(values);
    } else {
      current.sheet.getRange(current.row, 1, 1, values.length).setValues([values]);
    }
  }
  merged.sheet = current.sheet;
  merged.row = current.row;
  return merged;
}

// ---- 予約の履歴(予約台帳から作る) ----
function readMemberOrders(memberId) {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  const col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  const orders = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[col['会員ID']]) !== memberId) continue;
    const cancelled = String(row[col['ステータス']]) === 'キャンセル';
    const finished = cancelled || isReservationRowExpired(headers, row);
    if (!finished) continue; // まだ乗っていない予約は、履歴に含めない
    let detail = { items: [], itemDiscount: 0 };
    if (col['明細'] !== undefined && row[col['明細']]) {
      try { detail = JSON.parse(String(row[col['明細']])); } catch (err) { detail = { items: [], itemDiscount: 0 }; }
    }
    const items = Array.isArray(detail.items) ? detail.items : [];
    const itemDiscount = Number(detail.itemDiscount) || 0;
    const itemsTotal = items.reduce(function (sum, it) { return sum + (Number(it.price) || 0) * (Number(it.quantity) || 0); }, 0);
    const total = Number(row[col['合計金額']]) || 0;
    orders.push({
      orderId: String(row[col['予約番号']]),
      trainName: String(row[col['列車名']]),
      carNo: Number(row[col['号車']]) || 0,
      seatNo: String(row[col['座席番号']]),
      seatType: String(row[col['席種']]),
      boardingStation: String(row[col['乗車駅']]),
      destinationStation: String(row[col['降車駅']]),
      departureTime: cellText(row[col['出発時刻']], 'HH:mm'),
      arrivalTime: cellText(row[col['到着時刻']], 'HH:mm'),
      reservedDate: cellText(row[col['予約日']], 'yyyy-MM-dd'),
      // 合計金額は、N-POINT で払った分を引いたあとの額。N-POINT で払った分(特急券でもデリバリーでも)を足し戻して、特急券の金額にする
      ticketPrice: Math.max(0, total + itemDiscount + (Number(detail.pointsUsed) || 0) - itemsTotal),
      items: items,
      itemDiscount: itemDiscount,
      result: cancelled ? 'cancelled' : 'completed',
      sortKey: cellText(row[col['予約日時']])
    });
  }
  orders.sort(function (a, b) { return a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0; });
  return orders.slice(0, ORDER_HISTORY_LIMIT).map(function (o) { delete o.sortKey; return o; });
}

// 乗車記録・マイレージ用: 乗車済み(到着時刻をすぎた、キャンセルでない)の予約を、新しい順に、必要な項目だけ返す
function readMemberRides(memberId) {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  const col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  const rides = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[col['会員ID']]) !== memberId) continue;
    if (String(row[col['ステータス']]) === 'キャンセル') continue;
    if (!isReservationRowExpired(headers, row)) continue;
    rides.push({
      orderId: String(row[col['予約番号']]),
      trainName: String(row[col['列車名']]),
      boardingStation: String(row[col['乗車駅']]),
      destinationStation: String(row[col['降車駅']]),
      reservedDate: cellText(row[col['予約日']], 'yyyy-MM-dd'),
      departureTime: cellText(row[col['出発時刻']], 'HH:mm'),
      seatType: String(row[col['席種']]),
      // 合計金額は、N-POINT で払った分を引いたあとの額。足し戻して、払う前の額にする(マイレージの記録の金額)
      totalPrice: (Number(row[col['合計金額']]) || 0) + readPointsUsed(col['明細'] !== undefined ? row[col['明細']] : ''),
      sortKey: cellText(row[col['予約日時']])
    });
  }
  rides.sort(function (a, b) { return a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0; });
  return rides.slice(0, RIDE_LOG_LIMIT).map(function (r) { delete r.sortKey; return r; });
}

// 「今日の一駅」を受け取った日の一覧(台帳の名札 daily:日付 から)。「訪れた駅」に数える。どの駅かは、アプリが日付から決める
function dailyStationDates(ledger) {
  return Object.keys(ledger.keys)
    .filter(function (k) { return /^daily:\d{4}-\d{2}-\d{2}$/.test(k); })
    .map(function (k) { return k.slice(6); })
    .sort();
}

function buildAccountData(memberId, ledger, coupons, mystery, mileage) {
  const today = jstDateKey();
  return {
    initialized: true,
    migrated: !!ledger.keys['migration'],
    balance: ledgerBalance(ledger),
    history: ledger.rows.filter(function (r) { return r.kind !== 'rankbase'; }).slice(-HISTORY_LIMIT).reverse().map(function (r) {
      return { date: r.ts, title: r.title, points: r.points, kind: r.kind };
    }),
    usedCoupons: coupons.codes.slice(),
    claimedEvents: Object.keys(ledger.keys).filter(function (k) { return k.indexOf('event:') === 0; }).map(function (k) { return k.slice(6); }),
    eventTareCleared: !!ledger.keys[EVENT_TARE_KEY],
    eventTareJoinedAt: readEventJoinedAt(memberId),
    dailyStation: { date: today, claimed: !!ledger.keys['daily:' + today] },
    dailyStationDates: dailyStationDates(ledger),
    mystery: { stage: mystery.stage, stamps: mystery.stamps, cleared: mystery.cleared },
    orders: readMemberOrders(memberId),
    rides: readMemberRides(memberId),
    mileageRank: mileage
  };
}

// ---- マイレージのランク(累計の営業キロだけで決める) ----
// 距離は、この台帳(予約台帳)の乗車済みの予約から、サーバーが数える。端末が送る距離・ランクは使わない。
// 境目と還元率は、アプリの src/utils/mileage.ts の RANKS と同じにする(tests/rank.test.ts が見張る)。
const MEMBER_RANKS = [
  { id: 'regular', name: 'レギュラー', km: 0, percent: 3, bonus: 0 },
  { id: 'silver', name: 'シルバー', km: 300, percent: 4, bonus: 100 },
  { id: 'gold', name: 'ゴールド', km: 800, percent: 5, bonus: 300 },
  { id: 'platinum', name: 'プラチナ', km: 2000, percent: 6, bonus: 500 },
  { id: 'diamond', name: 'ダイヤモンド', km: 5000, percent: 7, bonus: 1000 },
];
const RANK_MEMORIAL_POINTS = 300; // ランク改定の記念(改定より前に登録した会員に、1回だけ)
// 改定の時点(ミリ秒)。この版のサーバーが、最初に同期を受けたときに、1回だけ書く
const RANK_REVISION_PROPERTY = 'RANK_REVISION_AT_MS';

// 駅ごとの営業キロ(アプリのダイヤ public/data/dia-2/master-tk.json と同じ。並びは、アプリが路線を探す順)
const RIDE_LINE_KM = {
  Y: [['東京', 0], ['浅草', 5], ['北千住', 8.6], ['足立', 10.2], ['草加', 18.9], ['越谷レイクタウン', 24.5], ['七光台', 35.4], ['北春日部', 45.4], ['地下鉄岩槻', 51.9], ['蓮田', 56.9], ['丸山', 65.1], ['大宮', 67.6], ['朝霞台', 78.4], ['新座', 81.6], ['ひばりヶ丘', 87.4], ['田無', 90.2], ['武蔵境', 93.1], ['中三鷹', 95.5], ['調布', 99.2], ['生田', 103.4], ['溝の口', 110.1], ['新横浜', 120.4], ['横浜', 125.1]],
  NI: [['東京', 0], ['新橋', 1.8], ['品川', 6.5], ['大井町', 8.9], ['平和島', 12.1], ['地下鉄蒲田', 14.6], ['川崎', 18.5], ['鶴見', 21.7], ['横浜', 28.7]],
  SC: [['東京', 0], ['南千住', 6.5], ['北千住', 8.4], ['綾瀬', 11], ['松戸', 19], ['柏', 29.6], ['七光台', 45.8], ['春日部', 55.4], ['地下鉄岩槻', 61.9], ['大宮公園', 68.1], ['大宮', 70.2], ['さいたま新都心', 71.9], ['南浦和', 78.2], ['川口', 84.9], ['赤羽', 87.5], ['志村坂上', 89.8], ['上板橋', 92], ['小竹向原', 94.3], ['池袋', 97.5], ['新宿', 101.9]],
  TC: [['松戸', 0], ['新松戸', 5], ['松が丘', 8], ['柏', 11.1], ['守谷', 21.2], ['谷井田', 26.7], ['森の里', 32.7], ['荒川沖', 39.5], ['土浦', 45.9], ['高浜', 58.3], ['茨城空港', 69.8], ['鹿島旭', 79.4], ['大洗', 90.4], ['那珂湊', 94.4], ['平磯', 96.7], ['ひたちなか海浜公園', 101.8], ['久慈川', 110.7], ['大甕', 113.8], ['東大沼', 117], ['多賀', 119.1], ['会瀬', 122.4], ['日立', 124.2]],
  TK: [['大宮', 0], ['羽貫', 11.1], ['加須', 24], ['古河', 37], ['八俣', 47.7], ['下妻', 60.4], ['騰波ノ江', 65.1], ['新治', 80.8], ['栃木県総合運動公園', 106.6], ['群馬製作所', 109.7], ['宇都宮', 113.1], ['清原', 120.7], ['高根沢', 127.8]],
};
const RIDE_LOOP_KM = { SC: 108.1 }; // 環状線の一周(短く着く向きの距離を使う)
const RIDE_EXPRESS_LINE = { '特急あやみ': 'SC', '特急Nライナー': 'Y', '特急すみかぜ': 'TK' };
// 元日の臨時特急の、大洗までの営業キロ(アプリの src/utils/newYearTrain.ts の KM_TO_OARAI と同じ)
const RIDE_NEW_YEAR_PREFIX = '臨時特急 初日の出';
const RIDE_NEW_YEAR_KM = { '宇都宮': 254.7, '古河': 178.6, '大宮': 141.6, '春日部': 126.8, '柏': 101, '横浜': 138.1, '川崎': 127.9, '品川': 115.9, '新宿': 115.6, '東京': 109.4, '北千住': 101, '松戸': 90.4, '土浦': 44.5 };

function rideStationName(v) {
  return String(v === undefined || v === null ? '' : v).replace(/駅$/, '').replace(/（.*?）/g, '').trim();
}

function stationsDistanceKm(stations, from, to, loopKm) {
  let a = -1;
  let b = -1;
  for (let i = 0; i < stations.length; i++) {
    if (stations[i][0] === from) a = i;
    if (stations[i][0] === to) b = i;
  }
  if (a < 0 || b < 0 || a === b) return 0;
  const d = Math.abs(stations[b][1] - stations[a][1]);
  return loopKm ? Math.min(d, loopKm - d) : d;
}

// 特急めぐり(東京〜日立の直通): 埼千環状線の東京〜松戸と、土浦線をつないだ並び
function meguriStations() {
  const sc = RIDE_LINE_KM.SC;
  const tc = RIDE_LINE_KM.TC;
  let j = 0;
  while (sc[j][0] !== '松戸') j++;
  return sc.slice(0, j + 1).concat(tc.slice(1).map(function (s) { return [s[0], s[1] + sc[j][1]]; }));
}

// 1回の乗車の営業キロ。アプリの computeMileage と同じ数え方
function rideDistanceKm(trainName, boarding, destination) {
  const name = String(trainName === undefined || trainName === null ? '' : trainName);
  const from = rideStationName(boarding);
  const to = rideStationName(destination);
  let km = 0;
  if (name.indexOf(RIDE_NEW_YEAR_PREFIX) === 0) {
    km = Object.prototype.hasOwnProperty.call(RIDE_NEW_YEAR_KM, from) ? RIDE_NEW_YEAR_KM[from] : 0;
  } else if (name.indexOf('特急めぐり') === 0) {
    km = stationsDistanceKm(meguriStations(), from, to);
  } else {
    Object.keys(RIDE_EXPRESS_LINE).forEach(function (label) {
      if (name.indexOf(label) === 0) km = stationsDistanceKm(RIDE_LINE_KM[RIDE_EXPRESS_LINE[label]], from, to, RIDE_LOOP_KM[RIDE_EXPRESS_LINE[label]]);
    });
  }
  const codes = Object.keys(RIDE_LINE_KM);
  for (let i = 0; !km && i < codes.length; i++) km = stationsDistanceKm(RIDE_LINE_KM[codes[i]], from, to, RIDE_LOOP_KM[codes[i]]);
  return Math.round(km * 10) / 10;
}

// '2026/12/25 10:00:00'(日本時間)を、ミリ秒にする。読めなければ null
function jstTextMs(text) {
  const m = /^(\d{4})[\/-](\d{2})[\/-](\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(text || ''));
  return m ? Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + '+09:00') : null;
}

// ランクに数える乗車(予約台帳の行から)。取消と、到着前の予約は数えない。
// 列車・区間・日付は「初回の内容」(あれば)を見る(あとから書き換えて、距離を伸ばせないように)。到着のあとに初めて登録された予約も数えない
function rankRidesFrom(headers, data, memberId) {
  const col = {};
  headers.forEach(function (h, i) { col[h] = i; });
  const rides = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[col['会員ID']]) !== memberId) continue;
    if (String(row[col['ステータス']]) === 'キャンセル') continue;
    if (!isReservationRowExpired(headers, row)) continue;
    let first = null;
    if (col['初回の内容'] !== undefined && row[col['初回の内容']]) {
      try { first = JSON.parse(String(row[col['初回の内容']])); } catch (err) { first = null; }
    }
    if (!first) {
      first = {
        train: row[col['列車名']], from: row[col['乗車駅']], to: row[col['降車駅']],
        date: cellText(row[col['予約日']], 'yyyy-MM-dd'), dep: cellText(row[col['出発時刻']], 'HH:mm')
      };
    }
    const arrivedAt = reservationArrivalMs(String(first.date), String(first.dep), cellText(row[col['到着時刻']], 'HH:mm'));
    if (arrivedAt === null || Date.now() < arrivedAt) continue;
    const registeredAt = col['初回登録日時'] !== undefined ? jstTextMs(cellText(row[col['初回登録日時']])) : null;
    if (registeredAt !== null && registeredAt > arrivedAt) continue;
    rides.push({ km: rideDistanceKm(first.train, first.from, first.to), arrivedAt: arrivedAt });
  }
  return rides;
}

function readRankRides(memberId) {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  return data.length <= 1 ? [] : rankRidesFrom(data[0], data, memberId);
}

function totalRideKm(rides) {
  return Math.round(rides.reduce(function (sum, r) { return sum + r.km; }, 0) * 10) / 10;
}

function rankIndexFor(km) {
  let index = 0;
  for (let i = 1; i < MEMBER_RANKS.length; i++) {
    if (km >= MEMBER_RANKS[i].km) index = i;
  }
  return index;
}

function mileageSummary(rides) {
  const km = totalRideKm(rides);
  const rank = MEMBER_RANKS[rankIndexFor(km)];
  return { km: km, rank: rank.name, percent: rank.percent };
}

function rankRevisionAtMs() {
  const props = PropertiesService.getScriptProperties();
  const saved = Number(props.getProperty(RANK_REVISION_PROPERTY));
  if (saved > 0) return saved;
  const now = nowMs();
  props.setProperty(RANK_REVISION_PROPERTY, String(now));
  return now;
}

// 記念ポイントと、ランクアップボーナス。どれも、台帳の名札で1回だけ(呼ぶ側が、ロックを持っていること)。
// 改定の時点のランクは「基準」として台帳に1回だけ残し(0pt。画面の履歴には出さない)、それより上に上がった分だけ配る
function grantRankRewards(ledger, memberId, rides) {
  const revisionAt = rankRevisionAtMs();
  const member = findMemberById(memberId);
  const registeredAt = member ? jstTextMs(member.registeredAt) : null;
  // 登録日時が読めない行は、古い会員(改定より前)として扱う
  if (member && (registeredAt === null || registeredAt < revisionAt)) {
    addPointEntry(ledger, memberId, 'rank', 'rank:memorial', RANK_MEMORIAL_POINTS, 'ランク改定記念');
  }
  const baseIndex = rankIndexFor(totalRideKm(rides.filter(function (r) { return r.arrivedAt < revisionAt; })));
  addPointEntry(ledger, memberId, 'rankbase', 'rank:base', 0, String(baseIndex));
  const base = Number(ledger.keys['rank:base'].title);
  const current = rankIndexFor(totalRideKm(rides));
  for (let i = base + 1; i <= current; i++) {
    const rank = MEMBER_RANKS[i];
    addPointEntry(ledger, memberId, 'rank', 'rank:up:' + rank.id, rank.bonus, rank.name + 'ランクアップボーナス');
  }
}

// ---- 公開されるAPI ----

/**
 * ログインしたとき・画面を開いたときに呼ぶ。初めてなら、端末のデータを1回だけ引き継ぐ(無ければウェルカムボーナス)。
 * 2回目以降は、端末のデータのうち、まだ台帳にない1回限りの報酬・使用済みクーポン・ミステリーの進行だけを足し合わせる。
 */
function handleSyncAccount(sessionToken, local) {
  // 世代は、証を確かめる前に読む。同期の途中でパスワードが再設定されても、延長した証は前の世代のまま(使えない)
  const generation = getSessionGeneration(String(sessionToken).split('.')[0]);
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    ensureAccountInitialized(ledger, a.memberId, local);
    mergeLocalClaims(ledger, a.memberId, local);
    const coupons = readMemberCoupons(a.memberId);
    usedCouponsFrom(local).forEach(function (c) { addUsedCoupon(coupons, a.memberId, c); });
    const mystery = mergeMystery(a.memberId, local && local.mystery);
    let mileage = null;
    try {
      const rides = readRankRides(a.memberId);
      grantRankRewards(ledger, a.memberId, rides);
      mileage = mileageSummary(rides);
    } catch (err) {
      Logger.log('ランクの計算に失敗しました: ' + err); // 同期そのものは、止めない(次の同期で、やり直す)
    }
    // ここに来るのは、ログイン証が有効で、会員がいるときだけ(authMember)。期限を延ばした証を返す
    return createJsonResponse({ status: 'success', account: buildAccountData(a.memberId, ledger, coupons, mystery, mileage), sessionToken: createSessionToken(a.memberId, generation) });
  });
}

function handleEarnEventReward(sessionToken, rewardId) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const id = String(rewardId === undefined || rewardId === null ? '' : rewardId);
  const def = EVENT_REWARD_TABLE[id];
  // 公開前の公開記念ボーナスは、ほかの断りと同じ返事にする(まだ公開前だと、漏らさない)
  if (!def || !isEventRewardOpen(id)) {
    return createJsonResponse({ status: 'error', message: '報酬の内容が正しくありません。' });
  }
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    if (!ledger.keys['welcome'] && !ledger.keys['migration']) return notSyncedYetResponse();
    const added = addPointEntry(ledger, a.memberId, 'event', 'event:' + id, def.points, def.title);
    return createJsonResponse({ status: 'success', added: added, points: added ? def.points : 0, balance: ledgerBalance(ledger) });
  });
}

// ---- ホームの「今日の一駅」(1日1回 10pt) ----
// 日付の区切りは、日本時間の0時。サーバーの時刻で決める(端末の時計は使わない)。同じ日の2回目は、台帳の名札 daily:日付 で防ぐ
const DAILY_STATION_POINTS = 10;

function jstDateKey() {
  return new Date(nowMs() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function handleClaimDailyStation(sessionToken) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    if (!ledger.keys['welcome'] && !ledger.keys['migration']) return notSyncedYetResponse();
    const date = jstDateKey();
    const added = addPointEntry(ledger, a.memberId, 'daily', 'daily:' + date, DAILY_STATION_POINTS, '今日の一駅');
    return createJsonResponse({ status: 'success', added: added, balance: ledgerBalance(ledger), date: date });
  });
}

function handleRedeemPointCode(sessionToken, rawCode) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const code = normalizePointCodeServer(rawCode);
  if (!code) return createJsonResponse({ status: 'error', message: 'コードを入力してください。' });
  const def = POINT_CODE_TABLE[code];
  if (!def) return createJsonResponse({ status: 'error', message: '無効なコードです。' });
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    if (!ledger.keys['welcome'] && !ledger.keys['migration']) return notSyncedYetResponse();
    if (!addPointEntry(ledger, a.memberId, 'code', 'code:' + code, def.points, def.title)) {
      return createJsonResponse({ status: 'error', message: 'このコードは既に使用済みです。' });
    }
    return createJsonResponse({ status: 'success', points: def.points, balance: ledgerBalance(ledger), title: def.title });
  });
}

// 予約が、規則(同じ席・1人1件)で断られたとき、その予約番号のために、同じ会員が引いた N-POINT(spendPoints)を、台帳に「戻し」として足す。
//  - 1回だけ(同じ予約番号で、何度断られても、二重に戻さない)。会員が違えば、戻さない(会員ごとの台帳だけを見る)
//  - 戻した点数を返す(戻すものが無い・すでに戻した・失敗したときは 0)。呼ぶ側が、ロックを持っていること(予約の保存の、ロックの中)
//  - 戻しは、予約で付いたポイントではないので、1日の上限(pointsAwardedToday)には数えない
//  - 取消(cancelReservation)で、使ったポイントが戻らない決まりは、変えない(ここは、予約が成立しなかったときだけ)
function refundSpentPoints(memberId, orderId) {
  try {
    const ledger = readMemberPoints(memberId);
    const spend = ledger.keys['use:' + orderId];
    if (!spend || !(spend.points < 0)) return 0;
    const refundKey = 'refund:' + orderId;
    if (ledger.keys[refundKey]) return 0;
    const points = -spend.points;
    addPointEntry(ledger, memberId, 'refund', refundKey, points, '予約を受け付けられなかったため、N-POINTをお戻ししました');
    return points;
  } catch (err) {
    logInternalError('refundSpentPoints', err);
    return 0;
  }
}

// 断りの返事に、戻した点数(refunded)を足す。戻していないときは、これまでと同じ形のまま
function refusalWithRefund(response, refunded) {
  if (refunded > 0) response.refunded = refunded;
  return response;
}

// 予約の支払いに、N-POINT を使う(1pt=1円)。予約を確定する前に呼ぶ。同じ予約番号は1回だけ(二重に引かれない)。
// 使ったポイントは、予約を取り消しても戻らない(取消で取り消すのは、予約で付いたポイントだけ)
function handleSpendPoints(sessionToken, orderId, rawPoints, rawTitle) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const id = String(orderId === undefined || orderId === null ? '' : orderId);
  if (!/^[A-Za-z0-9-]{3,40}$/.test(id)) {
    return createJsonResponse({ status: 'error', message: '予約内容が正しくありません。' });
  }
  const points = Math.floor(Number(rawPoints));
  if (!(points >= 1) || points > MAX_ORDER_TOTAL) {
    return createJsonResponse({ status: 'error', message: '使うポイントが正しくありません。' });
  }
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    if (!ledger.keys['welcome'] && !ledger.keys['migration']) return notSyncedYetResponse();
    const key = 'use:' + id;
    // 予約が断られて、戻したあとの、同じ予約番号では、引き直さない(「引いてある」と見なすと、払わずに予約できてしまう)
    if (ledger.keys['refund:' + id]) {
      return createJsonResponse({ status: 'error', code: 'refunded', message: 'この予約は、受け付けられませんでした。もう一度、はじめからお手続きください。' });
    }
    if (ledger.keys[key]) {
      // 通信のやり直し。すでに引いてあるので、何もしない
      return createJsonResponse({ status: 'success', spent: -ledger.keys[key].points, balance: ledgerBalance(ledger), added: false });
    }
    if (ledgerBalance(ledger) < points) {
      return createJsonResponse({ status: 'error', insufficient: true, balance: ledgerBalance(ledger), message: 'N-POINTの残高が足りません。' });
    }
    addPointEntry(ledger, a.memberId, 'spend', key, -points, limitText(rawTitle, 60) || '特急券・座席のお支払い(N-POINT)');
    return createJsonResponse({ status: 'success', spent: points, balance: ledgerBalance(ledger), added: true });
  });
}

// ---- 公開記念イベント『幻のタレと消えた頑固職人』のごほうび ----
// 判定は、すべてサーバーで行う(アプリのコードに、答えも額も置かない)。額は、ここの定数だけ。
// EVENT_REWARD_TABLE には入れない(入れると、アプリが、判定なしで受け取れてしまう)。
const EVENT_TARE_KEY = 'event:tare';
const EVENT_TARE_POINTS = 350;
// 題名は、台帳に書くときの文字だけ(判定・重複の検査には使わない。受け取り済みかは、鍵 EVENT_TARE_KEY で見る)。すでに書かれた行の古い題名は、アプリが、画面に出すときに直して見せる(src/utils/pointTitle.ts)
const EVENT_TARE_TITLE = '幻のタレ事件 解決報酬（味覚捜査班）';
const EVENT_TARE_START_MS = Date.parse('2026-11-01T00:00:00+09:00');
const EVENT_TARE_RIDE_SECONDS = 2200;           // 東京〜土浦の予定の所要 36分40秒(特急めぐりは、どの便も同じ。ダイヤの実データ)
const EVENT_TARE_BOOKING_LEAD_MS = 5 * 60 * 1000; // 予約は、発車の5分前まで
const EVENT_TARE_DESTINATIONS = ['土浦', 'ひたちなか海浜公園', '日立'];
const EVENT_TARE_MAX_ATTEMPTS = 5;
const EVENT_TARE_ATTEMPT_SECONDS = 600;

function nowMs() {
  return Date.now();
}

// イベントの開始。テストのために、スクリプトプロパティ EVENT_TARE_START_MS(ミリ秒)があれば、それを使う
function eventTareStartMs() {
  const override = Number(PropertiesService.getScriptProperties().getProperty('EVENT_TARE_START_MS'));
  return isFinite(override) && override > 0 ? override : EVENT_TARE_START_MS;
}

function stripStationName(v) {
  return String(v === undefined || v === null ? '' : v).replace(/[（(].*?[）)]/g, '').trim().replace(/駅$/, '');
}

// 特急めぐり 東京発(下り)の発車は、5:05 から 23:05 まで、30分おき。始発(5:05)は、対象外
function isEventTareDeparture(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return false;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes > 5 * 60 + 5 && minutes <= 23 * 60 + 5 && (minutes - (5 * 60 + 5)) % 30 === 0;
}

// 「2026/11/01 10:00:00」(日本時間。日付の型でも)を、ミリ秒にする。読めなければ null
function stampToMs(v) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(cellText(v));
  if (!m) return null;
  const ms = Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + '+09:00');
  return isFinite(ms) ? ms : null;
}

// この会員の予約番号が、ごほうびの条件を満たすか(読むだけ。ロックの中から呼ぶ)
function isEventTareEligible(memberId, orderId, now) {
  if (!/^[A-Za-z0-9-]{3,40}$/.test(orderId)) return false;
  const start = eventTareStartMs();
  if (now < start) return false; // 下の「発車がイベント開始以降」と重なる。サーバーの時刻で見ている、という意味で残す
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_RESERVATIONS);
  if (!sheet) return false;
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return false;
  const col = {};
  data[0].forEach(function (h, i) { col[h] = i; });
  const need = ['予約番号', '会員ID', 'ステータス', '初回登録日時', '初回の内容'];
  for (let i = 0; i < need.length; i++) if (col[need[i]] === undefined) return false;
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[col['予約番号']]) !== orderId || String(row[col['会員ID']]) !== memberId) continue;
    if (String(row[col['ステータス']]) === 'キャンセル') return false;
    // 列車・区間・日付・発車時刻は、最初に登録されたときの内容だけを見る(あとの更新で書き換えられても、効かない)
    let first;
    try {
      first = JSON.parse(cellText(row[col['初回の内容']]));
    } catch (err) {
      return false;
    }
    if (!first || typeof first !== 'object') return false;
    if (String(first.train).indexOf('特急めぐり') !== 0) return false;
    if (stripStationName(first.from) !== '東京') return false;
    if (EVENT_TARE_DESTINATIONS.indexOf(stripStationName(first.to)) === -1) return false;
    const date = typeof first.date === 'string' ? first.date : '';
    const dep = typeof first.dep === 'string' ? first.dep : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isEventTareDeparture(dep)) return false;
    const depMs = Date.parse(date + 'T' + (dep.length === 4 ? '0' + dep : dep) + ':00+09:00');
    if (!isFinite(depMs) || depMs < start) return false;
    // 予約が、サーバーに最初に登録された時刻(アプリの申告ではない)が、発車の5分前までであること
    const registeredMs = stampToMs(row[col['初回登録日時']]);
    if (registeredMs === null || registeredMs > depMs - EVENT_TARE_BOOKING_LEAD_MS) return false;
    // 発車から、予定の所要時間が過ぎていること(サーバーの時刻。端末の時計は見ない。遅れは見ない)
    return now >= depMs + EVENT_TARE_RIDE_SECONDS * 1000;
  }
  return false;
}

// ごほうびを、1人1回だけ付ける。条件を満たさないときは、何が足りないかは返さない(総当たりの手がかりにしない)
function handleClaimEventTare(sessionToken, orderId) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const id = typeof orderId === 'string' ? orderId : '';
  const attemptKey = 'event_tare_try_' + a.memberId;
  const gate = reserveCounter(attemptKey, EVENT_TARE_MAX_ATTEMPTS, EVENT_TARE_ATTEMPT_SECONDS);
  if (gate === 'locked') {
    return createJsonResponse({ status: 'error', code: 'event_locked', message: 'しばらくしてからお試しください。' });
  }
  if (gate === 'busy') {
    return createJsonResponse({ status: 'error', code: 'event_busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  return withScriptLock(function () {
    const ledger = readMemberPoints(a.memberId);
    if (!ledger.keys['welcome'] && !ledger.keys['migration']) return notSyncedYetResponse();
    if (ledger.keys[EVENT_TARE_KEY]) {
      // 2回目以降(二重に押した・やり直し): すでに受け取り済み。何も付けない
      CacheService.getScriptCache().remove(attemptKey);
      return createJsonResponse({ status: 'success', added: false, points: 0, balance: ledgerBalance(ledger) });
    }
    if (!isEventTareEligible(a.memberId, id, nowMs())) {
      return createJsonResponse({ status: 'error', code: 'event_not_yet', message: 'まだ対象ではありません。' });
    }
    addPointEntry(ledger, a.memberId, 'event', EVENT_TARE_KEY, EVENT_TARE_POINTS, EVENT_TARE_TITLE);
    CacheService.getScriptCache().remove(attemptKey);
    return createJsonResponse({ status: 'success', added: true, points: EVENT_TARE_POINTS, balance: ledgerBalance(ledger) });
  });
}

// この会員が参加した時刻(ミリ秒)。まだなら null。読むだけ(表が無ければ、作らない)
function readEventJoinedAt(memberId) {
  const sheet = getDataSpreadsheet().getSheetByName(SHEET_EVENT_JOIN);
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === memberId && String(data[i][1]) === EVENT_TARE_ID) {
      const ms = Number(data[i][2]);
      return isFinite(ms) && ms > 0 ? ms : null;
    }
  }
  return null;
}

// 参加した時刻を、サーバーの時刻で、1回だけ記録する。2回目以降は、記録ずみの時刻を返すだけ(上書きしない)
function handleJoinEventTare(sessionToken) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const joinedResponse = function (ms, added) {
    return createJsonResponse({ status: 'success', joinedAt: ms, added: added });
  };
  const already = readEventJoinedAt(a.memberId);
  if (already !== null) return joinedResponse(already, false);
  const attemptKey = 'event_tare_join_' + a.memberId;
  const gate = reserveCounter(attemptKey, EVENT_TARE_MAX_ATTEMPTS, EVENT_TARE_ATTEMPT_SECONDS);
  if (gate === 'locked') {
    return createJsonResponse({ status: 'error', code: 'event_locked', message: 'しばらくしてからお試しください。' });
  }
  if (gate === 'busy') {
    return createJsonResponse({ status: 'error', code: 'event_busy', message: '混み合っています。しばらくしてからもう一度お試しください。' });
  }
  return withScriptLock(function () {
    // ロックの中で、もう一度確かめる(同時に送られても、1回だけ書く)
    const again = readEventJoinedAt(a.memberId);
    if (again !== null) return joinedResponse(again, false);
    const now = nowMs();
    if (now < eventTareStartMs()) {
      return createJsonResponse({ status: 'error', code: 'event_not_started', message: 'まだ受け付けていません。' });
    }
    const sheet = getOrCreateSheetWithHeaders(SHEET_EVENT_JOIN, EVENT_JOIN_HEADERS, []);
    sheet.appendRow([a.memberId, EVENT_TARE_ID, now, nowText()]);
    CacheService.getScriptCache().remove(attemptKey);
    return joinedResponse(now, true);
  });
}

function handleUseCoupon(sessionToken, rawCode) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  const code = normalizePointCodeServer(rawCode);
  if (VALID_COUPON_CODES.indexOf(code) === -1) {
    return createJsonResponse({ status: 'error', message: '無効なクーポンコードです。' });
  }
  return withScriptLock(function () {
    const coupons = readMemberCoupons(a.memberId);
    if (!addUsedCoupon(coupons, a.memberId, code)) {
      return createJsonResponse({ status: 'error', alreadyUsed: true, message: 'このクーポンは既に使用済みです。' });
    }
    return createJsonResponse({ status: 'success' });
  });
}

function handleSaveMysteryProgress(sessionToken, progress) {
  const a = authMember(sessionToken);
  if (a.error) return a.error;
  return withScriptLock(function () {
    const m = mergeMystery(a.memberId, progress || {});
    return createJsonResponse({ status: 'success', mystery: { stage: m.stage, stamps: m.stamps, cleared: m.cleared } });
  });
}

// ---- 予約まわりのポイント(予約の登録・取消のロックの中から呼ばれる) ----

// 予約の明細(デリバリーの商品と割引)を、予約台帳の「明細」列に残す(列が無ければ、このとき足す)
function saveReservationDetail(sheet, row, order, pointBasis) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  let col = headers.indexOf('明細') + 1;
  if (col === 0) {
    col = headers.filter(function (v) { return v !== ''; }).length + 1;
    sheet.getRange(1, col).setValue('明細');
  }
  const seatNames = parseSeats(order.seatNo);
  const items = (Array.isArray(order.items) ? order.items : []).slice(0, 20).map(function (it) {
    const item = { name: limitText(it && it.name, 60), quantity: Math.floor(Number(it && it.quantity)) || 0, price: Math.floor(Number(it && it.price)) || 0 };
    const seats = sanitizeItemSeats(it && it.seats, seatNames, item.quantity);
    if (seats) item.seats = seats;
    return item;
  });
  const detail = {
    items: items,
    itemDiscount: Math.max(0, Math.floor(Number(order.itemDiscount)) || 0),
    pointsUsed: Math.max(0, Math.floor(Number(order.pointsUsed)) || 0),
    pointBasis: Math.max(0, Math.floor(Number(pointBasis)) || 0) // ポイントを計算した、いちばん大きい合計金額
  };
  sheet.getRange(row, col).setValue(JSON.stringify(detail));
}

// デリバリーの商品を、どの席に何個届けるか({ 席: 個数 })。この予約の席だけ・合計は注文の個数まで。割り振りが無い(または不正な)ときは付けない
function sanitizeItemSeats(raw, seatNames, quantity) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let sum = 0;
  seatNames.forEach(function (seat) {
    if (!Object.prototype.hasOwnProperty.call(raw, seat)) return;
    const n = Math.floor(Number(raw[seat]));
    if (n >= 1 && sum + n <= quantity) {
      out[seat] = n;
      sum += n;
    }
  });
  return Object.keys(out).length > 0 ? out : null;
}

// 予約の明細の列から、これまでにポイントを計算した、いちばん大きい合計金額を読む(無ければ0)
function readPointBasis(detailCell) {
  if (!detailCell) return 0;
  try {
    return Math.max(0, Math.floor(Number(JSON.parse(String(detailCell)).pointBasis)) || 0);
  } catch (err) {
    return 0;
  }
}

// 予約の明細の列から、N-POINT で払った額(特急券とデリバリーの合計)を読む(無ければ0)
function readPointsUsed(detailCell) {
  if (!detailCell) return 0;
  try {
    return Math.max(0, Math.floor(Number(JSON.parse(String(detailCell)).pointsUsed)) || 0);
  } catch (err) {
    return 0;
  }
}

// 今日(日本時間)、予約で付いたポイントの合計(取消で引いた分は、数えない)
function pointsAwardedToday(ledger) {
  const today = nowText().slice(0, 10);
  let sum = 0;
  ledger.rows.forEach(function (r) {
    if ((r.kind === 'reservation' || r.kind === 'delivery') && r.points > 0 && String(r.ts).slice(0, 10) === today) sum += r.points;
  });
  return sum;
}

function awardReservationPoints(memberId, orderId, total, previousTotal, trainName, rankPercent) {
  const percent = rankPercent || RESERVATION_POINT_RATE * 100;
  const ledger = readMemberPoints(memberId);
  // 最初の同期(端末のポイントの引き継ぎ)が済む前は、付けない。先に初期化すると、端末のポイントが引き継げなくなる
  if (!ledger.keys['welcome'] && !ledger.keys['migration']) return;
  if (previousTotal === null) {
    // 新しい予約: 合計金額(N-POINTで払った分は、含まない)の、ランクの還元率(最低50pt)。ぜんぶポイントで払ったときは、付けない
    if (total <= 0) return;
    const points = Math.min(Math.max(RESERVATION_POINT_MIN, Math.floor(total * percent / 100)), DAILY_RESERVATION_POINT_CAP - pointsAwardedToday(ledger));
    if (points <= 0) return;
    addPointEntry(ledger, memberId, 'reservation', 'reservation:' + orderId, points, (trainName || '特急列車予約') + ' 乗車・デリバリー利用');
    return;
  }
  if (total > previousTotal) {
    // デリバリーを足した: 増えた金額の、ランクの還元率(最低はなし。最低50ptは、新しい予約だけ)。金額が変わらない再送では、何も付かない。
    // 0ptになる少額は、行を作らない
    const prefix = 'delivery:' + orderId + ':';
    let n = 1;
    Object.keys(ledger.keys).forEach(function (k) { if (k.indexOf(prefix) === 0) n++; });
    const points = Math.min(Math.floor((total - previousTotal) * percent / 100), DAILY_RESERVATION_POINT_CAP - pointsAwardedToday(ledger));
    if (points <= 0) return;
    addPointEntry(ledger, memberId, 'delivery', prefix + n, points, (trainName || '特急列車予約') + ' 乗車・デリバリー利用');
  }
}

function revokeReservationPoints(memberId, orderId) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    Logger.log('ポイント取消のロックを取れませんでした: ' + orderId);
    return;
  }
  try {
    const ledger = readMemberPoints(memberId);
    const cancelKey = 'cancel:' + orderId;
    if (ledger.keys[cancelKey]) return;
    const prefix = 'delivery:' + orderId + ':';
    let earned = 0;
    ledger.rows.forEach(function (r) {
      if (r.key === 'reservation:' + orderId || r.key.indexOf(prefix) === 0) earned += r.points;
    });
    if (earned > 0) {
      addPointEntry(ledger, memberId, 'cancel', cancelKey, -earned, '予約取消によるポイント取消');
    }
  } finally {
    lock.releaseLock();
  }
}
