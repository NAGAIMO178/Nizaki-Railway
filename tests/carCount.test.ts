import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { trainCarCount } from '../src/utils/carCount';
import { MAP_LINES } from '../src/components/RouteMapModal';

const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf-8');

describe('両数', () => {
  it('路線・種別ごと', () => {
    const cases: [string, string, string, number][] = [
      ['Y', '急行', '1', 8], ['Y', '特急(Nライナー)', '1', 8], ['NI', '急行', '1', 6], ['SC', '各停(東京-柏)', '1', 8],
      ['SC', '特急めぐり', '1', 6], ['SC', '特急あやみ', '1', 7], ['TK', '特急すみかぜ', '382061', 6],
      ['TK', '快速', '341000', 6], ['TK', '各停', '301000', 4], ['TK', '各停', '304000', 6], ['TK', '各停', '305000', 6],
      ['TC', '各停(土浦-日立)', '1', 8], ['TC', '通勤特快', '1', 8], ['TC', '特別快速(東京直通)', '1', 8],
      ['TC', '各停(松戸-土浦)', '1', 6], ['TC', '快速(土浦-日立)', '1', 6], ['TC', '特別快速', '1', 6], ['TC', '区間快速(松戸-土浦)', '257072', 8],
    ];
    for (const [line, type, no, cars] of cases) expect(trainCarCount(line, type, no), `${line} ${type} ${no}`).toBe(cars);
  });
  it('高宮線の6両の編成(TK-各停-04・05)は、列車番号が 304・305 で始まる', () => {
    const rows = JSON.parse(read('public', 'data', 'dia-2', 'TK_trains.json')) as [string, number, string, string][];
    const six = rows.filter((r) => /^TK-各停-0[45]$/.test(r[3]));
    expect(six.length).toBeGreaterThan(0);
    for (const r of rows.filter((x) => x[3].startsWith('TK-各停-'))) expect(/^30[45]/.test(r[0]), r[3]).toBe(six.includes(r));
  });
});

describe('アプリの路線図', () => {
  it('線の色と名前は、公式サイトと同じ', () => {
    const site = read('public', 'official', 'site.js');
    for (const l of MAP_LINES) expect(site).toMatch(new RegExp(`code: '${l.code}', [^\\n]*name: '${l.name}', color: '${l.color}'`));
  });
  it('公開前・公開後のダイヤの駅は、どれも図に置き場所がある', () => {
    const js = read('public', 'official', 'map.js');
    for (const f of ['dia/master.json', 'dia-2/master.json', 'dia-2/master-tk.json']) {
      const master = JSON.parse(read('public', 'data', ...f.split('/'))) as Record<string, { stations: [string][] }>;
      for (const line of Object.values(master)) for (const [name] of line.stations) expect(js, `${f} ${name}`).toContain(`'${name}': [`);
    }
  });
});
