// Google アナリティクス(GA4)。アプリ(index.html)と公式サイト(official/)で、同じこのファイルを読み込む。
// 次のときは、GA を読み込まず、何も送らない:
//  - 本番のホスト以外(開発サーバー・テスト)
//  - QR乗車券のリンク(#/t/トークン)。予約番号と署名が URL に入る。開いたあとに URL がこの形に変わったときも、そのページを閉じるまで止める
//    (GA の自動のページビューは、本当の URL を送る。URL を書き換えて渡すのではなく、送らないことで守る)
//  - 自分の端末を数えない設定(?nocount=1。アプリのアクセス数の記録と同じ。src/utils/accountApi.ts)
(function () {
  var ID = 'G-Q131KRWSR8';
  var HOST = 'nagaimo178.github.io';
  var NO_COUNT_KEY = 'nizaki_no_count';
  // 名前つきの記録。名前だけを送り、氏名・会員番号・予約番号などは、付けない
  var EVENTS = ['sign_up_start', 'sign_up', 'login', 'reservation_complete'];
  var OFF = 'ga-disable-' + ID; // true のあいだ、GA は何も送らない(Google の定める止め方)

  var started = false;
  var secretSeen = false;
  var pauses = 0;

  function apply() {
    window[OFF] = secretSeen || pauses > 0;
  }
  // QR乗車券のリンクの形(#/t/…)。ほかの「#/…」も、念のため同じに扱う(公式サイトの #stations などは、当たらない)
  function secretUrl() {
    return /^#!?\/|\/t\//i.test(window.location.hash);
  }
  function check() {
    if (secretUrl()) {
      secretSeen = true;
      apply();
    }
  }
  function noCount() {
    var param = new URLSearchParams(window.location.search).get('nocount');
    try {
      if (param === '1') window.localStorage.setItem(NO_COUNT_KEY, '1');
      if (param === '0') window.localStorage.removeItem(NO_COUNT_KEY);
      return param === '1' || window.localStorage.getItem(NO_COUNT_KEY) === '1';
    } catch (e) {
      return param === '1';
    }
  }
  function start() {
    if (window.location.hostname !== HOST || secretUrl() || noCount()) return;
    started = true;
    // GA より先に登録する(URL が乗車券の形に変わったら、GA が読む前に止める)
    window.addEventListener('popstate', check, true);
    window.addEventListener('hashchange', check, true);
    ['pushState', 'replaceState'].forEach(function (name) {
      var original = window.history[name];
      window.history[name] = function () {
        var result = original.apply(this, arguments);
        check();
        return result;
      };
    });
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
    // 広告向けの機能は、必ず js と config より前に set で切る(config に付けるだけでは、最初のページビューに効かない)
    window.gtag('set', { allow_google_signals: false, allow_ad_personalization_signals: false });
    window.gtag('js', new Date());
    window.gtag('config', ID);
    var script = window.document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    window.document.head.appendChild(script);
  }

  window.nizakiAnalytics = {
    track: function (name) {
      check();
      if (started && !window[OFF] && EVENTS.indexOf(name) >= 0) window.gtag('event', name);
    },
    // 送らないあいだを作る(戻り値を呼ぶと、元に戻る)。入力した内容が、リンクの URL に入る画面で使う
    pause: function () {
      pauses++;
      apply();
      var done = false;
      return function () {
        if (done) return;
        done = true;
        pauses--;
        apply();
      };
    }
  };
  start();
})();
