// 路線図(5路線を1枚にまとめた簡単な図)。地図どおりの形ではなく、乗り換え駅と、環状線が分かることを優先した略図。
// 駅の位置は、下の表で決める。駅名と並び順は、ダイヤのデータと同じ(テストで確かめる)。
// 2本指(スマホの指・パソコンのトラックパッド)で拡大と移動。マウスは「＋」「−」とドラッグ。図の外では、何もしない。
(function () {
  'use strict';

  // 図の範囲(SVG の viewBox)と、いちばん大きくできる倍率
  var BOX = { x: 60, y: 30, w: 810, h: 2320 };
  var MAX_ZOOM = 6;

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
  function clamp(v) {
    var w = Math.min(BOX.w, Math.max(BOX.w / MAX_ZOOM, v.w));
    var h = w * BOX.h / BOX.w;
    return {
      x: Math.min(BOX.x + BOX.w - w, Math.max(BOX.x, v.x)),
      y: Math.min(BOX.y + BOX.h - h, Math.max(BOX.y, v.y)),
      w: w,
      h: h
    };
  }
  // factor 倍に拡大。(fx, fy) は、動かさない点(枠の中の割合 0〜1)
  function zoomAt(view, factor, fx, fy) {
    var w = Math.min(BOX.w, Math.max(BOX.w / MAX_ZOOM, view.w / factor));
    var h = w * BOX.h / BOX.w;
    return clamp({ x: view.x + (view.w - w) * fx, y: view.y + (view.h - h) * fy, w: w, h: h });
  }
  // 指を (dx, dy)(枠の幅・高さに対する割合)だけ動かしたぶん、図を動かす
  function panBy(view, dx, dy) {
    return clamp({ x: view.x - dx * view.w, y: view.y - dy * view.h, w: view.w, h: view.h });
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
  function draw(masters, lines) {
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
      return svg('a', { href: 'station.html?name=' + encodeURIComponent(name), class: hub ? 'st hub' : 'st' }, [
        svg('rect', { class: 'hit', x: pos[0] - 24, y: pos[1] - 24, width: 48, height: 48 }),
        svg('rect', { class: 'dot', x: pos[0] - size / 2, y: pos[1] - size / 2, width: size, height: size, stroke: hub ? '#1f3256' : color[first[name]] }),
        svg('text', { x: pos[0] + label[0], y: pos[1] + label[1], 'text-anchor': label[2], text: name })
      ]);
    });
    return svg('svg', { viewBox: [BOX.x, BOX.y, BOX.w, BOX.h].join(' '), role: 'group', 'aria-label': '路線図' }, paths.concat(stations));
  }

  function setup(frame, picture, buttons) {
    var view = { x: BOX.x, y: BOX.y, w: BOX.w, h: BOX.h };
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
    frame.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) dragged = false;
      if (e.touches.length < 2) return;
      dragged = true;
      pinch = two(e);
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    frame.addEventListener('touchmove', function (e) {
      if (e.touches.length < 2 || !pinch) return;
      if (e.cancelable) e.preventDefault();
      var now = two(e);
      drag(now.x - pinch.x, now.y - pinch.y);
      if (pinch.d > 0 && now.d > 0) zoom(now.d / pinch.d, now.x, now.y);
      pinch = now;
    }, { passive: false });
    var end = function (e) { if (e.touches.length < 2) pinch = null; };
    frame.addEventListener('touchend', end);
    frame.addEventListener('touchcancel', end);

    // トラックパッドの2本指(wheel)。つまむ動きは ctrlKey つきで届く。
    // 図が動かないとき(全体が見えている・端まで来た)は、止めずに、ページのスクロールにする
    frame.addEventListener('wheel', function (e) {
      var unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey) {
        e.preventDefault();
        zoom(Math.exp(-e.deltaY * unit / 100), e.clientX, e.clientY);
      } else if (drag(-e.deltaX * unit, -e.deltaY * unit)) {
        e.preventDefault();
      }
    }, { passive: false });
    // パソコンの Safari の、つまむ動き(指の端末では、上の touch で扱う)
    frame.addEventListener('gesturestart', function (e) { e.preventDefault(); gesture = 1; });
    frame.addEventListener('gesturechange', function (e) {
      e.preventDefault();
      if (pinch) return;
      zoom(e.scale / gesture, e.clientX, e.clientY);
      gesture = e.scale;
    });

    // マウスのドラッグ
    frame.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragged = false;
      mouse = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', function (e) {
      if (!mouse || e.pointerType !== 'mouse') return;
      var dx = e.clientX - mouse.x;
      var dy = e.clientY - mouse.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      dragged = true;
      drag(dx, dy);
      mouse = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', function () { mouse = null; });
    frame.addEventListener('dragstart', function (e) { e.preventDefault(); });
    frame.addEventListener('click', function (e) {
      if (!dragged || e.detail === 0) return; // キーボードで押したときは、開く
      e.preventDefault();
      dragged = false;
    }, true);

    // 「＋」「−」: 図の、いま画面に見えている部分の真ん中を中心に
    buttons.forEach(function (b) {
      b.addEventListener('click', function () {
        var r = picture.getBoundingClientRect();
        var top = Math.max(r.top, 0);
        var bottom = Math.min(r.bottom, window.innerHeight);
        zoom(b.getAttribute('data-zoom') === 'in' ? 1.6 : 1 / 1.6, r.left + r.width / 2, bottom > top ? (top + bottom) / 2 : r.top + r.height / 2);
      });
    });
  }

  function render(frame, masters, lines) {
    var picture = draw(masters, lines);
    frame.appendChild(picture);
    setup(frame, picture, Array.prototype.slice.call(frame.querySelectorAll('[data-zoom]')));
  }

  window.NizakiMap = { BOX: BOX, MAX_ZOOM: MAX_ZOOM, POS: POS, PATHS: PATHS, LABEL: LABEL, zoomAt: zoomAt, panBy: panBy, render: render };
})();
