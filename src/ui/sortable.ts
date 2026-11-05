/**
 * Reihenfolge per Ziehen ändern (Maus und Touch) – am Griff „⠿“ jeder Zeile.
 * Pfeiltasten auf dem Griff verschieben ebenfalls (Tastatur).
 * `onChange` bekommt die Zeilen in der neuen Reihenfolge.
 */
export const dragHandleHtml = (label = 'Zum Verschieben ziehen') =>
  `<span class="drag-handle" data-drag-handle role="button" tabindex="0" aria-label="${label}" title="${label}">⠿</span>`;

export function makeSortable(list: HTMLElement, opts: { item: string; onChange?: (items: HTMLElement[]) => void }): void {
  const items = () => [...list.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.matches(opts.item));
  const scroller = (): HTMLElement => {
    let el: HTMLElement | null = list.parentElement;
    while (el) {
      const o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return document.scrollingElement as HTMLElement;
  };
  const changed = (before: HTMLElement[]) => {
    const after = items();
    if (after.some((x, i) => x !== before[i])) opts.onChange?.(after);
  };

  list.addEventListener('pointerdown', (e) => {
    const handle = (e.target as HTMLElement).closest('[data-drag-handle]');
    const item = handle?.closest<HTMLElement>(opts.item);
    if (!handle || !item || item.parentElement !== list || e.button > 0) return;
    e.preventDefault();
    const before = items();
    const box = scroller();
    item.classList.add('dragging');
    list.classList.add('sorting');
    // Ereignisse am Fenster abhören: beim Umsortieren wandert der Griff im DOM, eine Zeiger-Bindung ginge verloren
    const pid = e.pointerId;
    let lastY = e.clientY;
    let raf = 0;

    const place = (y: number) => {
      const others = items().filter((x) => x !== item);
      const next = others.find((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
      if (next) { if (item.nextElementSibling !== next) list.insertBefore(item, next); }
      else if (list.lastElementChild !== item) list.append(item);
    };
    // am Rand des sichtbaren Bereichs automatisch weiterblättern
    const autoScroll = () => {
      const r = box === document.scrollingElement ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect();
      const edge = 48;
      const dy = lastY < r.top + edge ? -12 : lastY > r.bottom - edge ? 12 : 0;
      if (dy) { box.scrollBy(0, dy); place(lastY); }
      raf = requestAnimationFrame(autoScroll);
    };
    raf = requestAnimationFrame(autoScroll);

    const move = (ev: PointerEvent) => { if (ev.pointerId !== pid) return; ev.preventDefault(); lastY = ev.clientY; place(ev.clientY); };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      item.classList.remove('dragging');
      list.classList.remove('sorting');
      changed(before);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  list.addEventListener('keydown', (e) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-drag-handle]');
    const item = handle?.closest<HTMLElement>(opts.item);
    if (!handle || !item || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const before = items();
    const i = before.indexOf(item);
    const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
    if (j < 0 || j >= before.length) return;
    if (j < i) list.insertBefore(item, before[j]); else before[j].after(item);
    handle.focus();
    changed(before);
  });
}
