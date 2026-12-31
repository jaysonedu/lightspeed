export const PAGE_CONTEXT_SCRIPT = `(() => {
  const fields = Array.from(document.querySelectorAll('input, textarea, select')).map((element) => {
    const input = element;
    return {
      type: (input.getAttribute('type') || input.tagName || '').toLowerCase(),
      name: input.getAttribute('name') || input.id || '',
      value: 'value' in input ? String(input.value || '') : '',
      autocomplete: input.getAttribute('autocomplete') || ''
    };
  });

  const visibleText = (document.body && document.body.innerText ? document.body.innerText : '').trim();
  const selectedText = String(window.getSelection ? window.getSelection() : '').trim();

  return {
    url: String(location.href || ''),
    title: String(document.title || ''),
    selectedText,
    visibleText,
    fields
  };
})()`
