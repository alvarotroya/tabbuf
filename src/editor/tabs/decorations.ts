import { EditorSelection, EditorState, StateEffect, StateField, Transaction, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { faviconUrl } from '../../browser/platform';
import { lineId, type LineId } from '../../core/ids';
import { parseLine } from '../../core/parse';
import { readTabLine } from '../../core/plan';
import { URL_SEP, type View } from '../../core/render';
import { duplicateKey } from '../../core/transforms';
import type { GroupState, LineError, TabState } from '../../core/types';

/** What the decorations need to know about the window. */
export interface DecorationContext {
  tabs: Map<number, TabState>;
  groups: Map<number, GroupState>;
  /** Titles and URLs as rendered, to mark edited lines. */
  titles: Map<number, string>;
  urls: Map<number, string>;
  errors: LineError[];
  /** Widest title before the URL column, in characters. */
  titleWidth: number;
  /** Which fields the buffer shows; in the URL view titles are drawn as read-only text. */
  view?: View;
}

export const setContext = StateEffect.define<DecorationContext>();

export const contextField = StateField.define<DecorationContext>({
  create: () => ({ tabs: new Map(), groups: new Map(), titles: new Map(), urls: new Map(), errors: [], titleWidth: 80 }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setContext)) return e.value;
    if (tr.docChanged && value.errors.length > 0) return { ...value, errors: [] };
    return value;
  },
});

/** Range of the hidden id prefix on a line, if it has one. */
export function prefixRange(text: string, from: number): { from: number; to: number; id: LineId } | undefined {
  const l = lineId(text);
  return l && { from: from + l.start, to: from + l.end, id: l.id };
}

export class TabIconWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly pinned: boolean,
    readonly favicon?: string,
  ) {
    super();
  }
  override eq(other: TabIconWidget) {
    return other.url === this.url && other.pinned === this.pinned && other.favicon === this.favicon;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = 'tb-icon';
    const src = faviconUrl(this.url, this.favicon);
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.width = 16;
      img.height = 16;
      img.addEventListener('error', () => img.replaceWith(letterIcon(this.url)), { once: true });
      span.append(img);
    } else {
      span.append(letterIcon(this.url));
    }
    if (this.pinned) {
      const pin = document.createElement('span');
      pin.className = 'tb-pin';
      pin.title = 'Pinned';
      span.append(pin);
    }
    return span;
  }
}

/** A stand-in for a missing favicon: the first letter of the site's name. */
function letterIcon(pageUrl: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'tb-letter';
  el.setAttribute('aria-hidden', 'true');
  let host = '';
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {}
  // Drawn by CSS, so the letter is not part of the line's text.
  el.dataset.letter = (host[0] ?? '').toUpperCase();
  return el;
}

export class GroupDotWidget extends WidgetType {
  constructor(readonly color: string) {
    super();
  }
  override eq(other: GroupDotWidget) {
    return other.color === this.color;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = `tb-dot tb-color-${this.color}`;
    return span;
  }
}

export class NoteWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly cls: string,
  ) {
    super();
  }
  override eq(other: NoteWidget) {
    return other.text === this.text && other.cls === this.cls;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = this.cls;
    span.textContent = this.text;
    return span;
  }
  override ignoreEvent() {
    return false;
  }
}

/** Stands in for the tab character between title and URL: pads titles to one column and holds badges. */
export class SeparatorWidget extends WidgetType {
  constructor(
    readonly width: number,
    readonly badge: string,
  ) {
    super();
  }
  override eq(other: SeparatorWidget) {
    return other.width === this.width && other.badge === this.badge;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = 'tb-sep';
    span.style.width = `${this.width}ch`;
    if (this.badge) {
      const b = document.createElement('span');
      b.className = 'tb-dup';
      b.textContent = this.badge;
      span.append(b);
    }
    return span;
  }
  override ignoreEvent() {
    return false;
  }
}

