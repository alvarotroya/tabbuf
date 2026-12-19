import { applyPlan } from '../browser/apply';
import { cannotOpen } from '../browser/platform';
import { isSimple, planBuffer, rearrangedSince } from '../core/plan';
import type { WindowState } from '../core/types';
import { switchTo } from './buffers';
import { cursorTabId, jumpToLine } from './cursor';
import { confirmPlan, reportFailures, showMessage } from './dialogs';
import type { EditorApp } from './state';
import { setContext } from './tabs/decorations';
import { readTarget, reload } from './tabs/buffer';
import { bufferView, context, isModified } from './tabs/model';
import { appliedMessage, plural } from './ui';

const reopenKey = /Mac/.test(navigator.platform) ? '⌘⇧T' : 'Ctrl+Shift+T';

/** :w in the tab buffer: plan the edits, confirm them and apply them to the window. */
export async function write(app: EditorApp, force = false): Promise<boolean> {
  if (app.busy) return false;
  app.busy = true;
  // Until the write has asked, applied and reloaded; screen readers and the E2E tests wait on it.
  app.dom.editor.setAttribute('aria-busy', 'true');
  try {
    let current: WindowState;
    try {
      current = await readTarget(app);
    } catch {
      showMessage(app, 'The window was closed', 'error');
      return false;
    }
    const { view, bookmarks } = app;
    const result = planBuffer(
      app.base,
      { ...app.rendered, urlView: bufferView(app) === 'urls', bookmarkUrl: (id) => bookmarks.base?.nodes.get(id)?.url, cannotOpen },
      view.state.doc.toString(),
      current,
    );
    if (!result.ok) {
      const { errors } = result;
      view.dispatch({ effects: setContext.of(context(app, errors)) });
      const first = errors[0]!;
      jumpToLine(app, first.line);
      showMessage(app, `${plural(errors.length, 'error')}. Line ${first.line + 1}: ${first.message}`, 'error');
      return false;
    }
    const p = result.plan;
    if (p.changes.length === 0 && p.warnings.length === 0) {
      if (p.ignored.length > 0) {
        await reload(app, { fresh: true, keepTab: cursorTabId(view.state) });
        showMessage(app, 'No changes. Tabs cannot be renamed, so the edited titles were restored');
      } else showMessage(app, 'No changes');
      return true;
    }
    if (!force && rearrangedSince(app.base, current)) {
      showMessage(
        app,
        'W11: The window was rearranged since the buffer was loaded. :e! reloads (drops your edits), :w! applies anyway',
        'error',
      );
      return false;
    }
    const skip = app.settings.confirm === 'simple' && isSimple(p);
    if (!skip && !(await confirmPlan(app, p))) {
      showMessage(app, 'Cancelled');
      return false;
    }
    const keepTab = cursorTabId(view.state);
    const { failures } = await applyPlan(p, app.base, app.windowId, app.selfTabId);
    // Every tab was closed. In a popup the window closed with them; a tab editor stays.
    if (p.entries.length === 0 && app.selfTabId === undefined) return true;
    await reload(app, { fresh: true, keepTab });
    if (failures.length > 0) reportFailures(app, failures);
    else showMessage(app, appliedMessage(p, reopenKey));
    return failures.length === 0;
  } finally {
    app.busy = false;
    app.dom.editor.removeAttribute('aria-busy');
  }
}

/** :w in whichever buffer is on screen. */
export function writeActive(app: EditorApp, force: boolean): Promise<boolean> {
  return app.active === 'bookmarks' ? app.bookmarks.write(force) : write(app, force);
}

/** :wa: write each buffer with unsaved changes, then come back to the one on screen. */
export async function writeAll(app: EditorApp, force: boolean) {
  const start = app.active;
  const results: string[] = [];
  for (const name of ['tabs', 'bookmarks'] as const) {
    const modified = name === 'tabs' ? isModified(app) : app.bookmarks.loaded && app.bookmarks.isModified();
    if (!modified) continue;
    await switchTo(app, name, undefined, false, true);
    const ok = name === 'tabs' ? await write(app, force) : await app.bookmarks.write(force);
    // A failed write stays on screen with its errors.
    if (!ok) return false;
    results.push(`${name === 'tabs' ? 'Tabs' : 'Bookmarks'}: ${app.dom.message.textContent}`);
  }
  await switchTo(app, start, undefined, false, true);
  showMessage(app, results.length ? results.join(' · ') : 'No changes');
  return true;
}
