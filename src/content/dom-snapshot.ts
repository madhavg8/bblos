/**
 * ============================================
 * DOM Snapshot Content Script (for Agent)
 * ============================================
 *
 * This content script creates an indexed DOM snapshot for the agent.
 * Each interactive element gets a unique index that the LLM references.
 *
 * IMPORTANT: This file must be self-contained — no imports from the
 * extension's module system. It runs in the page's content script context.
 * Types are defined inline to avoid import issues.
 *
 * This script is injected via chrome.scripting.executeScript()
 * by the service worker's tool executor.
 *
 * Based on Browser Use's enhanced_snapshot.py pattern.
 */

// ---- Inline Type Definitions (self-contained) ----

interface DOMElementInline {
  index: number;
  tagName: string;
  text: string;
  attributes: Record<string, string>;
  xpath: string;
  isVisible: boolean;
}

interface DOMSnapshotInline {
  url: string;
  title: string;
  elements: DOMElementInline[];
  elementTree: string;
  elementCount: number;
  domHash: string;
}

interface ActionResultInline {
  success: boolean;
  output: string;
  error?: string;
}

// ---- Constants ----

const INTERACTIVE_TAGS = new Set([
  'A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY', 'DETAILS',
]);

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'META', 'LINK',
  'HEAD', 'TEMPLATE', 'SLOT',
]);

const MAX_TEXT_LENGTH = 100;
const MAX_ELEMENTS = 150;

// ---- Helper Functions ----

function isVisible(el: Element): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return false;
  }
  return true;
}

function getTextContent(el: Element): string {
  let text = '';
  if (el instanceof HTMLInputElement) {
    text = el.value || el.placeholder || '';
  } else if (el instanceof HTMLTextAreaElement) {
    text = el.value || el.placeholder || '';
  } else {
    text = '';
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.textContent?.trim() || '';
      }
    }
    if (!text) {
      text = el.textContent?.trim() || '';
    }
  }
  if (text.length > MAX_TEXT_LENGTH) {
    text = text.substring(0, MAX_TEXT_LENGTH) + '...';
  }
  return text;
}

function getRelevantAttributes(el: Element): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (el.id) attrs.id = el.id;
  if (el.className && typeof el.className === 'string') {
    const firstClass = el.className.trim().split(/\s+/)[0];
    if (firstClass) attrs.class = firstClass;
  }
  if (el instanceof HTMLAnchorElement) {
    if (el.href) attrs.href = el.href;
    if (el.target) attrs.target = el.target;
  }
  if (el instanceof HTMLInputElement) {
    attrs.type = el.type || 'text';
    if (el.name) attrs.name = el.name;
    if (el.placeholder) attrs.placeholder = el.placeholder;
    if (el.value && el.type !== 'password') attrs.value = el.value;
    if (el.type === 'password') attrs.value = '••••••••';
    if (el.disabled) attrs.disabled = 'true';
    if (el.checked) attrs.checked = 'true';
  }
  if (el instanceof HTMLTextAreaElement) {
    if (el.name) attrs.name = el.name;
    if (el.placeholder) attrs.placeholder = el.placeholder;
    if (el.disabled) attrs.disabled = 'true';
  }
  if (el instanceof HTMLSelectElement) {
    if (el.name) attrs.name = el.name;
    if (el.disabled) attrs.disabled = 'true';
    if (el.multiple) attrs.multiple = 'true';
    const selectedOption = el.options[el.selectedIndex];
    if (selectedOption) attrs.selected = selectedOption.text;
  }
  if (el instanceof HTMLButtonElement) {
    if (el.type) attrs.type = el.type;
    if (el.disabled) attrs.disabled = 'true';
  }
  if (el.getAttribute('role')) attrs.role = el.getAttribute('role')!;
  if (el.getAttribute('aria-label')) attrs['aria-label'] = el.getAttribute('aria-label')!;
  if (el.getAttribute('aria-expanded')) attrs['aria-expanded'] = el.getAttribute('aria-expanded')!;
  return attrs;
}

function getXPath(el: Element): string {
  if (el.id) return `//*[@id="${el.id}"]`;
  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let index = 1;
    let sibling: Element | null = current.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === current.tagName) index++;
      sibling = sibling.previousElementSibling;
    }
    parts.unshift(`${current.tagName.toLowerCase()}[${index}]`);
    current = current.parentElement;
  }
  return '/' + parts.join('/');
}

