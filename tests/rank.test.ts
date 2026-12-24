// マイレージのランク(5段階・距離だけ)。サーバー(gas/Code.gs)が数える距離とアプリの距離がそろうこと、
// 還元率、ランク改定記念(300pt)とランクアップボーナスが1回だけ付くことを調べる。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeMileage, RANKS } from '../src/utils/mileage';
import { KM_TO_OARAI, NEW_YEAR_TRAINS } from '../src/utils/newYearTrain';
import { calcDeliveryAddPoints, calcReservationPoints } from '../src/utils/points';
import { isRankBaseMarker, syncAccount } from '../src/utils/cloudAccount';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Gas = Record<string, any>;
const read = (...p: string[]) => fs.readFileSync(path.resolve(__dirname, '..', ...p), 'utf-8');
const source = read('gas', 'Code.gs');

let nowMs = 0;
const jst = (text: string) => Date.parse(`${text}:00+09:00`);
const setNow = (text: string) => void (nowMs = jst(text));
const jstText = (ms: number, pattern: string) => {
  const d = new Date(ms + 9 * 60 * 60 * 1000).toISOString();
  const [date, time] = [d.slice(0, 10), d.slice(11, 19)];
  if (pattern === 'yyyy-MM-dd') return date;
  if (pattern === 'HH:mm') return time.slice(0, 5);
  return `${date.replace(/-/g, '/')} ${time}`;
};

// 作りもののスプレッドシート(Code.gs の関数は、本物のまま動かす)
const makeSheet = (grid: unknown[][]) => {
  const range = (row: number, col: number, nr = 1, nc = 1) => {
    const self = {
      getValues: () => [Array.from({ length: nc }, (_, i) => grid[row - 1][col - 1 + i])],
      setValue: (v: unknown) => ((grid[row - 1][col - 1] = v), self),
      setValues: (vs: unknown[][]) => (vs.forEach((r, i) => r.forEach((v, j) => void (grid[row - 1 + i][col - 1 + j] = v))), self),
      setNumberFormat: () => self,
      setBackground: () => self,
      setFontColor: () => self,
      setFontWeight: () => self,
    };
    return self;
  };
  return {
    grid,
    getDataRange: () => ({ getValues: () => grid.map((r) => [...r]) }),
    appendRow: (r: unknown[]) => void grid.push([...r]),
    getLastRow: () => grid.length,
    getLastColumn: () => grid[0]?.length ?? 0,
    getRange: range,
    setFrozenRows: () => undefined,
    deleteRow: (n: number) => void grid.splice(n - 1, 1),
  };
};

let gas: Gas;
let sheets: Record<string, ReturnType<typeof makeSheet>>;
let props: Record<string, string>;
let H: string[];

const loadGas = () => {
  props = {};
  sheets = {};
  const spreadsheet = {
    getSheetByName: (n: string) => sheets[n] ?? null,
    insertSheet: (n: string) => (sheets[n] = makeSheet([])),
  };
  const ctx: Gas = {
    Logger: { log: (m: string) => void (ctx.logged = m) },
    console: { log: () => undefined, error: () => undefined },
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    Utilities: { formatDate: (d: { getTime: () => number }, _tz: string, p: string) => jstText(d.getTime(), p), getUuid: () => 'uuid' },
    ContentService: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? '', setProperty: (k: string, v: string) => void (props[k] = v) }) },
    Date: class extends Date {
      constructor(...a: unknown[]) {
        if (a.length === 0) super(nowMs);
        else super(...(a as [number]));
      }
      static now() {
        return nowMs;
      }
    },
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  ctx.getDataSpreadsheet = () => spreadsheet;
  ctx.createJsonResponse = (d: unknown) => d;
  ctx.verifySessionToken = (t: string) => t;
  ctx.getSessionGeneration = () => 0;
  ctx.createSessionToken = () => 'new-token';
  H = vm.runInContext('RESERVATION_HEADERS', ctx) as string[];
  sheets[vm.runInContext('SHEET_RESERVATIONS', ctx) as string] = makeSheet([[...H]]);
  ctx.getOrCreateReservationsSheet = () => sheets[vm.runInContext('SHEET_RESERVATIONS', ctx) as string];
  sheets['会員台帳'] = makeSheet([['登録日時', 'メールアドレス', '会員ID', '表示名', 'パスワードソルト', 'パスワードハッシュ', 'ランク', '入会日', 'LINE_USER_ID']]);
  return ctx;
};

