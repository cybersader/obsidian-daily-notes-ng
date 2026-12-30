import { JSDOM } from 'jsdom';

interface DomElementInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
}

function applyElementInfo(el: HTMLElement, info?: string | DomElementInfo): void {
  if (!info) return;
  if (typeof info === 'string') {
    if (info.trim()) {
      for (const c of info.trim().split(/\s+/)) {
        el.classList.add(c);
      }
    }
    return;
  }
  if (info.cls) {
    const classes = Array.isArray(info.cls)
      ? info.cls
      : info.cls.trim().split(/\s+/).filter(Boolean);
    for (const c of classes) {
      el.classList.add(c);
    }
  }
  if (info.text !== undefined) {
    el.textContent = info.text;
  }
  if (info.title !== undefined) {
    el.title = info.title;
  }
  if (info.attr) {
    for (const [k, v] of Object.entries(info.attr)) {
      if (v === null || v === false) {
        el.removeAttribute(k);
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
}

/**
 * Install a JSDOM environment augmented with Obsidian's HTMLElement helpers.
 * Returns a teardown callback that restores globals.
 */
export function installObsidianDom(): {
  dom: JSDOM;
  document: Document;
  teardown: () => void;
} {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/',
  });

  const proto = dom.window.HTMLElement.prototype as any;

  proto.empty = function empty(this: HTMLElement) {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
  };

  proto.createEl = function createEl(
    this: HTMLElement,
    tag: string,
    info?: string | DomElementInfo
  ): HTMLElement {
    const child = dom.window.document.createElement(tag);
    applyElementInfo(child, info);
    this.appendChild(child);
    return child;
  };

  proto.createDiv = function createDiv(
    this: HTMLElement,
    info?: string | DomElementInfo
  ): HTMLDivElement {
    return (this as any).createEl('div', info) as HTMLDivElement;
  };

  proto.createSpan = function createSpan(
    this: HTMLElement,
    info?: string | DomElementInfo
  ): HTMLSpanElement {
    return (this as any).createEl('span', info) as HTMLSpanElement;
  };

  proto.addClass = function addClass(this: HTMLElement, ...classes: string[]) {
    for (const cls of classes) {
      for (const token of cls.trim().split(/\s+/).filter(Boolean)) {
        this.classList.add(token);
      }
    }
  };

  proto.removeClass = function removeClass(this: HTMLElement, ...classes: string[]) {
    for (const cls of classes) {
      for (const token of cls.trim().split(/\s+/).filter(Boolean)) {
        this.classList.remove(token);
      }
    }
  };

  proto.toggleClass = function toggleClass(
    this: HTMLElement,
    cls: string,
    value: boolean
  ) {
    if (value) {
      this.classList.add(cls);
    } else {
      this.classList.remove(cls);
    }
  };

  proto.setText = function setText(this: HTMLElement, text: string) {
    this.textContent = text;
  };

  const prevDocument = (globalThis as any).document;
  const prevMouseEvent = (globalThis as any).MouseEvent;
  const prevEvent = (globalThis as any).Event;
  const prevHTMLElement = (globalThis as any).HTMLElement;

  (globalThis as any).document = dom.window.document;
  (globalThis as any).MouseEvent = dom.window.MouseEvent;
  (globalThis as any).Event = dom.window.Event;
  (globalThis as any).HTMLElement = dom.window.HTMLElement;

  return {
    dom,
    document: dom.window.document,
    teardown: () => {
      (globalThis as any).document = prevDocument;
      (globalThis as any).MouseEvent = prevMouseEvent;
      (globalThis as any).Event = prevEvent;
      (globalThis as any).HTMLElement = prevHTMLElement;
      dom.window.close();
    },
  };
}
