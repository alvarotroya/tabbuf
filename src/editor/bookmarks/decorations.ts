import { StateEffect, StateField, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { isNewFolder, parseBookmarkLine, readBookmarkLine } from '../../core/bookmarks/parse';
import type { RenderedBookmarks, TabLookup } from '../../core/bookmarks/types';
import { URL_SEP, type View } from '../../core/render';
import { duplicateKey } from '../../core/transforms';
import type { LineError } from '../../core/types';
import {
  BADGE_WIDTH,
  GAP,
  GroupDotWidget,
  NoteWidget,
  SeparatorWidget,
  TabIconWidget,
  clampCursor,
  decorationPlugin,
  prefixRange,
  protectIds,
  urlMark,
} from '../tabs/decorations';

export interface BookmarkContext {
  base?: RenderedBookmarks;
  view: View;
  errors: LineError[];
  titleWidth: number;
  tabs?: TabLookup;
}

export const setBookmarkContext = StateEffect.define<BookmarkContext>();

export const bookmarkContext = StateField.define<BookmarkContext>({
  create: () => ({ view: 'both', errors: [], titleWidth: 80 }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setBookmarkContext)) return e.value;
    if (tr.docChanged && value.errors.length > 0) return { ...value, errors: [] };
    return value;
  },
});

class FolderWidget extends WidgetType {
  override eq() {
    return true;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = 'tb-icon tb-folder-icon';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
}

const folderWidget = new FolderWidget();

class BlankIconWidget extends WidgetType {
  override eq() {
    return true;
  }
  override toDOM() {
    const span = document.createElement('span');
    span.className = 'tb-icon tb-blank-icon';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
}

const blankIcon = new BlankIconWidget();

export function buildBookmarks(doc: Text, ctx: BookmarkContext): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const add = (from: number, to: number, d: Decoration) => ranges.push(d.range(from, to));
  const errorsByLine = new Map<number, string>();
  for (const e of ctx.errors) if (!errorsByLine.has(e.line)) errorsByLine.set(e.line, e.message);
  const nodes = ctx.base?.nodes;

  const urlOfLine = (text: string, id?: string): string | undefined => {
    const at = text.lastIndexOf(URL_SEP);
    if (at !== -1) return text.slice(at + 1).trim();
    const info = id !== undefined ? nodes?.get(id) : undefined;
    if (info?.folder) return undefined;
    if (ctx.view === 'urls' && info?.url !== undefined) return text;
    return info?.url;
  };

  const counts = new Map<string, number>();
  const keyOfLine = new Map<number, string>();
  let titleColumn = 0;
  for (let i = 1; i <= doc.lines; i++) {
    const text = doc.line(i).text;
    const l = parseBookmarkLine(text, i - 1);
    if ('message' in l || l.kind !== 'node') continue;
    const at = l.text.lastIndexOf(URL_SEP);
    if (at !== -1) titleColumn = Math.max(titleColumn, Math.min(l.depth * 4 + at, ctx.titleWidth));
    const url = urlOfLine(l.text, l.id);
    if (!url || (l.id !== undefined && nodes?.get(l.id)?.folder)) continue;
    const key = duplicateKey(url);
    keyOfLine.set(i, key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const anyDup = [...counts.values()].some((n) => n > 1);

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const l = parseBookmarkLine(line.text, i - 1);
    const node = !('message' in l) && l.kind === 'node' ? l : undefined;
    const info = node?.id !== undefined ? nodes?.get(node.id) : undefined;
    const prefix = prefixRange(line.text, line.from);
    const error = errorsByLine.get(i - 1) ?? ('message' in l ? l.message : undefined);
    const folder = info ? info.folder : node ? node.groupId !== undefined || isNewFolder(node.text) : false;

    let edited = false;
    let note: string | undefined;
    if (node && info && !error) {
      const read = readBookmarkLine(node.text, info, ctx.view, i - 1);
      if ('message' in read) note = read.message;
      else edited = read.title !== undefined || read.url !== undefined;
    }
    const isNew = node !== undefined && (node.id === undefined || !info);
    const cls = [folder ? 'tb-folder' : '', info?.separator ? 'tb-separator' : '', info?.top ? 'tb-top' : '', error ? 'tb-error' : '', isNew ? 'tb-new' : '', edited ? 'tb-edited' : '']
      .filter(Boolean)
      .join(' ');
    if (cls) add(line.from, line.from, Decoration.line({ class: cls }));
    if (edited) add(line.from, line.from, Decoration.widget({ widget: new NoteWidget('~', 'tb-sign'), side: -2 }));

    if (prefix) {
      let widget: WidgetType;
      if (prefix.id.kind === 'group') widget = new GroupDotWidget(/\(([^(),]+)/.exec(node?.text ?? '')?.[1]?.trim() ?? 'grey');
      else if (folder) widget = folderWidget;
      else if (info?.separator) widget = blankIcon;
      else widget = new TabIconWidget(urlOfLine(node?.text ?? '', node?.id) ?? '', false);
      add(prefix.from, prefix.to, Decoration.replace({ widget }));
    } else if (node) {
      const at = line.from + (line.text.length - line.text.trimStart().length);
      add(at, at, Decoration.widget({ widget: new NoteWidget('+', 'tb-plus'), side: -1 }));
      if (folder) add(at, at, Decoration.widget({ widget: folderWidget, side: -1 }));
    }

    const copies = counts.get(keyOfLine.get(i) ?? '') ?? 0;
    const badge = copies > 1 ? `dup ×${copies}` : '';
    const sep = node && !folder ? line.text.lastIndexOf(URL_SEP) : -1;
    if (node && sep !== -1) {
      const indent = line.text.length - line.text.trimStart().length;
      const titleEnd = sep - (prefix ? prefix.to - line.from : indent) + indent;
      const pad = Math.max(titleColumn - titleEnd, 0) + GAP + (anyDup ? BADGE_WIDTH : 0);
      add(line.from + sep, line.from + sep + 1, Decoration.replace({ widget: new SeparatorWidget(pad, badge) }));
      if (sep + 1 < line.text.length) add(line.from + sep + 1, line.to, urlMark);
    } else if (badge) {
      add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(badge, 'tb-dup tb-dup-end'), side: 1 }));
    }
    if (info && !info.folder && ctx.view === 'urls' && sep === -1 && info.url !== undefined && info.title !== info.url) {
      if (edited && prefix && prefix.to < line.to) add(prefix.to, line.to, urlMark);
      add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(info.title, 'tb-ghost-title'), side: 2 }));
    }
    if (info?.top || info?.managed) {
      const text = info.managed ? (info.top ? 'managed, read-only' : 'read-only') : 'fixed';
      add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(text, 'tb-lock'), side: 2 }));
    }

    if (error) add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(error, 'tb-error-note'), side: 3 }));
    else if (note) add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(note, 'tb-warn-note'), side: 3 }));
  }
  return Decoration.set(ranges, true);
}

export function bookmarkExtensions(onRefused: (dropped: number, kept: number) => void): Extension {
  return [bookmarkContext, decorationPlugin(bookmarkContext, buildBookmarks), clampCursor, protectIds(onRefused)];
}