const addMember = (id: string, registered: string) => sheets['会員台帳'].appendRow([registered, `${id}@example.com`, id, id, '', '', 'レギュラー', registered.slice(0, 10), '']);

let seq = 0;
// 予約台帳に、1行足す。既定は、東京→日立の特急めぐり(143.2km)
const addRide = (memberId: string, date: string, over: Record<string, unknown> = {}) => {
  const values: Record<string, unknown> = {
    予約番号: `EQ-T${++seq}`,
    会員ID: memberId,
    列車名: '特急めぐり 1号',
    乗車駅: '東京駅',
    降車駅: '日立駅',
    ステータス: '予約確定',
    予約日: date,
    出発時刻: '10:00',
    到着時刻: '12:00',
    合計金額: 4000,
    ...over,
  };
  const grid = sheets[vm.runInContext('SHEET_RESERVATIONS', gas) as string];
  grid.appendRow(H.map((h) => values[h] ?? ''));
  return String(values.予約番号);
};
const ridesOn = (memberId: string, date: string, count: number) => Array.from({ length: count }, () => addRide(memberId, date));

const sync = (memberId: string) => {
  const res = gas.handleSyncAccount(memberId, null) as { status: string; account: Gas };
  expect(res.status).toBe('success');
  return res.account;
};
const rankRows = (memberId: string) =>
  sheets['ポイント台帳'].grid.filter((r) => r[1] === memberId && String(r[3]).startsWith('rank:') && r[3] !== 'rank:base').map((r) => `${r[3]} ${r[4]}`);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(jst('2026-12-26T12:00'));
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  setNow('2026-12-26T12:00');
  gas = loadGas();
  props.RANK_REVISION_AT_MS = String(jst('2026-12-26T00:00'));
});

describe('サーバーとアプリで、同じ数字', () => {
  it('ランクの境目・還元率・名前', () => {
    const ranks = vm.runInContext('MEMBER_RANKS', gas) as { name: string; km: number; percent: number; bonus: number }[];
    expect(ranks.map((r) => [r.name, r.km, r.percent])).toEqual(RANKS.map((r) => [r.name, r.km, r.percent]));
    expect(ranks.map((r) => r.bonus)).toEqual([0, 100, 300, 500, 1000]);
    expect(vm.runInContext('RANK_MEMORIAL_POINTS', gas)).toBe(300);
  });

  it('駅の営業キロの表は、ダイヤ・初日の出号と同じ', () => {
    const master = JSON.parse(read('public', 'data', 'dia-2', 'master-tk.json'));
    const table = vm.runInContext('RIDE_LINE_KM', gas) as Record<string, [string, number][]>;
    for (const code of ['Y', 'NI', 'SC', 'TC', 'TK']) expect(JSON.parse(JSON.stringify(table[code])), code).toEqual(master[code].stations);
    expect({ ...(vm.runInContext('RIDE_NEW_YEAR_KM', gas) as object) }).toEqual(KM_TO_OARAI);
  });

  it('どの列車・どの区間でも、1回の乗車の距離が、アプリの数え方と同じ', async () => {
    const table = vm.runInContext('RIDE_LINE_KM', gas) as Record<string, [string, number][]>;
    const stations = [...new Set(Object.values(table).flatMap((s) => s.map(([n]) => n)))];
    const trains = ['', '特急あやみ 101号', '特急Nライナー 1号', '特急(Nライナー) 1号', '特急めぐり 1号', '特急すみかぜ 1号', NEW_YEAR_TRAINS[0].name];
    const rides = trains.flatMap((trainName) =>
      stations.flatMap((from) => stations.map((to) => ({ orderId: '', trainName, boardingStation: `${from}駅`, destinationStation: `${to}駅`, reservedDate: '2026-12-01', departureTime: '10:00', seatType: 'reserved', totalPrice: 0 }))),
    );
    const app = await computeMileage(rides);
    const differs = rides
      .map((r, i) => ({ train: r.trainName, from: r.boardingStation, to: r.destinationStation, app: app.log[i].km, gas: gas.rideDistanceKm(r.trainName, r.boardingStation, r.destinationStation) as number }))
      .filter((d) => d.app !== d.gas);
    expect(differs.slice(0, 5)).toEqual([]);
    expect(gas.rideDistanceKm('特急めぐり 1号', '東京駅', '日立駅')).toBe(143.2);
  });
});