export const BADGE_WIDTH = 10;
export const urlMark = Decoration.mark({ class: 'tb-url-text' });
export const GAP = 3;

/** In the URL view, an existing tab line without a URL field shows only its URL. */
function urlOnly(pl: { id?: number; url?: string }, ctx: DecorationContext): boolean {
  return ctx.view === 'urls' && pl.id !== undefined && pl.url === undefined && ctx.urls.has(pl.id);
}

export function build(doc: Text, ctx: DecorationContext): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const builder = { add: (from: number, to: number, d: Decoration) => ranges.push(d.range(from, to)) };
  const errorsByLine = new Map<number, string>();
  for (const e of ctx.errors) if (!errorsByLine.has(e.line)) errorsByLine.set(e.line, e.message);

  // One pass to find duplicates and the width of the title column.
  const urlCount = new Map<string, number>();
  const keyOfLine = new Map<number, string>();
  let titleColumn = 0;
  for (let i = 1; i <= doc.lines; i++) {
    const text = doc.line(i).text;
    const pl = parseLine(text, i - 1);
    if ('message' in pl || pl.kind !== 'tab') continue;
    if (pl.url !== undefined) {
      const indent = text.length - text.trimStart().length;
      titleColumn = Math.max(titleColumn, Math.min(indent + pl.title.length, ctx.titleWidth));
    }
    const url = pl.url || (pl.id !== undefined ? (urlOnly(pl, ctx) ? pl.title : ctx.tabs.get(pl.id)?.url) : undefined);
    if (!url) continue;
    const key = duplicateKey(url);
    keyOfLine.set(i, key);
    urlCount.set(key, (urlCount.get(key) ?? 0) + 1);
  }
  const anyDup = [...urlCount.values()].some((n) => n > 1);

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const prefix = prefixRange(line.text, line.from);
    const pl = parseLine(line.text, i - 1);
    const isHeader = !('message' in pl) && pl.kind === 'header';
    const tabLine = !('message' in pl) && pl.kind === 'tab' ? pl : undefined;
    const error = errorsByLine.get(i - 1);
    const isNew = !prefix && line.text.trim() !== '';

    let edited = false;
    let note: [string, string] | undefined;
    if (tabLine && tabLine.id !== undefined && !error) {
      const read = readTabLine(tabLine, ctx.titles.get(tabLine.id) ?? '', ctx.urls.get(tabLine.id), ctx.view === 'urls');
      if ('message' in read) note = [read.message, 'tb-warn-note'];
      else {
        edited = read.url !== undefined;
        if (read.titleEdited) note = ['title edits are ignored', 'tb-warn-note'];
      }
    }

    const lineClass = [
      isHeader ? 'tb-header' : '',
      error ? 'tb-error' : '',
      isNew && !isHeader ? 'tb-new' : '',
      edited ? 'tb-edited' : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (lineClass) builder.add(line.from, line.from, Decoration.line({ class: lineClass }));
    if (edited) {
      builder.add(line.from, line.from, Decoration.widget({ widget: new NoteWidget('~', 'tb-sign'), side: -2 }));
    }

    if (prefix) {
      let widget: WidgetType | undefined;
      if (prefix.id.kind === 'group') {
        const g = ctx.groups.get(prefix.id.id);
        widget = new GroupDotWidget(g?.color ?? 'grey');
      } else if (prefix.id.kind === 'bookmark') {
        // A bookmark line put into the tab buffer.
        widget = new TabIconWidget(tabLine?.url ?? '', false);
      } else {
        const t = ctx.tabs.get(prefix.id.id);
        widget = new TabIconWidget(t?.url ?? '', t?.pinned ?? false, t?.favIconUrl);
      }
      builder.add(prefix.from, prefix.to, Decoration.replace({ widget }));
    } else if (isNew && !isHeader) {
      const at = line.from + (line.text.length - line.text.trimStart().length);
      builder.add(at, at, Decoration.widget({ widget: new NoteWidget('+', 'tb-plus'), side: -1 }));
    } else if (isHeader) {
      const m = /\(([^()]*)\)\s*$/.exec(line.text);
      const color = m?.[1]?.split(',')[0]?.trim() || 'grey';
      const at = line.from + (line.text.length - line.text.trimStart().length);
      builder.add(at, at, Decoration.widget({ widget: new GroupDotWidget(color), side: -1 }));
    }

    const copies = urlCount.get(keyOfLine.get(i) ?? '') ?? 0;
    const badge = copies > 1 ? `dup ×${copies}` : '';
    const sep = tabLine?.url !== undefined ? line.text.lastIndexOf(URL_SEP) : -1;
    if (tabLine && sep !== -1) {
      const indent = line.text.length - line.text.trimStart().length;
      const pad = Math.max(titleColumn - indent - tabLine.title.length, 0) + GAP + (anyDup ? BADGE_WIDTH : 0);
      builder.add(line.from + sep, line.from + sep + 1, Decoration.replace({ widget: new SeparatorWidget(pad, badge) }));
      if (sep + 1 < line.text.length) builder.add(line.from + sep + 1, line.to, urlMark);
    } else if (badge) {
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(badge, 'tb-dup tb-dup-end'), side: 1 }));
    }
    if (tabLine && urlOnly(tabLine, ctx)) {
      if (edited && prefix && prefix.to < line.to) builder.add(prefix.to, line.to, urlMark);
      const title = ctx.titles.get(tabLine.id!) ?? '';
      if (title !== ctx.urls.get(tabLine.id!)) {
        builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(title, 'tb-ghost-title'), side: 2 }));
      }
    }

    if (error) {
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(error, 'tb-error-note'), side: 3 }));
    } else if (note) {
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(note[0], note[1]), side: 3 }));
    } else if (isNew) {
      const text = isHeader ? 'new group' : 'new tab';
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(text, 'tb-url tb-new-note'), side: 2 }));
    }
  }
  return Decoration.set(ranges, true);
}

