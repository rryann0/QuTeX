// Math in the page is drawn again only when what it shows changed
// (src/editor/redraw.ts): in a long paper, drawing every formula at each
// letter typed made typing lag.

import { describe, expect, it } from 'vitest';
import { redrawMath } from '../src/editor/redraw.ts';

const macros = new Map([['ket', { args: 1, body: 'x' }]]);
const drawn = (oldSpec: object, newSpec: object, sameNode = true) => {
  let times = 0;
  const node = {};
  const kept = redrawMath({ oldNode: node, newNode: sameNode ? node : {}, oldDecorations: [{ spec: oldSpec }], newDecorations: [{ spec: newSpec }], updateProps: () => times++ } as never);
  expect(kept).toBe(true);
  return times;
};

describe('drawing math again', () => {
  it('not when its text, numbers and commands are the same', () => {
    expect(drawn({ nums: ['1', null], macros }, { nums: ['1', null], macros })).toBe(0);
    expect(drawn({ piece: { refs: { 'ref:a': '2' }, macros } }, { piece: { refs: { 'ref:a': '2' }, macros } })).toBe(0);
  });
  it('when one of them changed', () => {
    expect(drawn({ nums: ['1'], macros }, { nums: ['1'], macros }, false)).toBe(1);
    expect(drawn({ nums: ['1'], macros }, { nums: ['2'], macros })).toBe(1);
    expect(drawn({ nums: ['1'], macros }, { nums: ['1', '2'], macros })).toBe(1);
    expect(drawn({ nums: [], macros }, { nums: [], macros: new Map(macros) })).toBe(1);
    expect(drawn({ piece: { refs: { 'ref:a': '2' } } }, { piece: { refs: { 'ref:a': '3' } } })).toBe(1);
    expect(drawn({ piece: { refs: { 'ref:a': '2' } } }, { piece: { refs: { 'ref:b': '2' } } })).toBe(1);
  });
});
