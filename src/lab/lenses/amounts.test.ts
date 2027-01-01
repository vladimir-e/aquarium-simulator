import { expect, it } from 'vitest';
import { TOLD_STOCKS } from '../run/hour.js';
import { AMOUNTS, sayAmount, sayFigure } from './amounts.js';

it('an amount is one figure wherever it is told', () => {
  for (const stock of TOLD_STOCKS) {
    const per = AMOUNTS[stock].per(150);
    for (const told of [0.006, 0.023, 0.12, 0.4, 1.26, 9.96, 1234]) expect([stock, sayAmount(stock, told / per, 150)]).toEqual([stock, sayFigure(told)]);
  }
});

it('a figure is a nought only for nothing', () => {
  expect([0, 0.0004, 0.004, 0.04, 12_345].map(sayFigure)).toEqual(['0', '0', '0.004', '0.040', '12,345']);
});