function computeDomHash(): string {
  const text = document.body?.innerText || '';
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

// ---- Core Functions ----

function collectInteractiveElements(): DOMElementInline[] {
  const elements: DOMElementInline[] = [];
  let index = 0;

  function walk(node: Node): void {
    if (index >= MAX_ELEMENTS) return;
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (SKIP_TAGS.has(tag)) return;
    if (!isVisible(el)) return;

    if (INTERACTIVE_TAGS.has(tag) || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') {
      elements.push({
        index,
        tagName: tag.toLowerCase(),
        text: getTextContent(el),
        attributes: getRelevantAttributes(el),
        xpath: getXPath(el),
        isVisible: true,
      });
      index++;
    }

    if (!INTERACTIVE_TAGS.has(tag)) {
      for (const child of Array.from(el.children)) walk(child);
    }
  }

  walk(document.body);
  return elements;
}

function buildElementTree(elements: DOMElementInline[]): string {
  return elements.map(el => {
    const attrParts = Object.entries(el.attributes)
      .filter(([key]) => key !== 'id')
      .map(([key, value]) => `${key}="${value.length > 50 ? value.substring(0, 50) + '...' : value}"`);
    const displayText = el.text ? ` "${el.text}"` : '';
    const attrString = attrParts.length > 0 ? ` [${attrParts.join(', ')}]` : '';
    if (el.tagName === 'a' && el.attributes.href) {
      const href = el.attributes.href.length > 80 ? el.attributes.href.substring(0, 80) + '...' : el.attributes.href;
      return `[${el.index}] ${el.tagName}${displayText} → ${href}${attrString}`;
    }
    return `[${el.index}] ${el.tagName}${displayText}${attrString}`;
  }).join('\n');
}

/**
 * Create a complete DOM snapshot.
 * Called via chrome.scripting.executeScript({ func: createDOMSnapshot }).
 */
export function createDOMSnapshot(): DOMSnapshotInline {
  const url = window.location.href;
  const title = document.title;
  const domHash = computeDomHash();
  const elements = collectInteractiveElements();
  const elementTree = buildElementTree(elements);
  return { url, title, elements, elementTree, elementCount: elements.length, domHash };
}

/**
 * Click an element by its index.
 * Called via chrome.scripting.executeScript({ func: clickElementByIndex, args: [index] }).
 */
export function clickElementByIndex(index: number): ActionResultInline {
  const snapshot = createDOMSnapshot();
  const element = snapshot.elements.find(el => el.index === index);
  if (!element) return { success: false, output: `Element [${index}] not found`, error: 'Element not found' };

  try {
    const result = document.evaluate(element.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    const domElement = result.singleNodeValue as Element | null;
    if (!domElement) return { success: false, output: `Element [${index}] not found in DOM`, error: 'DOM element not found' };
    (domElement as HTMLElement).click();
    return { success: true, output: `Clicked element [${index}] ${element.tagName}${element.text ? ` "${element.text}"` : ''}` };
  } catch (e) {
    return { success: false, output: `Failed to click element [${index}]`, error: String(e) };
  }
}

/**
 * Input text into an element by its index.
 * Called via chrome.scripting.executeScript({ func: inputTextByIndex, args: [index, text, clear] }).
 */
export function inputTextByIndex(index: number, text: string, clear: boolean = true): ActionResultInline {
  const snapshot = createDOMSnapshot();
  const element = snapshot.elements.find(el => el.index === index);
  if (!element) return { success: false, output: `Element [${index}] not found`, error: 'Element not found' };

  try {
    const result = document.evaluate(element.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    const domElement = result.singleNodeValue as HTMLElement | null;
    if (!domElement) return { success: false, output: `Element [${index}] not found in DOM`, error: 'DOM element not found' };

    if (domElement instanceof HTMLInputElement || domElement instanceof HTMLTextAreaElement) {
      domElement.focus();
      if (clear) {
        domElement.value = '';
        domElement.dispatchEvent(new Event('input', { bubbles: true }));
        domElement.dispatchEvent(new Event('change', { bubbles: true }));
      }
      domElement.value = text;
      domElement.dispatchEvent(new Event('input', { bubbles: true }));
      domElement.dispatchEvent(new Event('change', { bubbles: true }));
      return { success: true, output: `Input "${text}" into element [${index}] ${element.tagName}` };
    }
    return { success: false, output: `Element [${index}] is not an input field`, error: 'Not an input or textarea' };
  } catch (e) {
    return { success: false, output: `Failed to input text into element [${index}]`, error: String(e) };
  }
}

/**
 * Scroll the page.
 * Called via chrome.scripting.executeScript({ func: scrollPage, args: [direction, amount] }).
 */
export function scrollPage(direction: 'up' | 'down', amount: number = 500): ActionResultInline {
  const scrollY = direction === 'up' ? -amount : amount;
  window.scrollBy(0, scrollY);
  return { success: true, output: `Scrolled ${direction} by ${amount}px` };
}
