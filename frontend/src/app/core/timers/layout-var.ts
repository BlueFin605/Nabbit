/**
 * Publishes an element's measured height as a CSS variable on the document root, so fixed and sticky elements can sit
 * clear of it with plain `calc()` (LAY-1, LAY-2). It observes the border box, so padding and borders count, and writes
 * only when the rounded height changes. The returned function stops observing and writes `0px`.
 */
export function publishHeight(doc: Document, name: string, el: HTMLElement): () => void {
  const root = doc.documentElement;
  let last: number | null = null;
  const write = (height: number): void => {
    const rounded = Math.round(height);
    if (rounded === last) return;
    last = rounded;
    root.style.setProperty(name, `${rounded}px`);
  };

  write(el.getBoundingClientRect().height);
  const Observer = doc.defaultView?.ResizeObserver;
  let observer: ResizeObserver | null = null;
  if (Observer) {
    observer = new Observer((entries) => {
      const entry = entries[entries.length - 1];
      write(entry?.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height);
    });
    observer.observe(el, { box: 'border-box' });
  }
  return () => {
    observer?.disconnect();
    write(0);
  };
}
