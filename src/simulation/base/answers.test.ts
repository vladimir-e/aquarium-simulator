import { describe, expect, it } from 'vitest';
import { answersTo } from './answers.js';

interface Ask {
  wants: number;
}

const places = (asks: readonly Ask[]): string[] => asks.map(({ wants }, i) => `${wants} at ${i}`);

describe('answersTo', () => {
  it('tells asks of equal value apart', () => {
    const [first, second] = [{ wants: 1 }, { wants: 1 }];
    const answerTo = answersTo([first, second], places);
    expect([answerTo(second), answerTo(first)]).toEqual(['1 at 1', '1 at 0']);
  });

  it('answers a repeated ask as the one ask it is', () => {
    const ask = { wants: 2 };
    const shared = (asks: readonly Ask[]): number[] => asks.map(({ wants }) => wants / asks.length);
    expect(answersTo([ask, ask], shared)(ask)).toBe(1);
  });

  it('throws on an ask the solve was not given, however like one it was', () => {
    expect(() => answersTo([{ wants: 1 }], places)({ wants: 1 })).toThrow();
  });
});
