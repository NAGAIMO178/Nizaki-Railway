// 列車の両数(路線・種別・列車番号で決まる)。混雑の目安の作り方(tools/crowd-sim/sim.py の train_cars)と同じ決まり(テストで確かめる)
const EXPRESS_CARS: Record<string, number> = { '特急(Nライナー)': 8, '特急めぐり': 6, '特急あやみ': 7, '特急すみかぜ': 6 };
const TC_EIGHT_CAR_NO = '257072'; // 6両だと詰め込みになる区間快速

export const trainCarCount = (lineCode: string, typeName: string, trainNo: string): number => {
  const express = EXPRESS_CARS[typeName];
  if (express) return express;
  if (lineCode === 'NI') return 6;
  // 高宮線: 快速は6両。各停は4両(TK-各停-04・05 の編成だけ6両。列車番号が 304・305 で始まる)
  if (lineCode === 'TK') return typeName === '快速' || /^30[45]/.test(trainNo) ? 6 : 4;
  // 土浦線: 土浦〜日立の各停・通勤特快・東京直通は8両、ほかは6両
  if (lineCode === 'TC') {
    return typeName === '各停(土浦-日立)' || typeName.startsWith('通勤特快') || typeName.includes('(東京直通)') || trainNo === TC_EIGHT_CAR_NO ? 8 : 6;
  }
  return 8;
};
