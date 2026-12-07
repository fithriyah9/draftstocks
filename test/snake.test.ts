import { describe, it, expect } from 'vitest';
import { snakeTeamIndex, draftOrder } from '../src/draft/snake.js';

describe('snakeTeamIndex', () => {
  it('goes forward on even rounds', () => {
    expect([0, 1, 2, 3].map((i) => snakeTeamIndex(i, 4))).toEqual([0, 1, 2, 3]);
  });
  it('reverses on odd rounds', () => {
    expect([4, 5, 6, 7].map((i) => snakeTeamIndex(i, 4))).toEqual([3, 2, 1, 0]);
  });
  it('alternates back on the third round', () => {
    expect([8, 9, 10, 11].map((i) => snakeTeamIndex(i, 4))).toEqual([0, 1, 2, 3]);
  });
  it('handles a single team', () => {
    expect(snakeTeamIndex(0, 1)).toBe(0);
    expect(snakeTeamIndex(5, 1)).toBe(0);
  });
});

describe('draftOrder', () => {
  it('produces the classic snake for 3 teams x 2 rounds', () => {
    expect(draftOrder(3, 2)).toEqual([0, 1, 2, 2, 1, 0]);
  });
  it('produces the snake for 4 teams x 3 rounds', () => {
    expect(draftOrder(4, 3)).toEqual([0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3]);
  });
  it('length equals teams * rosterSize and every team picks rosterSize times', () => {
    const order = draftOrder(6, 5);
    expect(order).toHaveLength(30);
    for (let t = 0; t < 6; t++) {
      expect(order.filter((x) => x === t)).toHaveLength(5);
    }
  });
  it('the two endpoints of the snake pick twice in a row at the turn', () => {
    const order = draftOrder(4, 2);
    // picks 4 and 5 (0-based 3 and 4) are both team 3 — the snake turn.
    expect(order[3]).toBe(3);
    expect(order[4]).toBe(3);
  });
});
