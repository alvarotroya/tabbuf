import { describe, expect, it } from 'vitest';
import { COMMANDS, commandOf, complete, cycle } from '../../entrypoints/manager/complete';

const values = (input: string) => complete(input, ['tokyonight', 'nord', 'nightfox']).items.map((i) => i.value);

describe('completion on the : line', () => {
  it('completes command names by prefix, with descriptions', () => {
    expect(values('ded')).toEqual(['dedup']);
    expect(values('co')).toEqual(['copy', 'colorscheme']);
    expect(complete('ded', []).items[0]!.description).toMatch(/duplicate/);
    expect(values('')).toHaveLength(COMMANDS.length);
  });

  it('keeps a range in front of the command', () => {
    expect(complete("'<,'>so", []).head).toBe("'<,'>");
    expect(values("'<,'>so")).toEqual(['sort']);
    expect(values('%s')).toContain('substitute');
  });

  it('completes arguments of :set, :colo, :sort and :groupby', () => {
    expect(values('set no')).toEqual(['nourls', 'notitles', 'nonumber', 'norelativenumber']);
    expect(values('se ti')).toEqual(['titles']);
    expect(values('colo n')).toEqual(['nord', 'nightfox']);
    expect(complete('colo n', []).head).toBe('colo ');
    expect(values('sort! d')).toEqual(['domain']);
    expect(values('set nu rel')).toEqual(['relativenumber']);
    expect(complete('set nu rel', []).head).toBe('set nu ');
  });

  it('offers nothing for free text', () => {
    expect(values('s/foo/')).toEqual([]);
    expect(values('g/x/d')).toEqual([]);
    expect(values('dedup x')).toEqual([]);
  });

  it('resolves abbreviations as the Vim library does', () => {
    expect(['w', 'colo', 'se', 'sor', 'm', 'co', 't', 'cop'].map(commandOf)).toEqual(['write', 'colorscheme', 'set', 'sort', 'move', 'copy', 't', 'copy']);
  });

  it('cycles through matches and back to the typed text', () => {
    expect([cycle(-1, 3, 1), cycle(0, 3, 1), cycle(2, 3, 1), cycle(-1, 3, -1), cycle(0, 3, -1)]).toEqual([0, 1, -1, 2, -1]);
  });
});
