// 路線図(5路線を1枚にまとめた簡単な図)。地図どおりの形ではなく、乗り換え駅と、環状線が分かることを優先した略図。
// 駅の位置は、下の表で決める。駅名と並び順は、ダイヤのデータと同じ(テストで確かめる)。
// 高さを決めた枠の中で、図を動かす。2本指(スマホの指・パソコンのトラックパッド)で拡大と移動。マウスは「＋」「−」とドラッグ。
// 1本指と、マウスのホイールは、ページのスクロール。図の外では、何もしない。
(function () {
  'use strict';

  // 図の範囲(SVG の viewBox)と、いちばん大きくできる倍率
  var BOX = { x: 60, y: 30, w: 810, h: 2320 };
  var MAX_ZOOM = 6;
  // 開いたときに見せる範囲: 大宮〜東京の環(全体を枠に収めると、駅名が読めない大きさになる。全体は「−」で見る)
  var HOME = { x: 60, y: 940, w: 810, h: 1020 };

  // 駅の位置 [x, y, 名前を置く側]。側: r=右 l=左 a=上 b=下 al=左上
  var POS = {
    // 東京〜大宮の環(埼千環状線)
    '東京': [540, 1900, 'al'], '南千住': [720, 1760, 'r'], '北千住': [720, 1600, 'r'], '綾瀬': [720, 1450, 'r'], '松戸': [720, 1300, 'l'], '柏': [720, 1000, 'a'],
    '七光台': [624, 1000, 'a'], '春日部': [536, 1000, 'a'], '地下鉄岩槻': [432, 1000, 'a'], '大宮公園': [336, 1000, 'b'], '大宮': [240, 1000, 'al'],
    'さいたま新都心': [240, 1150, 'r'], '南浦和': [240, 1228, 'r'], '川口': [240, 1305, 'r'], '赤羽': [240, 1383, 'r'], '志村坂上': [240, 1460, 'r'],
    '上板橋': [240, 1538, 'r'], '小竹向原': [240, 1615, 'r'], '池袋': [240, 1693, 'r'], '新宿': [240, 1770, 'r'],
    // 神埼線(環の内側を北へ、大宮から外側を回って横浜へ)
    '浅草': [630, 1750, 'l'], '足立': [624, 1440, 'l'], '草加': [624, 1318, 'l'], '越谷レイクタウン': [624, 1195, 'l'],
    '北春日部': [532, 1075, 'b'], '蓮田': [372, 1075, 'b'], '丸山': [308, 1075, 'b'],
    '朝霞台': [90, 1130, 'r'], '新座': [90, 1240, 'r'], 'ひばりヶ丘': [90, 1350, 'r'], '田無': [90, 1460, 'r'], '武蔵境': [90, 1570, 'r'],
    '中三鷹': [90, 1680, 'r'], '調布': [90, 1790, 'r'], '生田': [90, 1900, 'r'], '溝の口': [90, 2010, 'r'], '新横浜': [90, 2120, 'r'], '横浜': [240, 2300, 'b'],
    // 神埼高速線
    '新橋': [540, 1980, 'r'], '品川': [540, 2060, 'r'], '大井町': [540, 2140, 'r'], '平和島': [540, 2220, 'r'],
    '地下鉄蒲田': [476, 2300, 'b'], '川崎': [376, 2300, 'b'], '鶴見': [305, 2300, 'b'],
    // 土浦線(松戸から北へ)
    '新松戸': [840, 1200, 'l'], '松が丘': [840, 1100, 'l'], '守谷': [840, 920, 'l'], '谷井田': [840, 870, 'l'], '森の里': [840, 820, 'l'], '荒川沖': [840, 770, 'l'],
    '土浦': [840, 720, 'l'], '高浜': [840, 670, 'l'], '茨城空港': [840, 620, 'l'], '鹿島旭': [840, 570, 'l'], '大洗': [840, 520, 'l'], '那珂湊': [840, 470, 'l'],
    '平磯': [840, 420, 'l'], 'ひたちなか海浜公園': [840, 370, 'l'], '久慈川': [840, 320, 'l'], '大甕': [840, 270, 'l'], '東大沼': [840, 220, 'l'],
    '多賀': [840, 170, 'l'], '会瀬': [840, 120, 'l'], '日立': [840, 70, 'l'],
    // 高宮線(大宮から北へ)
    '羽貫': [240, 928, 'r'], '加須': [240, 856, 'r'], '古河': [240, 784, 'r'], '八俣': [240, 712, 'r'], '下妻': [240, 640, 'r'], '騰波ノ江': [240, 568, 'r'],
    '新治': [240, 496, 'r'], '栃木県総合運動公園': [240, 424, 'r'], '群馬製作所': [240, 352, 'r'], '宇都宮': [240, 280, 'r'], '清原': [240, 208, 'r'], '高根沢': [240, 136, 'r']
  };

  // 線の通り道: 駅名と、曲がり角 [x, y]。描く順(後の線が上)
  var PATHS = [
    { code: 'TC', path: ['松戸', [780, 1300], [840, 1240], '新松戸', '松が丘', [840, 1060], '柏', [840, 940], '守谷', '谷井田', '森の里', '荒川沖', '土浦', '高浜', '茨城空港', '鹿島旭', '大洗', '那珂湊', '平磯', 'ひたちなか海浜公園', '久慈川', '大甕', '東大沼', '多賀', '会瀬', '日立'] },
    { code: 'TK', path: ['大宮', '羽貫', '加須', '古河', '八俣', '下妻', '騰波ノ江', '新治', '栃木県総合運動公園', '群馬製作所', '宇都宮', '清原', '高根沢'] },
    { code: 'SC', loop: true, path: ['東京', [650, 1900], [720, 1830], '南千住', '北千住', '綾瀬', '松戸', '柏', '七光台', '春日部', '地下鉄岩槻', '大宮公園', '大宮', 'さいたま新都心', '南浦和', '川口', '赤羽', '志村坂上', '上板橋', '小竹向原', '池袋', '新宿', [240, 1830], [310, 1900]] },
    { code: 'Y', path: ['東京', '浅草', '北千住', [624, 1504], '足立', '草加', '越谷レイクタウン', '七光台', [578, 1075], '北春日部', [477, 1075], '地下鉄岩槻', [387, 1075], '蓮田', '丸山', [285, 1075], '大宮', [150, 1000], [90, 1060], '朝霞台', '新座', 'ひばりヶ丘', '田無', '武蔵境', '中三鷹', '調布', '生田', '溝の口', '新横浜', [90, 2230], [160, 2300], '横浜'] },
    { code: 'NI', path: ['東京', '新橋', '品川', '大井町', '平和島', [540, 2250], [490, 2300], '地下鉄蒲田', '川崎', '鶴見', '横浜'] }
  ];

  // 名前を置く位置と、そろえ方
  var LABEL = { r: [20, 8, 'start'], l: [-20, 8, 'end'], a: [0, -22, 'middle'], b: [0, 36, 'middle'], al: [-16, -18, 'end'] };

  // ---------- 拡大と移動(画面を持たない) ----------
  // view は、枠の中に見えている範囲。縦横比(h / w)は、枠に合わせる
  // 幅の下限は図の幅の 1/MAX_ZOOM。上限は、図の全体が枠に収まる幅
  function limitW(w, aspect) {
    return Math.min(Math.max(BOX.w, BOX.h / aspect), Math.max(BOX.w / MAX_ZOOM, w));
  }
  // 図より広く見ているときは真ん中に置き、狭いときは、図の外へ出さない
  function place(pos, size, start, length) {
    return size >= length ? start - (size - length) / 2 : Math.min(start + length - size, Math.max(start, pos));
  }
  function clamp(v) {
    var aspect = v.h / v.w;
    var w = limitW(v.w, aspect);
    var h = w * aspect;
    return { x: place(v.x, w, BOX.x, BOX.w), y: place(v.y, h, BOX.y, BOX.h), w: w, h: h };
  }
  // region の全部が入る、縦横比 aspect の見え方
  function fit(region, aspect) {
    var w = Math.max(region.w, region.h / aspect);
    var h = w * aspect;
    return clamp({ x: region.x + (region.w - w) / 2, y: region.y + (region.h - h) / 2, w: w, h: h });
  }
  // factor 倍に拡大。(fx, fy) は、動かさない点(枠の中の割合 0〜1)
  function zoomAt(view, factor, fx, fy) {
    var aspect = view.h / view.w;
    var w = limitW(view.w / factor, aspect);
    var h = w * aspect;
    return clamp({ x: view.x + (view.w - w) * fx, y: view.y + (view.h - h) * fy, w: w, h: h });
  }
  // 指を (dx, dy)(枠の幅・高さに対する割合)だけ動かしたぶん、図を動かす
  function panBy(view, dx, dy) {
    return clamp({ x: view.x - dx * view.w, y: view.y - dy * view.h, w: view.w, h: view.h });
  }
  // マウスのホイールの1段か。ブラウザは区別を教えないので、見分けの目安:
  // 行単位で届く(Firefox)か、縦だけで 120 の倍数(Chrome・Safari)。トラックパッドは、細かい値が続けて届く
  function isMouseWheel(e) {
    if (e.deltaMode !== 0) return true;
    return e.deltaX === 0 && !!e.wheelDeltaY && e.wheelDeltaY % 120 === 0;
  }

  // ---------- 画面 ----------
  function svg(tag, attrs, children) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }
  function pointOf(step) { return typeof step === 'string' ? POS[step] : step; }

  // masters: 路線ごとの駅の並び。lines: 路線の色(site.js の LINES)
  function draw(masters, lines, links) {
    var color = {};
    var count = {};
    var first = {};
    lines.forEach(function (l) { color[l.code] = l.color; });
    var paths = PATHS.filter(function (p) { return masters[p.code]; }).map(function (p) {
      var d = p.path.map(function (step, i) { var pt = pointOf(step); return (i ? 'L' : 'M') + pt[0] + ' ' + pt[1]; }).join(' ');
      masters[p.code].stations.forEach(function (s) {
        count[s[0]] = (count[s[0]] || 0) + 1;
        first[s[0]] = p.code;
      });
      return svg('path', { d: p.loop ? d + ' Z' : d, fill: 'none', stroke: color[p.code], 'stroke-width': 12, 'stroke-linejoin': 'miter' });
    });
    var stations = Object.keys(count).filter(function (name) { return POS[name]; }).map(function (name) {
      var pos = POS[name];
      var hub = count[name] > 1;
      var size = hub ? 28 : 16;
      var label = LABEL[pos[2]];
      var attrs = { class: hub ? 'st hub' : 'st' };
      if (links) attrs.href = 'station.html?name=' + encodeURIComponent(name);
      return svg('a', attrs, [
        svg('rect', { class: 'hit', x: pos[0] - 24, y: pos[1] - 24, width: 48, height: 48 }),
        svg('rect', { class: 'dot', x: pos[0] - size / 2, y: pos[1] - size / 2, width: size, height: size, stroke: hub ? '#1f3256' : color[first[name]] }),
        svg('text', { x: pos[0] + label[0], y: pos[1] + label[1], 'text-anchor': label[2], text: name })
      ]);
    });
    return svg('svg', { viewBox: [BOX.x, BOX.y, BOX.w, BOX.h].join(' '), role: 'group', 'aria-label': '路線図' }, paths.concat(stations));
  }

  function setup(frame, picture, buttons) {
    var added = []; // 付けた順に覚えておき、閉じるとき(アプリの路線図)に外す
    function on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      added.push([target, type, fn, opts]);
    }
    function aspect() {
      var r = picture.getBoundingClientRect();
      return r.width && r.height ? r.height / r.width : BOX.h / BOX.w;
    }
    var view = fit(HOME, aspect());
    var wheel = { at: -1000, inside: false, trackpad: false };
    var dragged = false; // 指やマウスを動かしたあとは、駅を開かない
    var pinch = null;
    var mouse = null;
    var gesture = 1;
    function apply(next) {
      var moved = next.x !== view.x || next.y !== view.y || next.w !== view.w;
      view = next;
      picture.setAttribute('viewBox', [view.x, view.y, view.w, view.h].join(' '));
      return moved;
    }
    apply(view);
    // 画面の向きや大きさが変わったら、幅と真ん中を保って、枠の形に合わせ直す
    on(window, 'resize', function () {
      var a = aspect();
      apply(clamp({ x: view.x, y: view.y + (view.h - view.w * a) / 2, w: view.w, h: view.w * a }));
    });
    function drag(dx, dy) {
      var r = picture.getBoundingClientRect();
      return apply(panBy(view, dx / r.width, dy / r.height));
    }
    function zoom(factor, clientX, clientY) {
      var r = picture.getBoundingClientRect();
      apply(zoomAt(view, factor, (clientX - r.left) / r.width, (clientY - r.top) / r.height));
    }

    // 指: 1本は、ページの普通のスクロール(CSS の touch-action)。2本で、拡大と移動
    function two(e) {
      var a = e.touches[0];
      var b = e.touches[1];
      return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
    }
    on(frame, 'touchstart', function (e) {
      if (e.touches.length === 1) dragged = false;
      if (e.touches.length < 2) return;
      dragged = true;
      pinch = two(e);
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    on(frame, 'touchmove', function (e) {
      if (e.touches.length < 2 || !pinch) return;
      if (e.cancelable) e.preventDefault();
      var now = two(e);
      drag(now.x - pinch.x, now.y - pinch.y);
      if (pinch.d > 0 && now.d > 0) zoom(now.d / pinch.d, now.x, now.y);
      pinch = now;
    }, { passive: false });
    var end = function (e) { if (e.touches.length < 2) pinch = null; };
    on(frame, 'touchend', end);
    on(frame, 'touchcancel', end);

    // トラックパッドの2本指(wheel)。つまむ動きは ctrlKey つきで届く。
    // ページのスクロールにする(止めない)もの: マウスのホイール、図の外で始まった動きの続き、図が動かないとき(端まで来た)
    on(window, 'wheel', function (e) {
      if (e.timeStamp - wheel.at > 200) {
        wheel.inside = frame.contains(e.target);
        wheel.trackpad = false;
      }
      wheel.at = e.timeStamp;
    }, { capture: true, passive: true });
    on(frame, 'wheel', function (e) {
      if (!isMouseWheel(e)) wheel.trackpad = true;
      var unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey) {
        e.preventDefault();
        zoom(Math.exp(-e.deltaY * unit / 100), e.clientX, e.clientY);
      } else if (wheel.inside && wheel.trackpad && drag(-e.deltaX * unit, -e.deltaY * unit)) {
        e.preventDefault();
      }
    }, { passive: false });
    // パソコンの Safari の、つまむ動き(指の端末では、上の touch で扱う)
    on(frame, 'gesturestart', function (e) { e.preventDefault(); gesture = 1; });
    on(frame, 'gesturechange', function (e) {
      e.preventDefault();
      if (pinch) return;
      zoom(e.scale / gesture, e.clientX, e.clientY);
      gesture = e.scale;
    });

    // マウスのドラッグ
    on(frame, 'pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragged = false;
      mouse = { x: e.clientX, y: e.clientY };
    });
    on(window, 'pointermove', function (e) {
      if (!mouse || e.pointerType !== 'mouse') return;
      var dx = e.clientX - mouse.x;
      var dy = e.clientY - mouse.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      dragged = true;
      drag(dx, dy);
      mouse = { x: e.clientX, y: e.clientY };
    });
    on(window, 'pointerup', function () { mouse = null; });
    on(frame, 'dragstart', function (e) { e.preventDefault(); });
    on(frame, 'click', function (e) {
      if (!dragged || e.detail === 0) return; // キーボードで押したときは、開く
      e.preventDefault();
      dragged = false;
    }, true);

    // キーボードで、枠の外にある駅へ移ったときは、その駅を真ん中に出す
    on(frame, 'focusin', function (e) {
      if (!e.target.matches(':focus-visible')) return;
      var dot = e.target.querySelector('.dot');
      if (!dot) return;
      var x = +dot.getAttribute('x') + dot.getAttribute('width') / 2;
      var y = +dot.getAttribute('y') + dot.getAttribute('height') / 2;
      if (x > view.x && x < view.x + view.w && y > view.y && y < view.y + view.h) return;
      apply(clamp({ x: x - view.w / 2, y: y - view.h / 2, w: view.w, h: view.h }));
    });

    // 「＋」「−」: 図の、いま画面に見えている部分の真ん中を中心に
    buttons.forEach(function (b) {
      on(b, 'click', function () {
        var r = picture.getBoundingClientRect();
        var top = Math.max(r.top, 0);
        var bottom = Math.min(r.bottom, window.innerHeight);
        zoom(b.getAttribute('data-zoom') === 'in' ? 1.6 : 1 / 1.6, r.left + r.width / 2, bottom > top ? (top + bottom) / 2 : r.top + r.height / 2);
      });
    });
      return function () {
      added.forEach(function (a) { a[0].removeEventListener(a[1], a[2], a[3]); });
      picture.remove();
    };
  }

  // options.links が false なら、駅を押しても何も開かない(駅のページが無い、アプリの路線図)
  function render(frame, masters, lines, options) {
    var picture = draw(masters, lines, !options || options.links !== false);
    frame.appendChild(picture);
    return setup(frame, picture, Array.prototype.slice.call(frame.querySelectorAll('[data-zoom]')));
  }

  if (typeof window !== 'undefined') window.NizakiMap = { BOX: BOX, HOME: HOME, MAX_ZOOM: MAX_ZOOM, POS: POS, PATHS: PATHS, LABEL: LABEL, fit: fit, zoomAt: zoomAt, panBy: panBy, isMouseWheel: isMouseWheel, render: render };
})();
