import type { ListItem } from '@nabbit/recipe-core';
import { product } from './testing/send-fakes';
import { applyFailed, applyFound, buildRows, chooseProduct, distinctEntries, leftOffItems, pickSuggestion, retryRow, rowCounts, skipRow, undoSkip, type Row } from './rows';

const item = (id: string, name: string, extra: Partial<ListItem> = {}): ListItem => ({ id, name, category: 'Other', checked: false, ...extra });
const hit = (...ids: string[]) => ({ suggested: ids.length ? product(ids[0]) : null, alternatives: ids.map((id) => product(id)) });
const rows = (...items: ListItem[]): Row[] => buildRows(items);

describe('rows', () => {
  it('gives rows to unchecked items only, searching, with the amount in the label (D1)', () => {
    const built = buildRows([item('1', 'Milk', { quantity: 2, unit: 'l' }), item('2', 'Butter', { checked: true })]);
    expect(built.map((r) => r.id)).toEqual(['1']);
    expect(built[0]).toMatchObject({ name: 'Milk', state: 'searching', product: null, quantity: 2, unit: 'l' });
    expect(built[0].label).toMatch(/^Milk 2/);
  });

  it('suggests the remembered product when it is among the results, marked as used before', () => {
    expect(pickSuggestion(hit('a', 'b'), 'b')).toEqual({ product: product('b'), usedBefore: true, searchRemembered: false });
  });

  it('asks for a second search when the remembered product is not among the results', () => {
    expect(pickSuggestion(hit('a'), 'z')).toEqual({ product: product('a'), usedBefore: false, searchRemembered: true });
  });

  it('uses the ordinary suggestion with nothing remembered', () => {
    expect(pickSuggestion(hit('a'), null)).toEqual({ product: product('a'), usedBefore: false, searchRemembered: false });
    expect(pickSuggestion(hit(), null).product).toBeNull();
  });

  it('a found product matches the row; no product leaves it with none chosen', () => {
    const [row] = rows(item('1', 'Milk'));
    expect(applyFound(row, row.attempt, product('a'), false, [product('a')]).state).toBe('matched');
    expect(applyFound(row, row.attempt, null, false, []).state).toBe('none');
  });

  it('ignores an answer for an earlier attempt (the attempt guard)', () => {
    const [row] = rows(item('1', 'Milk'));
    const again = retryRow(applyFailed(row, row.attempt, true));
    expect(applyFound(again, row.attempt, product('a'), false, [])).toBe(again);
    expect(applyFailed(again, row.attempt, false)).toBe(again);
  });

  it('never replaces the user choice with a late answer (D3)', () => {
    const [row] = rows(item('1', 'Milk'));
    const chosen = chooseProduct(row, product('mine'));
    expect(applyFound(chosen, row.attempt, product('late'), true, [])).toBe(chosen);
    expect(chosen).toMatchObject({ state: 'matched', usedBefore: false });
  });

  it('skips a matched row and restores it', () => {
    const [row] = rows(item('1', 'Milk'));
    const matched = applyFound(row, row.attempt, product('a'), false, []);
    const skipped = skipRow(matched);
    expect(skipped.state).toBe('skipped');
    expect(undoSkip(skipped)).toEqual(matched);
    expect(skipRow(row)).toBe(row);
  });

  it('a retry goes back to searching and clears the failure', () => {
    const [row] = rows(item('1', 'Milk'));
    const failed = applyFailed(row, row.attempt, true);
    expect(failed).toMatchObject({ state: 'failed', timedOut: true });
    expect(retryRow(failed)).toMatchObject({ state: 'searching', timedOut: false, retrying: true, attempt: row.attempt + 1 });
  });

  it('sends each distinct product once and leaves the rest off (Q2)', () => {
    let built = rows(item('1', 'Milk'), item('2', 'Trim milk'), item('3', 'Flour'), item('4', 'Salt'));
    built = built.map((r, i) => (i < 3 ? applyFound(r, r.attempt, product(i < 2 ? 'a' : 'b'), false, []) : applyFound(r, r.attempt, null, false, [])));
    built[2] = skipRow(built[2]);
    expect(distinctEntries(built)).toEqual([
      { product: product('a'), items: [{ itemId: '1', name: 'Milk' }, { itemId: '2', name: 'Trim milk' }] },
    ]);
    expect(leftOffItems(built).map((i) => i.itemId)).toEqual(['3', '4']);
    expect(rowCounts(built)).toEqual({ total: 4, matched: 2, leftOff: 2, searching: 0 });
  });
});