/** Only replaced text (the hidden id, the tab character) is skipped as a unit; marked URL text is not. */
export function atomicOf(set: DecorationSet): DecorationSet {
  return set.update({ filter: (from, to, d) => from < to && d.spec.widget !== undefined });
}

/**
 * Decorations from `make`, rebuilt when the text or `field` changes. Widgets that stand in for
 * text (hidden ids, the tab character) are atomic, so the cursor skips them.
 */
export function decorationPlugin<C>(field: StateField<C>, make: (doc: Text, ctx: C) => DecorationSet): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      atomic: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = make(view.state.doc, view.state.field(field));
        this.atomic = atomicOf(this.decorations);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.startState.field(field) !== u.state.field(field)) {
          this.decorations = make(u.state.doc, u.state.field(field));
          this.atomic = atomicOf(this.decorations);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.atomic ?? Decoration.none),
    },
  );
}

const decorations = decorationPlugin(contextField, build);

/** Start of the last word on a line, outside its hidden prefix; Vim's `b` lands there. */
function lastWordStart(state: EditorState, lineNumber: number): number {
  const line = state.doc.line(lineNumber);
  const prefix = prefixRange(line.text, line.from);
  const min = prefix ? prefix.to - line.from : 0;
  let at = min;
  for (const m of line.text.matchAll(/\w+|[^\w\s]+/g)) if (m.index >= min) at = m.index;
  return line.from + at;
}

/**
 * Keep the cursor out of the hidden id prefix, as oil.nvim does. A jump back into the
 * prefix (`b`, `B`, `ge`) continues to the previous line, as it would without the prefix;
 * a one-character step (`h`, `0`) stops after it. This runs after the update instead of
 * as a transaction filter so that Vim's own edits stay untouched.
 */