describe('距離とランクは、サーバーが台帳から数える', () => {
  beforeEach(() => addMember('M1', '2026/12/27 09:00:00'));

  it('取消・到着前の予約・到着のあとに登録された予約は、数えない', () => {
    setNow('2026-12-28T12:00');
    addRide('M1', '2026-12-27'); // 乗車済み
    addRide('M1', '2026-12-27', { ステータス: 'キャンセル' });
    addRide('M1', '2027-01-01'); // 乗る前
    addRide('M1', '2026-12-28', { 到着時刻: '12:01' }); // あと1分で到着
    addRide('M1', '2026-12-01', { 初回登録日時: '2026/12/28 11:00:00' }); // 過去の日付で、あとから登録
    addRide('M2', '2026-12-27'); // ほかの会員
    const a = sync('M1');
    expect(a.mileageRank).toMatchObject({ km: 143.2, rank: 'レギュラー', percent: 3 });
  });

  it('列車・区間・日付は、最初に登録した内容で数える(あとから書き換えても、距離は伸びない)', () => {
    setNow('2026-12-28T12:00');
    const first = JSON.stringify({ train: '特急めぐり 1号', from: '東京駅', to: '松戸駅', date: '2026-12-27', dep: '10:00' });
    addRide('M1', '2026-12-27', { 初回の内容: first });
    const future = JSON.stringify({ train: '特急めぐり 1号', from: '東京駅', to: '日立駅', date: '2027-01-05', dep: '10:00' });
    addRide('M1', '2026-12-27', { 初回の内容: future }); // 先の日の予約の、日付だけを過去にした
    expect(sync('M1').mileageRank.km).toBe(19);
  });

  it('境目ちょうどで、上のランク', () => {
    setNow('2026-12-28T12:00');
    ridesOn('M1', '2026-12-27', 2); // 286.4km
    addRide('M1', '2026-12-27', { 降車駅: '松が丘駅', 乗車駅: '松戸駅', 列車名: '' }); // +8.0 = 294.4
    expect(sync('M1').mileageRank.rank).toBe('レギュラー');
    addRide('M1', '2026-12-27', { 乗車駅: '東京駅', 降車駅: '品川駅', 列車名: '' }); // +6.5 = 300.9
    expect(sync('M1').mileageRank).toMatchObject({ km: 300.9, rank: 'シルバー', percent: 4 });
  });
});

describe('ランク改定記念(300pt)', () => {
  it('改定より前に登録した会員に、1回だけ。あとから登録した会員には、付かない', () => {
    addMember('OLD', '2026/11/01 10:00:00');
    addMember('NEW', '2026/12/26 09:00:00');
    const before = sync('OLD');
    sync('OLD');
    sync('OLD');
    expect(rankRows('OLD')).toEqual(['rank:memorial 300']);
    expect(before.history.map((h: Gas) => h.title)).toContain('ランク改定記念');
    sync('NEW');
    expect(rankRows('NEW')).toEqual([]);
  });

  it('改定の時点は、最初の同期で、1回だけ決まる', () => {
    delete props.RANK_REVISION_AT_MS;
    addMember('OLD', '2026/11/01 10:00:00');
    sync('OLD');
    expect(props.RANK_REVISION_AT_MS).toBe(String(jst('2026-12-26T12:00')));
    setNow('2026-12-27T12:00');
    addMember('NEW', '2026/12/27 09:00:00');
    sync('NEW');
    expect(props.RANK_REVISION_AT_MS).toBe(String(jst('2026-12-26T12:00')));
    expect(rankRows('NEW')).toEqual([]);
  });
});

