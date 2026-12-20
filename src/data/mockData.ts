import { TrainLine, EquipItem } from '../types';
import { TK_LINE_COLOR, withTk } from '../utils/tkLine';
import gyokuroImg from '../assets/images/item_gyokuro.webp';
import clockImg from '../assets/images/item_clock.webp';
import parfaitImg from '../assets/images/item_parfait.webp';
import craftbeerImg from '../assets/images/item_craftbeer.webp';
import makunouchiImg from '../assets/images/item_makunouchi.webp';
import hidaMatsutakeImg from '../assets/images/item_hida_matsutake.webp';

// 高宮線は、見せるのは、tkLine.ts のスイッチが入ってから
export const MOCK_LINES: TrainLine[] = withTk([
  {
    id: 'kanzaki',
    name: '1. 神埼線 (Y)',
    code: 'Y',
    color: '#8B5CF6', // Purple
    status: 'normal',
    statusText: '平常運転',
    infoMessage: '現在、全線(東京〜大宮〜横浜 全23駅)で平常通り運転を行っております。',
  },
  {
    id: 'express',
    name: '2. 神埼高速線 (NI)',
    code: 'NI',
    color: '#3B82F6', // Blue
    status: 'normal',
    statusText: '平常運転',
    infoMessage: '特急めぐり号を含む全列車が定時で運行中です(東京〜横浜 全9駅)。',
  },
  {
    id: 'saisen',
    name: '3. 埼千環状線 (SC)',
    code: 'SC',
    color: '#EC4899', // Pink
    status: 'normal',
    statusText: '平常運転',
    infoMessage: '内回り・外回りともにメガサークル区間(全20駅)で定時運行しています。',
  },
  {
    id: 'tsuchiura',
    name: '4. 土浦線 (TC)',
    code: 'TC',
    color: '#10B981', // Emerald Green
    status: 'normal',
    statusText: '平常運転',
    infoMessage: '松戸〜土浦・茨城空港・日立方面(全22駅)ともに順調です。',
  },
], {
  id: 'takamiya',
  name: '5. 高宮線 (TK)',
  code: 'TK',
  color: TK_LINE_COLOR,
  status: 'normal',
  statusText: '平常運転',
  infoMessage: '大宮〜高根沢(全13駅)ともに順調です。',
});

export const MOCK_EQUIP_ITEMS: EquipItem[] = [
  {
    id: 'eq-01',
    name: '極上 A5黒毛和牛すき焼きと薫り松茸御膳',
    category: 'bento',
    price: 2850,
    image: hidaMatsutakeImg,
    description: 'めぐシート限定。厳選したA5ランク黒毛和牛の贅沢すき焼きと、芳醇な松茸御飯を敷き詰めた極上車内御膳。',
    isPopular: true,
    isLimited: true,
    badge: 'めぐシート限定',
    onlySeatTypes: ['megu'],
  },
  {
    id: 'eq-02',
    name: '四季の彩り 和牛・鰻・銀鮭のプレミアム幕の内',
    category: 'bento',
    price: 2280,
    image: makunouchiImg,
    description: '吟味された和牛照り焼き、国産鰻の蒲焼き、大ぶり銀鮭塩焼き、彩り旬菜の出汁煮物を詰め合わせた洗練幕の内。',
    isPopular: true,
    badge: '特選幕の内',
  },
  {
    id: 'eq-03',
    name: '常陸野クラフト生ビール ＆ 銘柄豚炙り燻製',
    category: 'drink',
    price: 1250,
    image: craftbeerImg,
    description: '冷やした常陸野生ビールのコップと、職人が仕込んだ銘柄豚の厚切り炙りをレモン添えで詰めた重の上質晩酌セット。',
    isPopular: true,
    badge: '晩酌セット',
  },
  {
    id: 'eq-04',
    name: '宇治抹茶極パフェ ＆ 濃密ピスタチオ',
    category: 'dessert',
    price: 780,
    image: parfaitImg,
    description: '専用保冷庫で冷やしてお届け。宇治抹茶クリームに小豆と栗、ピスタチオを重ねた和洋折衷のカップパフェ。',
    isLimited: true,
    badge: '車内限定',
  },
  {
    id: 'eq-05',
    name: 'オリジナルゴールド箔卓上時計',
    category: 'souvenir',
    price: 2800,
    image: clockImg,
    description: '紺の地に金箔の模様をあしらった、四角いご乗車記念の卓上時計（金文字入りの紺色の箱付き）。',
    isLimited: true,
    badge: '乗車記念',
  },
  {
    id: 'eq-06',
    name: '有機宇治玉露 氷温抽出ボトル (500ml)',
    category: 'drink',
    price: 450,
    image: gyokuroImg,
    description: '神埼沿線茶園の初摘み一番茶を贅沢に氷温抽出。豊かな香りと芳醇な旨みが際立つ高級日本茶。',
    badge: '神埼特撰',
  },
];