export function clampedSelection(state: EditorState, before?: EditorSelection): EditorSelection | undefined {
  let changed = false;
  const ranges = state.selection.ranges.map((r, i) => {
    const line = state.doc.lineAt(r.head);
    const prefix = prefixRange(line.text, line.from);
    if (!prefix || r.head >= prefix.to) return r;
    changed = true;
    const old = before?.ranges[i]?.head;
    if (r.empty && old === prefix.to && prefix.to - r.head > 1 && r.head > prefix.from && line.number > 1) {
      return EditorSelection.cursor(lastWordStart(state, line.number - 1));
    }
    // Vim's normal-mode cursor may be a one-character range; real selections keep their anchor.
    if (r.empty || (r.anchor >= line.from && r.anchor <= prefix.to)) return EditorSelection.cursor(prefix.to);
    return EditorSelection.range(r.anchor, prefix.to);
  });
  return changed ? EditorSelection.create(ranges, state.selection.mainIndex) : undefined;
}

export const clampCursor = EditorView.updateListener.of((u) => {
  if (!u.selectionSet || !clampedSelection(u.state)) return;
  const before = u.startState.selection;
  queueMicrotask(() => {
    const selection = clampedSelection(u.view.state, before);
    if (selection) u.view.dispatch({ selection });
  });
});

/**
 * Refuse edits that cut into a hidden id: changing an id would point the line at another
 * tab. Edits that take the whole id with the rest of the line (`dd`, `cc`, `:d`) are fine,
 * as are undo and redo.
 */
/** Whether a change would alter or hide a hidden id. */
function hitsId(doc: Text, from: number, to: number, text: string): boolean {
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(to).number;
  for (let n = first; n <= last; n++) {
    const line = doc.line(n);
    const prefix = prefixRange(line.text, line.from);
    if (!prefix) continue;
    const touches = from < prefix.to && to > prefix.from;
    const inside = from > prefix.from && from < prefix.to;
    const wholeLine = from <= prefix.from && to >= line.to;
    // Text typed right before the id would hide it, unless it is indentation or whole lines.
    const before = from >= line.from && from <= prefix.from && to === from && text !== '' && !/^\s*$|\n$/.test(text);
    if (((touches || inside) && !wholeLine) || before) return true;
  }
  return false;
}

/**
 * Where spaces typed right after a hidden id belong: before it, as indentation. The id is
 * invisible, so `I` and spaces look like indenting the line and should do that.
 */
function indentAfterId(doc: Text, pos: number): number | undefined {
  const line = doc.lineAt(pos);
  const prefix = prefixRange(line.text, line.from);
  return prefix && pos === prefix.to ? prefix.from : undefined;
}

/**
 * Keep edits away from hidden ids. A single edit that would change one is refused. An edit
 * made of many changes, such as a substitution over the buffer, keeps the changes outside
 * ids and drops the rest. `onRefused` gets the number dropped and kept.
 */
export function protectIds(onRefused: (dropped: number, kept: number) => void): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr;
    const doc = tr.startState.doc;
    const kept: { from: number; to: number; insert: string }[] = [];
    let dropped = 0;
    let moved = false;
    tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
      const insert = inserted.toString();
      const indentAt = from === to && /^[ \t]+$/.test(insert) ? indentAfterId(doc, from) : undefined;
      if (indentAt !== undefined) {
        moved = true;
        kept.push({ from: indentAt, to: indentAt, insert });
      } else if (hitsId(doc, from, to, insert)) dropped++;
      else kept.push({ from, to, insert });
    });
    if (dropped === 0 && !moved) return tr;
    if (dropped > 0) queueMicrotask(() => onRefused(dropped, kept.length));
    if (kept.length === 0) return [];
    const event = tr.annotation(Transaction.userEvent);
    return { changes: kept, ...(event ? { userEvent: event } : {}) };
  });
}

export function bufferExtensions(onRefused: (dropped: number, kept: number) => void): Extension {
  return [contextField, decorations, clampCursor, protectIds(onRefused)];
}
