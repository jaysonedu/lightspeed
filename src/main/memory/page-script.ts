const EDITABLE = `'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]'`
const SENSITIVE = `Boolean(document.querySelector('input[type="password" i], input[autocomplete^="cc-" i], input[autocomplete="one-time-code" i]'))`

const SELECTION = `(() => {
  const selection = window.getSelection && window.getSelection();
  if (!selection || selection.isCollapsed || ${SENSITIVE}) return '';
  const editable = (node) => {
    const element = node && (node.nodeType === 1 ? node : node.parentElement);
    return Boolean(element && (element.isContentEditable || element.closest(${EDITABLE})));
  };
  if (editable(document.activeElement) || editable(selection.anchorNode) || editable(selection.focusNode)) return '';
  for (const element of document.querySelectorAll(${EDITABLE})) {
    if (selection.containsNode(element, true)) return '';
  }
  return String(selection).trim().slice(0, 2000);
})()`

export const MEMORY_SELECTION_SCRIPT = `({ url: String(location.href || ''), selection: ${SELECTION} })`

// Reads page text for session memory. Form controls and editable areas are
// skipped, and pages with a password or payment field report no text.
export const MEMORY_PAGE_SCRIPT = `(() => {
  const result = { url: String(location.href || ''), title: String(document.title || ''), sensitive: ${SENSITIVE}, text: '', selection: '' };
  if (result.sensitive || !document.body) return result;
  const main = document.querySelector('main, [role="main"], article');
  const source = main && (main.textContent || '').trim().length > 200 ? main : document.body;
  const skip = ${EDITABLE} + ', script, style, noscript, template, svg, iframe, [hidden], [aria-hidden="true"]' + (source === document.body ? '' : ', nav, footer');
  const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
  const shown = new Map();
  const parts = [];
  let length = 0;
  let block = null;
  let visited = 0;
  while (walker.nextNode() && length < 20000 && visited < 20000) {
    visited += 1;
    const node = walker.currentNode;
    const parent = node.parentElement;
    const text = node.nodeValue.replace(/\\s+/g, ' ').trim();
    if (!text || !parent) continue;
    let visible = shown.get(parent);
    if (visible === undefined) {
      visible = !parent.closest(skip) && (parent.checkVisibility ? parent.checkVisibility({ visibilityProperty: true }) || getComputedStyle(parent).display === 'contents' : true);
      shown.set(parent, visible);
    }
    if (!visible) continue;
    const owner = parent.closest('p, li, h1, h2, h3, h4, h5, h6, div, td, th, pre, section, header, blockquote, dt, dd, button, tr') || parent;
    parts.push(owner === block ? ' ' + text : '\\n' + text);
    block = owner;
    length += text.length + 1;
  }
  const meta = document.querySelector('meta[name="description"]');
  const summary = meta ? String(meta.getAttribute('content') || '').trim().slice(0, 400) : '';
  const body = parts.join('').trim();
  result.text = summary && !body.includes(summary) ? summary + '\\n' + body : body;
  result.selection = ${SELECTION};
  return result;
})()`

// Resolves once the selection has settled, so no polling is needed.
export const MEMORY_WAIT_SELECTION_SCRIPT = `new Promise((resolve) => {
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const selection = ${SELECTION};
      if (!selection) return;
      document.removeEventListener('selectionchange', changed);
      resolve({ url: String(location.href || ''), selection });
    }, 500);
  };
  document.addEventListener('selectionchange', changed);
})`