describe('ランクアップボーナス', () => {
  it('改定の時点のランクは配らず、それより上に上がった分だけ、各1回', () => {
    addMember('M1', '2026/11/01 10:00:00');
    ridesOn('M1', '2026-12-20', 3); // 改定の前に 429.6km(シルバー)
    sync('M1');
    expect(rankRows('M1')).toEqual(['rank:memorial 300']);
    setNow('2026-12-28T12:00');
    ridesOn('M1', '2026-12-27', 3); // 859.2km(ゴールド)
    const a = sync('M1');
    sync('M1');
    expect(rankRows('M1')).toEqual(['rank:memorial 300', 'rank:up:gold 300']);
    expect(a.history.map((h: Gas) => h.title)).toContain('ゴールドランクアップボーナス');
    expect(a.history.some((h: Gas) => h.kind === 'rankbase')).toBe(false);
    // 残高: ウェルカム500 + 記念300 + ゴールド300
    expect(a.balance).toBe(1100);
  });

  it('何段も上がったら、まとめて1回ずつ。取消で下がって、また上がっても、二重に付かない', () => {
    addMember('M1', '2026/12/26 09:00:00');
    sync('M1');
    setNow('2027-01-10T12:00');
    const ids = ridesOn('M1', '2027-01-05', 14); // 2004.8km(プラチナ)
    sync('M1');
    expect(rankRows('M1')).toEqual(['rank:up:silver 100', 'rank:up:gold 300', 'rank:up:platinum 500']);
    const grid = sheets[vm.runInContext('SHEET_RESERVATIONS', gas) as string].grid;
    grid.filter((r) => ids.includes(String(r[H.indexOf('予約番号')]))).forEach((r) => void (r[H.indexOf('ステータス')] = 'キャンセル'));
    expect(sync('M1').mileageRank.rank).toBe('レギュラー');
    ridesOn('M1', '2027-01-06', 35); // 5012km(ダイヤモンド)
    sync('M1');
    expect(rankRows('M1')).toEqual(['rank:up:silver 100', 'rank:up:gold 300', 'rank:up:platinum 500', 'rank:up:diamond 1000']);
  });

  it('改定の前の乗車を、あとで取り消しても、基準は下がらない', () => {
    addMember('M1', '2026/12/01 09:00:00');
    const ids = ridesOn('M1', '2026-12-20', 3);
    sync('M1');
    const grid = sheets[vm.runInContext('SHEET_RESERVATIONS', gas) as string].grid;
    grid.filter((r) => ids.includes(String(r[H.indexOf('予約番号')]))).forEach((r) => void (r[H.indexOf('ステータス')] = 'キャンセル'));
    sync('M1');
    setNow('2026-12-28T12:00');
    ridesOn('M1', '2026-12-27', 3);
    sync('M1');
    expect(rankRows('M1')).toEqual(['rank:memorial 300']);
  });
});

