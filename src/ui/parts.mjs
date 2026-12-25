// What the panels and tiles are put together from.

/** An element, with its properties and what is in it. */
export function h(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/** A panel that a click on its backdrop closes. */
export function closes(el, onClose) {
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  el.addEventListener('close', onClose);
}

/** The same, with what opens and closes it. Opening it again closes it. */
export function panel(el, onOpen, onClose) {
  closes(el, onClose);
  return {
    open() { if (el.open) { el.close(); return; } el.showModal(); onOpen(); },
    close() { if (el.open) el.close(); },
  };
}
