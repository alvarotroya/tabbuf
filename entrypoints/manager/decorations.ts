import { EditorSelection, EditorState, RangeSetBuilder, StateEffect, StateField, type Extension, type Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { duplicateKey } from '../../src/core/transforms';
import type { GroupState, LineError, TabState } from '../../src/core/types';

/** What the decorations need to know about the window. */
export interface DecorationContext {
  tabs: Map<number, TabState>;
  groups: Map<number, GroupState>;
  selfTabId?: number;
  errors: LineError[];
}

export const setContext = StateEffect.define<DecorationContext>();

export const contextField = StateField.define<DecorationContext>({
  create: () => ({ tabs: new Map(), groups: new Map(), errors: [] }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setContext)) return e.value;
    if (tr.docChanged && value.errors.length > 0) return { ...value, errors: [] };
    return value;
  },
});

const PREFIX = /^(\s*)(\/(g?)(\d+) )/;

/** Range of the hidden id prefix on a line, if it has one. */
function prefixRange(text: string, from: number): { from: number; to: number; group: boolean; id: number } | undefined {
  const m = PREFIX.exec(text);
  if (!m) return undefined;
  const start = from + m[1]!.length;
  return { from: start, to: start + m[2]!.length, group: m[3] === 'g', id: Number(m[4]) };
}

class TabIconWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly pinned: boolean,
  ) {
    super();
  }
  override eq(other: TabIconWidget) {
    return other.url === this.url && other.pinned === this.pinned;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = 'tb-icon';
    const img = document.createElement('img');
    img.src = faviconUrl(this.url);
    img.alt = '';
    img.width = 16;
    img.height = 16;
    span.append(img);
    if (this.pinned) {
      const pin = document.createElement('span');
      pin.className = 'tb-pin';
      pin.title = 'Pinned';
      span.append(pin);
    }
    return span;
  }
}

class GroupDotWidget extends WidgetType {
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

class NoteWidget extends WidgetType {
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

function faviconUrl(pageUrl: string): string {
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', pageUrl || 'about:blank');
  url.searchParams.set('size', '16');
  return url.href;
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const path = u.pathname === '/' ? '' : u.pathname;
      let shown = u.host.replace(/^www\./, '') + path + u.search;
      try {
        shown = decodeURI(shown);
      } catch {
        // keep the encoded form
      }
      return shown.slice(0, 80);
    }
  } catch {
    // fall through
  }
  return url.slice(0, 80);
}

function build(doc: Text, ctx: DecorationContext): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const errorsByLine = new Map<number, string>();
  for (const e of ctx.errors) if (!errorsByLine.has(e.line)) errorsByLine.set(e.line, e.message);

  // Tabs whose URL appears on more than one line of the buffer.
  const urlCount = new Map<string, number>();
  const keyOfLine = new Map<number, string>();
  for (let i = 1; i <= doc.lines; i++) {
    const m = /^\s*\/(\d+) /.exec(doc.line(i).text);
    const url = m ? ctx.tabs.get(Number(m[1]))?.url : undefined;
    if (!url) continue;
    const key = duplicateKey(url);
    keyOfLine.set(i, key);
    urlCount.set(key, (urlCount.get(key) ?? 0) + 1);
  }

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const prefix = prefixRange(line.text, line.from);
    const isHeader = line.text.replace(PREFIX, '').trimStart().startsWith('##');
    const error = errorsByLine.get(i - 1);
    const isNew = !prefix && line.text.trim() !== '';

    const lineClass = [isHeader ? 'tb-header' : '', error ? 'tb-error' : '', isNew && !isHeader ? 'tb-new' : '']
      .filter(Boolean)
      .join(' ');
    if (lineClass) builder.add(line.from, line.from, Decoration.line({ class: lineClass }));

    if (prefix) {
      let widget: WidgetType | undefined;
      if (prefix.group) {
        const g = ctx.groups.get(prefix.id);
        widget = new GroupDotWidget(g?.color ?? 'grey');
      } else {
        const t = ctx.tabs.get(prefix.id);
        widget = new TabIconWidget(t?.url ?? '', t?.pinned ?? false);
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

    if (error) {
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(error, 'tb-error-note'), side: 1 }));
    } else if (prefix && !prefix.group) {
      const t = ctx.tabs.get(prefix.id);
      let note = prefix.id === ctx.selfTabId ? 'this page' : t ? shortUrl(t.url) : '';
      if (t && note === line.text.slice(prefix.to - line.from).trim()) note = '';
      if (note) builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(note, 'tb-url'), side: 1 }));
      const copies = urlCount.get(keyOfLine.get(i) ?? '') ?? 0;
      if (copies > 1) {
        builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(`dup ×${copies}`, 'tb-dup'), side: 2 }));
      }
    } else if (isNew) {
      const note = isHeader ? 'new group' : 'new tab';
      builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(note, 'tb-url tb-new-note'), side: 1 }));
    }
  }
  return builder.finish();
}

const decorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view.state.doc, view.state.field(contextField));
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.startState.field(contextField) !== u.state.field(contextField)) {
        this.decorations = build(u.state.doc, u.state.field(contextField));
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations ?? Decoration.none),
  },
);

/**
 * Keep the cursor out of the hidden id prefix, as oil.nvim does. This runs after the
 * update instead of as a transaction filter so that Vim's own edits stay untouched.
 */
function clampedSelection(state: EditorState): EditorSelection | undefined {
  let changed = false;
  const ranges = state.selection.ranges.map((r) => {
    const line = state.doc.lineAt(r.head);
    const prefix = prefixRange(line.text, line.from);
    if (!prefix || r.head >= prefix.to) return r;
    changed = true;
    // Vim's normal-mode cursor may be a one-character range; real selections keep their anchor.
    if (r.empty || (r.anchor >= line.from && r.anchor <= prefix.to)) return EditorSelection.cursor(prefix.to);
    return EditorSelection.range(r.anchor, prefix.to);
  });
  return changed ? EditorSelection.create(ranges, state.selection.mainIndex) : undefined;
}

const clampCursor = EditorView.updateListener.of((u) => {
  if (!u.selectionSet || !clampedSelection(u.state)) return;
  queueMicrotask(() => {
    const selection = clampedSelection(u.view.state);
    if (selection) u.view.dispatch({ selection });
  });
});

export function bufferExtensions(): Extension {
  return [contextField, decorations, clampCursor];
}
