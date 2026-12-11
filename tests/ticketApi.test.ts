import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TICKET_STATE_LABEL, fetchAndCacheTicket, readCachedTicketToken, reservationRibbon, summarizeTicket, ticketBadgeLabel, ticketSeatsOf, useTicket } from '../src/utils/ticketApi';

const realFetch = globalThis.fetch;
let reply: unknown;
let calls: { action: string; orderId?: string }[];

beforeEach(() => {
  localStorage.clear();
  calls = [];
  reply = undefined;
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    calls.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => reply } as Response;
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('QR乗車券の状態の言葉', () => {
  it('使い終わった券は「利用済み」(「乗車済み」とは出さない)', () => {
    expect(TICKET_STATE_LABEL.used).toBe('利用済み');
    expect(Object.values(TICKET_STATE_LABEL).join('')).not.toContain('乗車済み');
  });

  it('6つの状態に、それぞれ言葉がある', () => {
    expect(TICKET_STATE_LABEL).toEqual({
      valid: '有効',
      used: '利用済み',
      expired: '期限切れ',
      otherDay: '別の列車',
      cancelled: '取消済み',
      invalid: '無効',
    });
  });
});

describe('予約カードの札に使う、状態の取得(1回だけ呼ぶ)', () => {
  it('利用済みの状態を受け取り、トークンを端末に残す', async () => {
    reply = { status: 'success', state: 'used', usedAt: '10:32', token: 'EQ-12345.AbCdEfGhIjKl' };
    const r = await fetchAndCacheTicket('session', 'EQ-12345');
    expect(r.state).toBe('used');
    expect(calls).toEqual([{ action: 'getTicket', sessionToken: 'session', orderId: 'EQ-12345' }]);
    expect(readCachedTicketToken('EQ-12345')).toBe('EQ-12345.AbCdEfGhIjKl');
  });

  it('取れなかったとき(サーバーの断り・知らない状態)は、失敗として扱い、何も残さない', async () => {
    reply = { status: 'error', code: 'ticket_not_ready', message: '登録されていません' };
    await expect(fetchAndCacheTicket('session', 'EQ-12345')).rejects.toThrow();
    reply = { status: 'success', state: 'unknown', token: 'EQ-12345.AbCdEfGhIjKl' };
    await expect(fetchAndCacheTicket('session', 'EQ-12345')).rejects.toThrow();
    expect(readCachedTicketToken('EQ-12345')).toBeNull();
  });
});

describe('席ごとの利用', () => {
  const info = { trainName: '', boardingStation: '', destinationStation: '', carNo: 4, seatNo: '4B,4C,4D', seatType: 'reserved', reservedDate: '', departureTime: '', arrivalTime: '' };

  it('「利用する」は、席を指定して送る。席なし(1席の予約)は、これまでどおり token だけ', async () => {
    reply = { status: 'success', state: 'valid', seats: [] };
    await useTicket('EQ-1.abcdefghijkl', '4C');
    await useTicket('EQ-1.abcdefghijkl');
    expect(calls).toEqual([
      expect.objectContaining({ action: 'useTicket', token: 'EQ-1.abcdefghijkl', seat: '4C' }),
      expect.objectContaining({ action: 'useTicket', token: 'EQ-1.abcdefghijkl' }),
    ]);
    expect(calls[1]).not.toHaveProperty('seat');
  });

  it('席の一覧が無い応答(1席)は、全体の状態の1席として読む', () => {
    expect(ticketSeatsOf({ state: 'used', usedAt: '10:32', ticket: { ...info, seatNo: '5A' } })).toEqual([{ seat: '5A', state: 'used', usedAt: '10:32' }]);
  });

  it('札: 全席が利用済みなら「利用済み」、一部だけなら「一部利用済み(2/3)」、まだなら札なし', () => {
    const seats = (...states: ('valid' | 'used')[]) => states.map((state, i) => ({ seat: `4${'BCD'[i]}`, state }));
    expect(ticketBadgeLabel(summarizeTicket({ state: 'used', seats: seats('used', 'used', 'used') }))).toBe('利用済み');
    expect(ticketBadgeLabel(summarizeTicket({ state: 'valid', seats: seats('used', 'used', 'valid') }))).toBe('一部利用済み(2/3)');
    expect(ticketBadgeLabel(summarizeTicket({ state: 'valid', seats: seats('valid', 'valid', 'valid') }))).toBeNull();
    expect(ticketBadgeLabel(summarizeTicket({ state: 'cancelled', seats: seats('valid', 'valid', 'valid') }))).toBeNull();
    expect(ticketBadgeLabel(null)).toBeNull();
  });

  it('1席の予約の札は、これまでどおり(利用済みだけ)', () => {
    expect(ticketBadgeLabel(summarizeTicket({ state: 'used', ticket: { ...info, seatNo: '5A' } }))).toBe('利用済み');
    expect(ticketBadgeLabel(summarizeTicket({ state: 'valid', ticket: { ...info, seatNo: '5A' } }))).toBeNull();
  });
});

describe('予約カードの右上の札(公開後)', () => {
  const seats = (...states: ('valid' | 'used')[]) => states.map((state, i) => ({ seat: `4${'BCD'[i]}`, state }));

  it('使っていないときは、席種の名前だけ。「予約確定」「予約済み」は出さない', () => {
    for (const seatType of ['megu', 'green', 'premium', 'reserved', 'standard', undefined] as const) {
      for (const summary of [null, undefined, summarizeTicket({ state: 'valid', seats: seats('valid', 'valid') })]) {
        const r = reservationRibbon(seatType, summary);
        expect(r.used).toBe(false);
        expect(r.text).not.toMatch(/予約確定|予約済み|利用済み/);
      }
    }
    expect(reservationRibbon('megu', null).text).toBe('めぐシート（プレミアム）');
    expect(reservationRibbon('reserved', null).text).toBe('普通指定席');
  });

  it('利用済みのときは、札が「利用済み」に変わる(席種の名前は出さない)', () => {
    const r = reservationRibbon('megu', summarizeTicket({ state: 'used', seats: seats('used', 'used') }));
    expect(r).toEqual({ text: '利用済み', used: true });
  });

  it('一部だけ利用済みなら「一部利用済み(2/3)」', () => {
    const r = reservationRibbon('green', summarizeTicket({ state: 'valid', seats: seats('used', 'used', 'valid') }));
    expect(r).toEqual({ text: '一部利用済み(2/3)', used: true });
  });

  it('取消済み・期限切れなどは、利用済みの札にはならない(席種の名前のまま)', () => {
    for (const state of ['cancelled', 'expired', 'otherDay', 'invalid'] as const) {
      const r = reservationRibbon('reserved', summarizeTicket({ state, seats: seats('valid', 'valid') }));
      expect(r).toEqual({ text: '普通指定席', used: false });
    }
  });
});

describe('QR乗車券のトークンの控え: 予約番号ごと', () => {
  it('2件のトークンを、どちらも残す(あとの予約が、前の予約の分を消さない)', async () => {
    reply = { status: 'success', state: 'valid', token: 'EQ-A.aaaaaaaaaaaa' };
    await fetchAndCacheTicket('session', 'EQ-A');
    reply = { status: 'success', state: 'valid', token: 'EQ-B.bbbbbbbbbbbb' };
    await fetchAndCacheTicket('session', 'EQ-B');
    expect(readCachedTicketToken('EQ-A')).toBe('EQ-A.aaaaaaaaaaaa');
    expect(readCachedTicketToken('EQ-B')).toBe('EQ-B.bbbbbbbbbbbb');
    expect(readCachedTicketToken('EQ-C')).toBeNull();
  });

  it('古い形(1件: { orderId, token })も読める。次に残すときに、新しい形になり、古い分も残る', async () => {
    localStorage.setItem('nizaki_ticket', JSON.stringify({ orderId: 'EQ-OLD', token: 'EQ-OLD.oooooooooooo' }));
    expect(readCachedTicketToken('EQ-OLD')).toBe('EQ-OLD.oooooooooooo');
    expect(readCachedTicketToken('EQ-OTHER')).toBeNull();
    reply = { status: 'success', state: 'valid', token: 'EQ-NEW.nnnnnnnnnnnn' };
    await fetchAndCacheTicket('session', 'EQ-NEW');
    expect(JSON.parse(localStorage.getItem('nizaki_ticket')!)).toEqual({ tokens: { 'EQ-OLD': 'EQ-OLD.oooooooooooo', 'EQ-NEW': 'EQ-NEW.nnnnnnnnnnnn' } });
  });

  it('残すのは新しい5件まで。同じ予約を取り直すと、いちばん新しい側になる。壊れた保存は、なしとして扱う', async () => {
    for (let i = 1; i <= 6; i++) {
      reply = { status: 'success', state: 'valid', token: `EQ-${i}.tttttttttttt` };
      await fetchAndCacheTicket('session', `EQ-${i}`);
    }
    expect(readCachedTicketToken('EQ-1')).toBeNull();
    expect(readCachedTicketToken('EQ-2')).toBe('EQ-2.tttttttttttt');
    reply = { status: 'success', state: 'valid', token: 'EQ-2.uuuuuuuuuuuu' };
    await fetchAndCacheTicket('session', 'EQ-2');
    expect(Object.keys(JSON.parse(localStorage.getItem('nizaki_ticket')!).tokens).pop()).toBe('EQ-2');
    localStorage.setItem('nizaki_ticket', '{こわれた');
    expect(readCachedTicketToken('EQ-2')).toBeNull();
  });
});
