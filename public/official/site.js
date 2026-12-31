// 神埼鉄道グループ 公式サイト。読むものだけ: ダイヤのデータ(../data/dia-2/)と、運行情報(GAS の getDisruptions を、開いたときに1回だけ)。
// 時刻表・経路検索・予約は、作らない(アプリで使う)。画面に出す文字は、すべて textContent で入れる。
(function () {
  'use strict';

  var GAS_URL = 'https://script.google.com/macros/s/AKfycbzBwj3vNZi2zGMS965SzLzX7yUSk2WmiAxWA_kRK9SAyr007WHi1ffJ_l9OtLdKICYb/exec';
  var DATA = '../data/dia-2/';

  // 路線の並び・色・運行情報の印。色は、アプリの路線色と同じ
  var LINES = [
    { code: 'Y', keys: ['kanzaki'], name: '神埼線', color: '#8b5cf6' },
    { code: 'NI', keys: ['kanzaki_kosoku'], name: '神埼高速線', color: '#3b82f6' },
    { code: 'SC', keys: ['saichi', 'saichi_loop'], name: '埼千環状線', color: '#ec4899' },
    { code: 'TC', keys: ['tsuchiura'], name: '土浦線', color: '#10b981' },
    { code: 'TK', keys: ['takamiya'], name: '高宮線', color: '#ea580c' }
  ];
  // 埼千環状線の一周の営業キロ。ダイヤのデータに無いので、アプリ(src/utils/diaTimetable.ts の LOOP_LENGTH_KM)と同じ値(テストで、そろいを確かめる)
  var LOOP_KM = { SC: 108.1 };

  // 特急(区間・停車駅・所要時間は、ダイヤのデータから読む)
  var EXPRESS = [
    { name: '特急めぐり', parts: [{ code: 'SC', type: '特急めぐり' }, { code: 'TC', type: '特急めぐり' }] },
    { name: '特急すみかぜ', parts: [{ code: 'TK', type: '特急すみかぜ' }] },
    { name: '特急あやみ', parts: [{ code: 'SC', type: '特急あやみ' }] },
    { name: '特急Nライナー', parts: [{ code: 'Y', type: '特急(Nライナー)' }], onLine: true } // onLine: 説明に路線名を入れる
  ];

  // 列車の紹介(列車の一覧と、列車ごとのページ train.html?t=…)。code がある物は各線の列車、無い物は特急。
  // 料金と、すみかぜの車両は、アプリの予約画面の値(テストで、そろいを確かめる)。写真が無い列車は、ロゴか名前の空き枠
  var TRAINS = {
    meguri: {
      name: '特急めぐり', photo: 'img/meguri.jpg', logos: [['img/logo-meguri.png', 'めぐりのロゴ'], ['img/logo-meguseat.png', 'めぐシート']],
      seats: [['普通指定席', 1250], ['めぐシート', 2050]], note: 'めぐシートは、座席まで届く車内デリバリーを使えます。',
      specs: [['形式', 'N20000系'], ['両数', '6両'], ['最高速度', '140km/h(土浦線)'], ['デビュー', '5月30日']],
      features: [
        'ツーマン(手動運転)で運行します。',
        '内装は、チャコールグレーとネイビーの「アーバン・スレート」です。',
        '1号車にプレミアム座席「めぐシート」があります。',
        '地磁気観測施設の近くの交直切り替えでは、バッテリー駆動に自動で切り替わります。車内の照明とWi-Fiは切れません。'
      ]
    },
    sumikaze: {
      name: '特急すみかぜ', photo: 'img/sumikaze-photo.jpg', logos: [['img/logo-sumikaze.png', 'すみかぜのロゴ']],
      cars: '6両・368席(全席指定)', seats: [['普通車指定席', 1250], ['特別車', 2200]],
      specs: [['形式', 'N40000系'], ['最高速度', '140km/h']]
    },
    ayami: {
      name: '特急あやみ', photo: 'img/ayami.jpg', logo: 'img/logo-ayami.png', logos: [['img/logo-ayami.png', 'あやみ'], ['img/logo-ayami-plus.png', 'あやみ+']], seats: [['自由席', 750], ['普通車指定席', 1150], ['あやみ+', 2200]],
      specs: [['形式', 'N30000系'], ['両数', '7両'], ['最高速度', '130km/h']],
      features: [
        'ツーマン(手動運転)で運行します。',
        '「雅」と「桜」をテーマにしたデザインです。',
        '1号車は特別車「あやみ+」です。調光ガラス「AYAMI Smart Window」を搭載し、クリア・スモーク・ナイトに切り替えられます。'
      ]
    },
    nliner: {
      name: '特急Nライナー', photo: 'img/nliner.jpg', seats: [['普通指定席', 1250]],
      specs: [['形式', 'N10000系'], ['両数', '8両'], ['最高速度', '125km/h']],
      features: [
        'ロングシートとクロスシートが自動で切り替わるL/C座席です。ライナーとして走るときは、全車座席指定のクロスシートになります。',
        'ATOを搭載し、ワンマン運転に対応します。'
      ]
    },
    y: {
      code: 'Y', photo: 'img/kanzaki-line.jpg',
      specs: [['形式', 'N1000系'], ['両数', '8両'], ['最高速度', '125km/h']],
      about: ['神埼線とは', '東京駅から、埼玉県の大宮と東京都の調布を経由して、横浜へ向かう路線です。']
    },
    ni: {
      code: 'NI', photo: 'img/kosoku-line.jpg',
      specs: [['形式', 'N2000系'], ['両数', '6両'], ['最高速度', '95km/h']],
      about: ['神埼高速線とは', '東京と横浜を、東海道線沿いに走る路線です。駅の数をしぼり、東京と横浜の行き来を便利にします。神埼線と接続しています。']
    },
    sc: {
      code: 'SC', photo: 'img/saisen-line.webp',
      specs: [['形式', 'N3000系'], ['両数', '8両'], ['最高速度', '120km/h']],
      about: ['埼千環状線とは', '東京から松戸、柏、春日部、大宮、池袋、新宿を回って、東京に戻る環状の路線です。']
    },
    tc: {
      code: 'TC', photo: 'img/tsuchiura-line.webp',
      specs: [['形式', 'N4000系'], ['両数', '8両・6両'], ['最高速度', '130km/h']],
      about: ['土浦線とは', '松戸から柏、土浦、茨城空港、ひたちなか海浜公園を通って、日立へ向かう路線です。']
    },
    tk: {
      code: 'TK', photo: 'img/takamiya-line.webp',
      specs: [['形式', 'N5000系'], ['両数', '6両・4両'], ['最高速度', '130km/h']],
      about: ['高宮線とは', '大宮から加須、古河、下妻、宇都宮を通って、高根沢へ向かう路線です。']
    }
  };

  // 種別の色(アプリの trainTypeStyle.ts と同じ)と、表で並べる順
  var TYPES = [
    ['普通', '#64748b'], ['各停', '#64748b'], ['区間快速', '#059669'], ['快速', '#0284c7'], ['急行', '#e11d48'],
    ['通勤特快', '#e11d48'], ['特別快速', '#f59e0b'], ['特急あやみ', '#6d28d9'], ['特急めぐり', '#7c3aed'], ['特急Nライナー', '#6d28d9'], ['特急すみかぜ', '#6d28d9']
  ];

  // ---------- データの読み方(画面を持たない) ----------
  // 画面の種別の名前: 各停の行き先違い・直通の「(越谷経由)」などは、まとめる(アプリと同じ)
  function displayType(name) {
    if (name.indexOf('各停') === 0) return '各停';
    if (name === '特急(Nライナー)') return '特急Nライナー';
    return name.replace(/\((越谷経由|柏経由|東京直通|松戸-土浦|土浦-日立)\)$/, '');
  }

  // 縦書きで、英字(Nライナーの N)が横に倒れて別の字に見えないよう、英字の部分を分ける
  function splitLatin(name) {
    return name.split(/([A-Za-z]+)/).filter(Boolean).map(function (t) { return { t: t, latin: /^[A-Za-z]+$/.test(t) }; });
  }

  // 表の下の注。事実はダイヤのデータ(種別名の「(東京直通)」と、その列車の走る区間)。テストで確かめる
  var STOP_NOTES = {
    SC: '通勤特快・特別快速は土浦線へ直通し、東京〜茨城空港を走ります',
    TC: '通勤特快と、特別快速の一部は、東京から直通し、東京〜茨城空港を走ります'
  };

  // 列車の行の、停車駅の番号
  function stopIdx(row) {
    var out = [];
    for (var i = 0; i < row[5].length; i += 3) out.push(row[5][i]);
    return out;
  }

  // ある路線の、ある種別(データの種別名)の列車のうち、いちばん停車駅の多い行(向きは、データの1つ目の方向)
  function longestRow(master, rows, typeName) {
    var ti = master.types.map(function (t) { return t[0]; }).indexOf(typeName);
    var best = null;
    rows.forEach(function (r) {
      if (r[1] !== ti || r[2] !== master.dirs[0]) return;
      if (!best || stopIdx(r).length > stopIdx(best).length) best = r;
    });
    return best;
  }
  function longestStops(master, rows, typeName) {
    var best = longestRow(master, rows, typeName);
    return best ? stopIdx(best).map(function (i) { return master.stations[i][0]; }) : [];
  }

  // 特急の停車駅(路線をまたぐ特急は、つなぎ目の駅を1つにする)。環状線の一周は、最初の駅にもどる
  function expressStops(express, masters, trains) {
    var out = [];
    express.parts.forEach(function (p) {
      var stops = longestStops(masters[p.code], trains[p.code], p.type);
      stops.forEach(function (s) { if (out[out.length - 1] !== s) out.push(s); });
    });
    return out;
  }

  // 特急の所要時間(分。端数は切り捨て)。路線をまたぐ特急は、同じ列車(番号が同じ行)をつなぐ。
  // 行は [番号, 種別, 向き, 経路, 始発の時刻(秒), [駅, 着, 発, …(始発の時刻からの秒)]]
  function expressMinutes(express, masters, trains) {
    var first = express.parts[0];
    var last = express.parts[express.parts.length - 1];
    var from = longestRow(masters[first.code], trains[first.code], first.type);
    var ti = masters[last.code].types.map(function (t) { return t[0]; }).indexOf(last.type);
    var to = first === last ? from : trains[last.code].filter(function (r) { return r[0] === from[0] && r[1] === ti; })[0];
    return Math.floor((to[4] + to[5][to[5].length - 2] - from[4] - from[5][2]) / 60);
  }
  function duration(minutes) {
    var h = Math.floor(minutes / 60);
    return '約' + (h ? h + '時間' : '') + (minutes % 60) + '分';
  }

  // 路線の種別と、停車駅(種別ごとに、その路線を走る列車が停まる駅をすべて)
  function stopPattern(master, rows) {
    var byType = {};
    rows.forEach(function (r) {
      var t = displayType(master.types[r[1]][0]);
      byType[t] = byType[t] || {};
      stopIdx(r).forEach(function (i) { byType[t][i] = true; });
    });
    var order = TYPES.map(function (t) { return t[0]; });
    return Object.keys(byType)
      .sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); })
      .map(function (t) { return { type: t, stops: byType[t] }; });
  }

  function lineOf(code) { return LINES.filter(function (l) { return l.code === code; })[0]; }
  function trainName(key) { return TRAINS[key].code ? lineOf(TRAINS[key].code).name : TRAINS[key].name; }

  // 列車ごとのページの「基本情報」の行。区間・停車駅・所要時間・種別は、ダイヤのデータから作る
  function trainRows(key, masters, trains) {
    var t = TRAINS[key];
    if (t.code) {
      var m = masters[t.code];
      var first = m.stations[0][0];
      return [
        ['区間', m.loop ? '環状(' + first + 'から一周)' : first + '〜' + m.stations[m.stations.length - 1][0]],
        ['種別', stopPattern(m, trains[t.code]).map(function (p) { return p.type; }).join('・')]
      ].concat(t.specs);
    }
    var express = EXPRESS.filter(function (x) { return x.name === t.name; })[0];
    var stops = expressStops(express, masters, trains);
    var line = lineOf(express.parts[0].code).name;
    var loop = stops.length > 1 && stops[0] === stops[stops.length - 1];
    return [
      ['運行区間', loop ? line + 'を一周' : stops[0] + '〜' + stops[stops.length - 1] + (express.onLine ? '(' + line + ')' : '')],
      ['所要時間', (loop ? '一周 ' : '') + duration(expressMinutes(express, masters, trains))],
      ['停車駅', stops.join('・')]
    ].concat(t.specs.slice(0, 1), t.cars ? [['車両', t.cars]] : [], t.specs.slice(1));
  }

  // 路線の営業キロ(環状線は一周)
  function lineKm(code, master) {
    return master.loop ? (master.loopKm || LOOP_KM[code]) : master.stations[master.stations.length - 1][1];
  }

  // ---------- 駅 ----------
  var stationHref = function (name) { return 'station.html?name=' + encodeURIComponent(name); };
  // 駅の読み(カッコ書き)を除いた名前。アプリの normalizeStationName と同じ
  var plainName = function (name) { return name.replace(/（.*?）/g, '').trim(); };

  // ある駅の、通っている路線ごとの 駅番号(アプリと同じ: 路線コード+並び順の2桁)・停まる種別・となりの駅。無い駅は null
  function stationInfo(name, masters, trains) {
    var found = [];
    LINES.filter(function (l) { return masters[l.code]; }).forEach(function (line) {
      var m = masters[line.code];
      var names = m.stations.map(function (s) { return s[0]; });
      var i = names.indexOf(name);
      if (i < 0) return;
      var n = names.length;
      found.push({
        line: line,
        number: line.code + (i < 9 ? '0' : '') + (i + 1),
        types: stopPattern(m, trains[line.code]).filter(function (p) { return p.stops[i]; }).map(function (p) { return p.type; }),
        prev: i > 0 ? names[i - 1] : (m.loop ? names[n - 1] : ''),
        next: i < n - 1 ? names[i + 1] : (m.loop ? names[0] : '')
      });
    });
    return found.length ? { name: name, lines: found } : null;
  }
  // 他社線(アプリの乗り換え案内と同じ内容の other-lines.json から)
  function otherLinesOf(name, others) {
    var key = Object.keys(others).filter(function (k) { return plainName(k) === name; })[0];
    return key ? others[key] : [];
  }

  function renderStation(info, others) {
    var box = byId('station');
    box.textContent = '';
    if (!info) {
      box.appendChild(el('h2', { text: '駅が見つかりません' }));
      box.appendChild(el('div', { class: 'rows one' }, [el('a', { href: 'lines.html#stations', text: '駅一覧' })]));
      return;
    }
    document.title = info.name + '駅 | 神埼鉄道グループ';
    var numbers = info.lines.map(function (x) { return el('li', { color: x.line.color, text: x.number }); });
    box.appendChild(el('h2', { class: 'station-name', text: info.name }));
    box.appendChild(el('ul', { class: 'numbers' }, numbers));
    var next = function (name, cls) { return name ? el('a', { class: cls, href: stationHref(name), text: name }) : el('span', { class: cls }); };
    info.lines.forEach(function (x) {
      box.appendChild(el('section', { color: x.line.color }, [
        el('div', { class: 'line-title' }, [el('h3', { text: x.line.name }), el('span', { class: 'km', text: x.number })]),
        el('table', { class: 'facts' }, [el('tbody', {}, [
          el('tr', {}, [el('th', { scope: 'row', text: '停まる種別' }), el('td', { text: x.types.join('・') })]),
          el('tr', {}, [el('th', { scope: 'row', text: 'となりの駅' }), el('td', {}, [el('div', { class: 'neighbors' }, [next(x.prev, 'prev'), next(x.next, 'next')])])])
        ])])
      ]));
    });
    var own = info.lines.length > 1 ? info.lines : [];
    if (!own.length && !others.length) return;
    box.appendChild(el('h2', { text: '乗り換え' }));
    if (own.length) {
      box.appendChild(el('h3', { class: 'sub', text: '当社線' }));
      box.appendChild(el('ul', { class: 'transfers' }, own.map(function (x) { return el('li', { class: 'own', color: x.line.color, text: x.line.name }); })));
    }
    if (others.length) {
      box.appendChild(el('h3', { class: 'sub', text: '他社線' }));
      box.appendChild(el('ul', { class: 'transfers' }, others.map(function (o) {
        return el('li', {}, [el('b', { text: o.name })].concat(o.gate ? [el('small', { text: o.gate })] : []));
      })));
    }
  }

  // ---------- 運行情報 ----------
  // 管理者が出した情報だけ。自動解除の時刻を過ぎたものは、平常扱い
  function statusOf(disruptions, keys, now) {
    var worst = 'ok';
    keys.forEach(function (k) {
      var d = disruptions && disruptions[k];
      if (!d || !d.statusType || d.statusType === 'normal') return;
      if (d.expiresAtTimestamp && now >= d.expiresAtTimestamp) return;
      if (d.statusType === 'suspended') worst = 'stop';
      else if (worst !== 'stop') worst = 'warn';
    });
    return worst;
  }
  var MARK = { ok: ['○', '平常運転'], warn: ['!', '遅延・一部運休'], stop: ['×', '運転見合わせ'], unknown: ['–', '取得できません'] };

  // ---------- 画面 ----------
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'color') node.style.setProperty('--c', attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }
  var byId = function (id) { return document.getElementById(id); };

  // states: 路線ごとの 'ok' | 'warn' | 'stop' | 'unknown'。note: 下に出す1行(無ければ空)
  function renderStatus(states, note) {
    var list = byId('status');
    if (!list) return;
    list.textContent = '';
    LINES.forEach(function (line, i) {
      var s = states[i];
      var mark = el('i', { class: s === 'unknown' ? '' : s, 'aria-label': MARK[s][1], role: 'img', text: MARK[s][0] });
      list.appendChild(el('li', { color: line.color }, [el('b', { text: line.name }), mark]));
    });
    byId('status-note').textContent = note || '';
    var dot = byId('status-dot');
    if (!dot) return;
    var sum = summaryOf(states, note);
    dot.className = 'sdot ' + sum.state;
    byId('status-note').textContent = sum.text;
    if (sum.state === 'warn' || sum.state === 'stop') openStatus(true); // 乱れているときは、路線ごとの印を開いて見せる
  }
  // 紺の帯に出す1行と、点の色。乱れている路線があれば、その名前を並べる
  function summaryOf(states, note) {
    var bad = LINES.map(function (l, i) { return { name: l.name, s: states[i] }; }).filter(function (x) { return x.s === 'warn' || x.s === 'stop'; });
    if (bad.length) {
      return {
        state: bad.some(function (x) { return x.s === 'stop'; }) ? 'stop' : 'warn',
        text: bad.map(function (x) { return x.name + ' ' + MARK[x.s][1]; }).join('、')
      };
    }
    if (states.every(function (s) { return s === 'ok'; })) return { state: 'ok', text: note || '全線平常どおり運転しています' };
    return { state: 'unknown', text: note || '読み込んでいます' };
  }
  function openStatus(open) {
    var more = byId('status-more');
    if (!more) return;
    more.setAttribute('aria-expanded', open ? 'true' : 'false');
    byId('status-detail').hidden = !open;
  }
  // 「詳しく」で、路線ごとの印を開く・閉じる。「運行情報」へのリンクで来たときは、開いて見せる
  function setupStatusBar() {
    var more = byId('status-more');
    if (!more) return;
    more.addEventListener('click', function () { openStatus(more.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a[href="#h-status"]')) openStatus(true);
    }, true);
    if (location.hash === '#h-status') openStatus(true);
  }

  // 重要なお知らせ。中身がある時だけ、欄ごと出る。出すときは、ここに足す:
  // { date: '2027.01.01', text: '…', href: '…', until: '2027-01-02T00:00:00+09:00' }(href と until は、無くてもよい)
  var IMPORTANT = [];
  function renderImportant(box, items, now) {
    if (!box) return;
    var shown = items.filter(function (x) { return !x.until || now < Date.parse(x.until); });
    shown.forEach(function (x) {
      box.appendChild(el('p', {}, [el('span', { text: x.date }), x.href ? el('a', { href: x.href, text: x.text + ' ›' }) : el('span', { text: x.text })]));
    });
    box.hidden = !shown.length;
  }

  // 期間のある物: data-until の時刻を過ぎたら外し、data-from の時刻になったら出す(大きな画像は dropExpired が扱う)
  function applyPeriod(nodes, now) {
    Array.prototype.forEach.call(nodes, function (n) {
      var until = n.getAttribute('data-until');
      var from = n.getAttribute('data-from');
      if (until && now >= Date.parse(until)) n.remove();
      else if (from && now >= Date.parse(from)) n.hidden = false;
    });
  }

  // ニュースの「すべて / お知らせ / ニュースリリース」
  function setupNewsTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.tabs button'));
    var rows = Array.prototype.slice.call(document.querySelectorAll('.news > li'));
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var cat = tab.getAttribute('data-cat');
        tabs.forEach(function (t) { t.setAttribute('aria-pressed', t === tab ? 'true' : 'false'); });
        rows.forEach(function (r) { r.hidden = !!cat && r.getAttribute('data-cat') !== cat; });
      });
    });
  }

  function loadStatus() {
    if (!byId('status')) return;
    var unknown = LINES.map(function () { return 'unknown'; });
    renderStatus(unknown, '');
    // 読むだけ(書き込みは起きない)。開いたときに1回だけ
    fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'getDisruptions' }) })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); })
      .then(function (res) {
        if (!res || res.status !== 'success') throw new Error('status');
        var states = LINES.map(function (line) { return statusOf(res.disruptions || {}, line.keys, Date.now()); });
        var allOk = states.every(function (s) { return s === 'ok'; });
        renderStatus(states, allOk ? '全線平常どおり運転しています' : '');
      })
      .catch(function () { renderStatus(unknown, '運行情報を取得できませんでした'); });
  }

  function load(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); });
  }
  function json(file) { return load(DATA + file); }
  // 路線の一覧: 4路線の master.json と、高宮線つきの master-tk.json
  function loadMasters() {
    return Promise.all([json('master.json'), json('master-tk.json').catch(function () { return {}; })]).then(function (m) {
      return Object.assign({}, m[0], m[1]);
    });
  }
  // 路線の一覧と、路線ごとの列車の行
  function loadAll() {
    return loadMasters().then(function (masters) {
      var codes = LINES.map(function (l) { return l.code; }).filter(function (c) { return masters[c]; });
      return Promise.all(codes.map(function (c) { return json(c + '_trains.json'); })).then(function (list) {
        var trains = {};
        codes.forEach(function (c, i) { trains[c] = list[i]; });
        return { masters: masters, trains: trains };
      });
    });
  }
  function showError(id) {
    var node = byId(id);
    if (node) node.parentNode.appendChild(el('p', { class: 'error', text: 'データを読み込めませんでした' }));
  }

  // 読み込んで中身が増えると、位置がずれる。リンク先(#stations・#stops・#line-TK など)へ、もう一度移る
  function scrollToHash() {
    var target = location.hash && byId(location.hash.slice(1));
    if (target) target.scrollIntoView();
  }

  function renderMap(masters) {
    var frame = byId('map');
    if (!frame || !window.NizakiMap) return;
    var legend = byId('legend');
    LINES.filter(function (l) { return masters[l.code]; }).forEach(function (line) {
      legend.appendChild(el('li', { color: line.color, text: line.name }));
    });
    window.NizakiMap.render(frame, masters, LINES);
  }

  function renderLines(masters) {
    renderMap(masters);
    var list = byId('linelist');
    var boards = byId('stationlists');
    var shown = LINES.filter(function (l) { return masters[l.code]; });
    shown.forEach(function (line) {
      var m = masters[line.code];
      var first = m.stations[0][0];
      var last = m.stations[m.stations.length - 1][0];
      var section = m.loop ? first + ' 〜 ' + last + ' 〜 ' + first : first + ' 〜 ' + last;
      list.appendChild(el('li', {}, [el('a', { href: '#line-' + line.code, color: line.color }, [
        el('i'), el('b', { text: line.name }), el('small', { text: section }), el('em', { text: lineKm(line.code, m).toFixed(1) + 'km' })
      ])]));

      var title = el('h3', { text: line.name });
      if (m.loop) title.appendChild(el('span', { class: 'loop-label', text: '環状' }));
      var stations = m.stations.map(function (s) {
        return el('li', {}, [el('span', { class: 'rail' }), el('a', { href: stationHref(s[0]), text: s[0] }), el('span', { class: 'km', text: s[1].toFixed(1) })]);
      });
      boards.appendChild(el('div', { id: 'line-' + line.code, color: line.color }, [
        el('div', { class: 'line-title' }, [title, el('span', { class: 'km', text: lineKm(line.code, m).toFixed(1) + 'km' })]),
        el('ul', { class: m.loop ? 'stations loop' : 'stations' }, stations)
      ]));
    });
    scrollToHash();
  }

  function renderTrains(masters, trains) {
    var tables = byId('stop-tables');
    LINES.filter(function (l) { return masters[l.code]; }).forEach(function (line) {
      var m = masters[line.code];
      var pattern = stopPattern(m, trains[line.code]);
      var colorOf = function (type) { var t = TYPES.filter(function (x) { return x[0] === type; })[0]; return t ? t[1] : '#64748b'; };
      var head = el('tr', {}, [el('th', { scope: 'col' })].concat(pattern.map(function (p) {
        return el('th', { scope: 'col', color: colorOf(p.type) }, [el('span', {}, splitLatin(p.type).map(function (x) {
          return x.latin ? el('span', { class: 'latin', text: x.t }) : document.createTextNode(x.t);
        }))]);
      })));
      var body = m.stations.map(function (s, i) {
        return el('tr', {}, [el('th', { scope: 'row', text: s[0] })].concat(pattern.map(function (p) {
          return el('td', { color: colorOf(p.type) }, p.stops[i] ? [el('i', { role: 'img', 'aria-label': '停車' })] : []);
        })));
      });
      tables.appendChild(el('div', { id: 'stops-' + line.code, class: 'stop-line', color: line.color }, [
        el('div', { class: 'line-title' }, [el('h3', { text: line.name })]),
        el('table', { class: 'stop-table' }, [el('thead', {}, [head]), el('tbody', {}, body)])
      ].concat(STOP_NOTES[line.code] ? [el('p', { class: 'stop-note', text: STOP_NOTES[line.code] })] : [])));
    });
    scrollToHash();
  }

  // ---------- 列車の一覧と、列車ごとのページ ----------
  var trainHref = function (key) { return 'train.html?t=' + key; };
  // 写真があれば写真。無ければ、ロゴか名前の空き枠(各線は、路線の色の帯を上に引く)。
  // noName: 下に名前を出すタイルでは、枠の中に名前を入れない
  function face(key, alt, noName) {
    var t = TRAINS[key];
    if (t.photo) return el('span', { class: 'face' }, [el('img', { src: t.photo, alt: alt })]);
    var box = el('span', t.code ? { class: 'face empty line', color: lineOf(t.code).color } : { class: 'face empty' });
    if (t.logo) box.appendChild(el('img', { src: t.logo, alt: '' }));
    if (!noName) box.appendChild(el('b', { text: trainName(key) }));
    return box;
  }
  function tile(key) {
    var picture = face(key, '', true);
    picture.setAttribute('aria-hidden', 'true'); // 名前は、下の文字で読む
    return el('li', {}, [el('a', { href: trainHref(key) }, [picture, el('span', { class: 'mcap', text: trainName(key) })])]);
  }
  // 流れる写真の1段。1組を、段の半分が画面より広くなるまで並べ、同じものをもう半分並べて、切れ目なく流す。
  // 2組目からは写し(読み上げと Tab の移動の対象にしない)
  function buildFlow(track) {
    var keys = track.getAttribute('data-keys').split(',');
    var cell = window.matchMedia && window.matchMedia('(min-width: 768px)').matches ? 308 : 208; // 1枚の幅 + 間(site.css の .mq a)
    var view = Math.max(window.innerWidth || 0, window.screen ? window.screen.width : 0); // 窓を後から広げても、途切れない
    var times = Math.max(1, Math.ceil(view / (cell * keys.length)));
    for (var n = 0; n < times * 2; n++) {
      keys.forEach(function (key) {
        var a = el('a', { href: trainHref(key), 'aria-label': trainName(key) }, [face(key, '')]);
        if (TRAINS[key].photo) a.appendChild(el('span', { class: 'veil', 'aria-hidden': 'true', text: trainName(key) }));
        if (n > 0) {
          a.setAttribute('aria-hidden', 'true');
          a.setAttribute('tabindex', '-1');
        }
        track.appendChild(a);
      });
    }
    track.style.animationDuration = (keys.length * times * 8) + 's';
  }
  function setupTrainList() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-tiles]'), function (list) {
      list.getAttribute('data-tiles').split(',').forEach(function (key) { list.appendChild(tile(key)); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-keys]'), buildFlow);
  }

  var yen = function (n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ',') + '円'; };
  function factRow(head, text) { return el('tr', {}, [el('th', { scope: 'row', text: head }), el('td', { text: text })]); }
  // 列車ごとのページ。知らない名前は、特急めぐり
  function renderTrainPage(box, key) {
    if (!Object.prototype.hasOwnProperty.call(TRAINS, key)) key = 'meguri';
    var t = TRAINS[key];
    var express = !t.code;
    var name = trainName(key);
    var add = function (node) { box.appendChild(node); };
    var group = function (text) { add(el('h2', { class: 'group', text: text })); };
    document.title = name + ' | 神埼鉄道グループ';
    var facts = el('tbody');
    add(el('h1', { class: 'title', text: express ? name : name + 'の列車' }));
    group('基本情報');
    add(el('div', { class: 'basic' }, [el('div', {}, [face(key, name)]), el('table', {}, [facts])]));
    if (t.logos) add(el('div', { class: 'mlogos' }, t.logos.map(function (l) { return el('img', { src: l[0], alt: l[1] }); })));
    var acts = [['時刻表', '../?go=timetable'], ['運行情報', 'index.html#h-status']].concat(express ? [['アプリで予約', '../?go=reservation']] : []);
    add(el('div', { class: 'acts' }, acts.map(function (a) { return el('a', { href: a[1], text: a[0] }); })));
    if (t.seats) {
      group('座席と特急料金');
      add(el('table', { class: 'fee' }, [el('tbody', {}, t.seats.map(function (s) { return factRow(s[0], yen(s[1])); }))]));
      if (t.note) add(el('p', { class: 'small', text: t.note }));
      add(el('p', { class: 'small', text: '乗車券の運賃が別にかかります。' }));
    }
    if (t.features) {
      group('車両の特徴');
      add(el('ul', { class: 'feat' }, t.features.map(function (f) { return el('li', { text: f }); })));
    }
    if (t.about) {
      group(t.about[0]);
      add(el('p', { class: 'about', text: t.about[1] }));
    }
    group(express ? 'ほかの特急' : 'ほかの路線の列車');
    add(el('ul', { class: 'tiles' }, Object.keys(TRAINS).filter(function (k) { return k !== key && !TRAINS[k].code === express; }).map(tile)));
    add(el('div', { class: 'center' }, [el('a', { class: 'back', href: 'trains.html', text: '‹ 列車一覧に戻る' })]));
    return { key: key, facts: facts };
  }

  function renderKm(masters) {
    var body = byId('km-table').tBodies[0];
    LINES.filter(function (l) { return masters[l.code]; }).forEach(function (line) {
      var m = masters[line.code];
      body.appendChild(el('tr', {}, [el('th', { scope: 'row', text: line.name }), el('td', { class: 'num', text: lineKm(line.code, m).toFixed(1) + 'km' })]));
    });
  }

  // 上の帯の「路線・駅」「列車」: 文字と矢印のボタンを押すと、下に一覧が開く。もう一度押す・外を押す・Esc で閉じる(ボタンの外の余白は、そのページへ移るリンク)
  function setupMenu() {
    var buttons = Array.prototype.slice.call(document.querySelectorAll('.nav button[aria-controls], .gnav button[aria-controls]'));
    if (!buttons.length) return;
    var opened = null;
    var panelOf = function (b) { return byId(b.getAttribute('aria-controls')); };
    function close(refocus) {
      if (!opened) return;
      var b = opened;
      opened = null;
      b.setAttribute('aria-expanded', 'false');
      panelOf(b).hidden = true;
      if (refocus) b.focus();
    }
    buttons.forEach(function (b) {
      b.addEventListener('click', function (e) {
        var again = opened === b;
        close(false);
        if (again) return;
        opened = b;
        b.setAttribute('aria-expanded', 'true');
        panelOf(b).hidden = false;
        if (e.detail === 0) panelOf(b).querySelector('a').focus(); // キーボードで開いたときは、中の1つ目へ
      });
    });
    // 一覧の中の行き先を選んだときも、先に閉じる(閉じてから移るので、位置がずれない)
    document.addEventListener('click', function (e) {
      if (!opened || opened.contains(e.target)) return;
      if (panelOf(opened).contains(e.target) && !e.target.closest('a')) return;
      close(false);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(true); });
    // iPhone の Safari は、何も付いていない所を押しても、click が document まで届かない
    Array.prototype.forEach.call(document.body.children, function (c) { c.addEventListener('click', function () {}); });
  }

  // ---------- トップの大きな画像(数秒ごとに横へ切り替わる) ----------
  var SLIDE_MS = 5000;
  // 画像 i の位置。いまの画像 cur を 0 として、右隣が 1、左隣が -1(n 枚を一周して、近い向きで数える)
  function slideOffset(i, cur, n) {
    var d = (i - cur + n) % n;
    return d > n / 2 ? d - n : d;
  }
  // 期間の決まっている告知(data-until)は、その時刻を過ぎたら、画像と下の見出しを一緒に外す(点の数も、見出しの順も、ずれない)
  function dropExpired(slides, caps, now) {
    for (var i = slides.length - 1; i >= 0; i--) {
      var until = slides[i].getAttribute('data-until');
      if (!until || now < Date.parse(until)) continue;
      slides[i].remove();
      caps[i].remove();
      slides.splice(i, 1);
      caps.splice(i, 1);
    }
  }
  function setupSlides() {
    var root = byId('hero');
    if (!root) return;
    var slides = Array.prototype.slice.call(root.querySelectorAll('.slide'));
    var caps = Array.prototype.slice.call(root.querySelectorAll('.cap'));
    var pager = root.querySelector('.pager');
    var box = byId('hero-dots');
    dropExpired(slides, caps, Date.now());
    var n = slides.length;
    var cur = 0;
    var timer = 0;
    var holds = {}; // 止めている理由: hover(マウスを載せている)・touch(指を置いている)・focus(キーボードで操作中)・hidden(別のタブ)
    var holding = function () { return Object.keys(holds).some(function (k) { return holds[k]; }); }; // 端末の「動きを減らす」では止めない

    var dots = slides.map(function (s, i) {
      var b = el('button', { type: 'button', 'aria-label': (i + 1) + '枚目' });
      b.addEventListener('click', function () { show(i); });
      box.appendChild(b);
      return b;
    });
    function schedule() {
      clearTimeout(timer);
      if (!holding()) timer = setTimeout(function () { show(cur + 1); }, SLIDE_MS);
    }
    function hold(reason, on) {
      holds[reason] = on;
      schedule();
    }
    function show(next, first) {
      var prev = cur;
      cur = (next + n) % n;
      slides.forEach(function (s, i) {
        var d = slideOffset(i, cur, n);
        // 端から端へ回り込む画像は、動かさずに置き直す(横切るところを見せない)
        var jump = !first && Math.abs(d - slideOffset(i, prev, n)) > 1;
        if (jump) s.style.transition = 'none';
        s.style.transform = 'translateX(' + d * 100 + '%)';
        if (jump) {
          void s.offsetWidth;
          s.style.transition = '';
        }
        s.setAttribute('aria-hidden', i === cur ? 'false' : 'true');
        s.querySelector('a').setAttribute('tabindex', i === cur ? '0' : '-1');
        caps[i].className = i === cur ? 'cap on' : 'cap';
        if (i === cur) dots[i].setAttribute('aria-current', 'true');
        else dots[i].removeAttribute('aria-current');
      });
      schedule();
    }

    Array.prototype.forEach.call(pager.querySelectorAll('[data-step]'), function (b) {
      b.addEventListener('click', function () { show(cur + Number(b.getAttribute('data-step'))); });
    });
    root.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hold('hover', true); });
    root.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hold('hover', false); });
    root.addEventListener('touchstart', function () { hold('touch', true); }, { passive: true });
    root.addEventListener('touchend', function () { hold('touch', false); });
    root.addEventListener('touchcancel', function () { hold('touch', false); });
    root.addEventListener('focusin', function (e) { if (e.target.matches(':focus-visible')) hold('focus', true); });
    root.addEventListener('focusout', function (e) { if (!root.contains(e.relatedTarget)) hold('focus', false); });
    document.addEventListener('visibilitychange', function () { hold('hidden', document.hidden); });

    // 画像を指(マウスのドラッグも同じ)でなぞって切り替える。画像が指についてきて、離すと、一定以上動いていれば隣へ、足りなければ戻る。
    // 縦のスクロールは奪わない(CSS の touch-action: pan-y)。なぞったあとの click は、画像のリンクに通さない
    var view = root.querySelector('.view');
    var drag = null; // { id, x, y, t, dx, on }: on は、横になぞり始めたあと
    var suppress = false;
    function place(dx) {
      slides.forEach(function (s, i) {
        s.style.transform = 'translateX(calc(' + slideOffset(i, cur, n) * 100 + '% + ' + dx + 'px))';
      });
    }
    function endDrag(e, cancelled) {
      var d = drag;
      if (!d || e.pointerId !== d.id) return;
      drag = null;
      if (!d.on) return;
      suppress = true;
      setTimeout(function () { suppress = false; }, 50);
      var dt = Math.max(1, Date.now() - d.t);
      var far = Math.abs(d.dx) > Math.min(80, view.clientWidth * 0.2);
      var fast = Math.abs(d.dx) > 24 && Math.abs(d.dx) / dt > 0.4;
      slides.forEach(function (s) { s.style.transition = ''; });
      void view.offsetWidth;
      holds.drag = false;
      show(cur + (!cancelled && (far || fast) ? (d.dx < 0 ? 1 : -1) : 0)); // show が、自動切り替えの数えなおしもする
    }
    if (view) {
      view.addEventListener('pointerdown', function (e) {
        if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
        suppress = false;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), dx: 0, on: false };
      });
      view.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        if (!drag.on) {
          if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // 縦の動きは、ページのスクロールに任せる
          if (Math.abs(dx) < 8) return;
          drag.on = true;
          drag.x = e.clientX; // ここから、画像がついてくる
          dx = 0;
          holds.drag = true;
          clearTimeout(timer);
          slides.forEach(function (s) { s.style.transition = 'none'; });
          try { view.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても、画像の上では動く */ }
        }
        var w = view.clientWidth;
        drag.dx = Math.max(-w, Math.min(w, dx));
        place(drag.dx);
      });
      view.addEventListener('pointerup', function (e) { endDrag(e, false); });
      view.addEventListener('pointercancel', function (e) { endDrag(e, true); });
      view.addEventListener('dragstart', function (e) { e.preventDefault(); }); // 画像やリンクを、ブラウザの「ドラッグ」で持ち上げない
      root.addEventListener('click', function (e) {
        if (!suppress) return;
        e.preventDefault();
        e.stopPropagation();
      }, true);
    }

    holds.hidden = document.hidden;
    pager.hidden = false;
    show(0, true);
  }

  // 同じページの中の移動は、滑らかに送る。ほかのページから #… で来たとき(読み込み時の移動と scrollToHash)は、
  // 一瞬のまま(CSS の scroll-behavior は使わない)。端末の「動きを減らす」の設定でも、滑らかに送る。
  // メニューの中のリンクは、setupMenu が先に一覧を閉じてから、ここに来る(閉じたあとの位置へ送る)
  function setupJump() {
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var link = e.target.closest && e.target.closest('a[href]');
      if (!link || link.getAttribute('target')) return;
      var to = new URL(link.getAttribute('href'), location.href);
      if (to.origin !== location.origin || to.pathname !== location.pathname || to.search !== location.search) return;
      var target = to.hash && byId(to.hash.slice(1));
      if (!target) return;
      e.preventDefault();
      if (location.hash !== to.hash) history.pushState(null, '', to.hash);
      target.scrollIntoView({ behavior: 'smooth' });
      // 次の Tab が、移った先から始まるようにする(ブラウザの #… の移動と同じ)
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  }

  function start() {
    setupMenu();
    setupJump();
    setupSlides();
    applyPeriod(document.querySelectorAll('[data-until]:not(.slide), [data-from]'), Date.now());
    renderImportant(byId('important'), IMPORTANT, Date.now());
    setupStatusBar();
    setupNewsTabs();
    setupTrainList();
    loadStatus();
    if (byId('linelist')) loadMasters().then(renderLines).catch(function () { showError('linelist'); });
    if (byId('km-table')) loadMasters().then(renderKm).catch(function () { showError('km-table'); });
    if (byId('stop-tables')) {
      loadAll()
        .then(function (d) { renderTrains(d.masters, d.trains); })
        .catch(function () { showError('stop-tables'); });
    }
    if (byId('train')) {
      var page = renderTrainPage(byId('train'), new URLSearchParams(location.search).get('t'));
      loadAll()
        .then(function (d) { trainRows(page.key, d.masters, d.trains).forEach(function (r) { page.facts.appendChild(factRow(r[0], r[1])); }); })
        .catch(function () { showError('train'); });
    }
    if (byId('station')) {
      var name = new URLSearchParams(location.search).get('name') || '';
      Promise.all([loadAll(), load('other-lines.json')])
        .then(function (r) { renderStation(stationInfo(name, r[0].masters, r[0].trains), otherLinesOf(name, r[1])); })
        .catch(function () { showError('station'); });
    }
  }

  // テストと、画面の確認(運行情報の3つの印を出してみる)に使う
  window.NizakiSite = { LINES: LINES, LOOP_KM: LOOP_KM, EXPRESS: EXPRESS, displayType: displayType, expressStops: expressStops, TRAINS: TRAINS, trainRows: trainRows, stopPattern: stopPattern, lineKm: lineKm, statusOf: statusOf, renderStatus: renderStatus, stationInfo: stationInfo, otherLinesOf: otherLinesOf, stationHref: stationHref, slideOffset: slideOffset, dropExpired: dropExpired, summaryOf: summaryOf, applyPeriod: applyPeriod, renderImportant: renderImportant, IMPORTANT: IMPORTANT, splitLatin: splitLatin, STOP_NOTES: STOP_NOTES };

  if (typeof document !== 'undefined' && document.getElementById) start();
})();