describe('予約のポイントは、付ける時点のランクの還元率', () => {
  const order = (orderId: string, totalPrice: number) => ({
    orderId, trainName: '特急めぐり 3号', carNo: 2, seatNo: '5A', seatType: 'reserved',
    boardingStation: '東京駅', destinationStation: '日立駅', departureTime: '13:00', arrivalTime: '15:00',
    reservedDate: '2026-12-30', totalPrice, items: [], itemDiscount: 0,
  });
  const points = (key: string) => sheets['ポイント台帳'].grid.find((r) => r[3] === key)?.[4];
  const book = (orderId: string, total: number) => {
    gas.ENFORCE_SEAT_CONFLICT = false;
    gas.ENFORCE_ONE_ACTIVE = false; // 同じ列車の予約を2件作るため(この判定は、gasReservationRules.test.ts で調べる)
    gas.checkOrderPrice = () => null;
    expect(gas.handleCreateReservation('M1', order(orderId, total), true)).toMatchObject({ status: 'success' });
  };

  beforeEach(() => {
    addMember('M1', '2026/12/26 09:00:00');
    sync('M1');
    setNow('2026-12-28T12:00');
  });

  it('レギュラーは3%(最低50pt)', () => {
    book('EQ-A', 10000);
    expect(points('reservation:EQ-A')).toBe(300);
    book('EQ-B', 1000);
    expect(points('reservation:EQ-B')).toBe(50);
  });

  it('シルバーは4%。車内デリバリーの追加も4%', () => {
    ridesOn('M1', '2026-12-27', 3);
    book('EQ-A', 10000);
    expect(points('reservation:EQ-A')).toBe(400);
    book('EQ-A', 12850);
    expect(points('delivery:EQ-A:1')).toBe(114); // 2850円の4%
  });

  it('ダイヤモンドは7%', () => {
    ridesOn('M1', '2026-12-27', 35);
    book('EQ-A', 10000);
    expect(points('reservation:EQ-A')).toBe(700);
  });
});

describe('画面', () => {
  const reply = (account: Gas) => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ status: 'success', account }) }));
  const base = { balance: 0, migrated: false, history: [], usedCoupons: [], mystery: { stage: 1, stamps: [], cleared: false }, orders: [], rides: [] };
  afterAll(() => vi.unstubAllGlobals());

  it('再デプロイの前のサーバー(ランクを返さない)では、3%のまま', async () => {
    reply(base);
    expect((await syncAccount('t', null)).mileageRank).toBeUndefined();
    expect(calcReservationPoints(10000)).toBe(300);
    expect(calcDeliveryAddPoints(2850)).toBe(85);
  });

  it('サーバーが返すランクの還元率で、もらえるポイントを出す', async () => {
    reply({ ...base, mileageRank: { km: 429.6, rank: 'シルバー', percent: 4 } });
    const rank = (await syncAccount('t', null)).mileageRank!;
    expect(calcReservationPoints(10000, rank.percent)).toBe(400);
    expect(calcDeliveryAddPoints(2850, rank.percent)).toBe(114);
    expect(calcReservationPoints(1000, rank.percent)).toBe(50);
  });

  it('ランクの基準の目印の行(0pt)は、履歴に出さない。ほかの0ptの行と残高は、そのまま', async () => {
    const at = '2026/12/25 07:03:29';
    reply({
      ...base,
      balance: 800,
      history: [
        { date: at, title: '3', points: 0, kind: 'rankbase' },
        { date: at, title: '3', points: 0, kind: 'reservation' }, // 種類が想定と違っても、隠れる
        { date: at, title: 0, points: 0, kind: '' }, // 題名が数で返っても
        { date: at, title: 'ランク改定記念', points: 300, kind: 'rank' },
        { date: at, title: 'お支払い', points: 0, kind: 'spend' },
        { date: at, title: '3', points: 3, kind: 'code' }, // 0pt でなければ、消さない
        { date: at, title: '5', points: 0, kind: 'code' }, // ランクの番号でなければ、消さない
      ],
    });
    const account = await syncAccount('t', null);
    expect(account.history.map((h) => `${h.title} ${h.points}`)).toEqual(['ランク改定記念 300', 'お支払い 0', '3 3', '5 0']);
    expect(account.balance).toBe(800);
  });

  it('サーバーの同期の返事にも、目印の行は入らない', () => {
    addMember('M1', '2026/11/01 10:00:00');
    const history = sync('M1').history as { title: string; points: number; kind: string }[];
    expect(history.filter(isRankBaseMarker)).toEqual([]);
    expect(sheets['ポイント台帳'].grid.some((r) => r[3] === 'rank:base')).toBe(true);
  });

  it('累計の営業キロとランクは、サーバーの値を出す', async () => {
    vi.unstubAllGlobals();
    const m = await computeMileage([], [], 800);
    expect([m.totalKm, m.rank, m.nextRank]).toEqual([800, 'ゴールド', 'プラチナ']);
  });
});
