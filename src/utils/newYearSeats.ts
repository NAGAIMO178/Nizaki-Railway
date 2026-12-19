// 初日の出号の満席の判定。6両(1号車 めぐシート 8列×3席、2〜6号車 普通指定席 10列×4席)の全席が埋まっていれば、満席。
// 埋まっている席 = 模擬の埋まり方(座席選びと同じ) + サーバーの本物の予約(getOccupiedSeats。ログインは要らない) + 予約のときに断られた席。
// 問い合わせに失敗した号車は、模擬の分だけで数える(満席と決めつけない)。
import { generateOccupiedSeats } from './seatUtils';
import { fetchOccupiedSeats, type OccupiedCall } from './occupiedSeats';
import { NEW_YEAR_DATE } from './newYearTrain';

export const NEW_YEAR_CARS = [1, 2, 3, 4, 5, 6];
export type SeatsByCar = Record<number, string[]>;

const seatsOfCar = (carNo: number): string[] => {
  const cols = carNo === 1 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
  return Array.from({ length: carNo === 1 ? 8 : 10 }, (_, i) => cols.map((c) => `${i + 1}${c}`)).flat();
};

export const isNewYearSoldOut = (trainName: string, server: SeatsByCar, taken: SeatsByCar = {}): boolean =>
  NEW_YEAR_CARS.every((car) => {
    const occupied = new Set([
      // 座席選び(SeatSelectionModal)と、同じ引数で作る
      ...generateOccupiedSeats(NEW_YEAR_DATE, `meguri_${trainName}`, car, car === 1, undefined, false),
      ...(server[car] ?? []),
      ...(taken[car] ?? []),
    ]);
    return seatsOfCar(car).every((seat) => occupied.has(seat));
  });

// 6両分を、いちどに問い合わせる。取れなかった号車は、結果に入れない
export const fetchNewYearSeats = async (trainName: string, call?: OccupiedCall): Promise<SeatsByCar> => {
  const results = await Promise.all(NEW_YEAR_CARS.map((car) => fetchOccupiedSeats(NEW_YEAR_DATE, trainName, car, call)));
  return Object.fromEntries(NEW_YEAR_CARS.flatMap((car, i) => (results[i] ? [[car, results[i] as string[]]] : [])));
};
