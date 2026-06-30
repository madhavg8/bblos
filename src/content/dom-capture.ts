/**
 * ============================================
 * Content Script — DOM Capture & Structuring
 * ============================================
 *
 * This content script is injected into the active tab via
 * chrome.scripting.executeScript() when the user wants to
 * include page context in their chat message.
 *
 * Output format: Structured text with '|' separators between elements.
 * Supports: iframes (same-origin), shadow DOM, pseudo elements (::before/::after)
 *
 * Based on patterns from chrome-ai-assistant + our existing element-specific formatting.
 *
 * Usage: This script is executed programmatically by the
 * service worker or popup, not statically injected.
 */

import {DomCaptureResult} from "./types"


/** Tags to completely skip (no useful content for LLM) */
const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'META', 'LINK',
  'HEAD', 'TEMPLATE', 'SLOT',
]);

/** Inline elements that don't need block-level formatting */
const INLINE_TAGS = new Set([
  'SPAN', 'A', 'STRONG', 'EM', 'B', 'I', 'U', 'SMALL', 'MARK',
  'CODE', 'ABBR', 'TIME', 'SUB', 'SUP',
]);



/**
 * Get pseudo element text (::before, ::after).
 * Some websites render important content via CSS pseudo elements.
 */
function getPseudoText(element: Element): string {
  let pseudoText = '';
  try {
    const before = window.getComputedStyle(element, '::before');
    if (before && before.content && before.content !== 'none' && before.content !== 'normal') {
      pseudoText += before.content.replace(/["']/g, '') + ' ';
    }
    const after = window.getComputedStyle(element, '::after');
    if (after && after.content && after.content !== 'none' && after.content !== 'normal') {
      pseudoText += after.content.replace(/["']/g, '') + ' ';
    }
  } catch (e) {
    // getComputedStyle can fail on detached elements
  }
  return pseudoText;
}

/**
 * Check if an element is visible on the page.
 * Skips hidden elements to avoid capturing irrelevant content.
 */
function isVisible(el: Element): boolean {
  try {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Process a link element into markdown format.
 */
function processLink(el: HTMLAnchorElement): string {
  const text = el.textContent?.trim() || '';
  const href = el.href || '';
  if (!text && !href) return '';
  if (!href || href === '#' || href.startsWith('javascript:')) return text;
  return `[${text}](${href})`;
}

/**
 * Process a form element into a structured description.
 */
function processFormElement(el: Element): string {
  const tag = el.tagName;

  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    const type = input.type || 'text';
    if (type === 'hidden') return '';
    const name = input.name || '';
    const placeholder = input.placeholder || '';
    const value = input.value && type !== 'password' ? input.value : '';
    const parts = [`[Input:${type}`];
    if (name) parts.push(`name="${name}"`);
    if (placeholder) parts.push(`placeholder="${placeholder}"`);
    if (value) parts.push(`value="${value}"`);
    parts.push(']');
    return parts.join(' ');
  }

  if (tag === 'TEXTAREA') {
    const textarea = el as HTMLTextAreaElement;
    const name = textarea.name || '';
    const placeholder = textarea.placeholder || '';
    const parts = ['[Textarea'];
    if (name) parts.push(`name="${name}"`);
    if (placeholder) parts.push(`placeholder="${placeholder}"`);
    parts.push(']');
    return parts.join(' ');
  }

  if (tag === 'SELECT') {
    const select = el as HTMLSelectElement;
    const name = select.name || '';
    const options = Array.from(select.options).map(o => o.text).join(', ');
    const parts = [`[Select:${name || 'unnamed'}`];
    if (options) parts.push(`options=[${options}]`);
    parts.push(']');
    return parts.join(' ');
  }

  if (tag === 'BUTTON') {
    const text = el.textContent?.trim() || '';
    return text ? `[Button: ${text}]` : '[Button]';
  }

  return '';
}

/**
 * Process a heading element into markdown format.
 */
function processHeading(el: Element): string {
  const level = parseInt(el.tagName[1]); // H1=1, H2=2, etc.
  const text = el.textContent?.trim() || '';
  if (!text) return '';
  return `${'#'.repeat(level)} ${text}`;
}

/**
 * Process an image element.
 */
function processImage(el: HTMLImageElement): string {
  const alt = el.alt || '';
  const src = el.src || '';
  if (!src) return '';
  return `![${alt}](${src})`;
}

/**
 * Process an HTML table into markdown table format.
 */
function processTable(table: HTMLTableElement): string {
  const lines: string[] = [];

  // Process header row
  const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
  if (headerRow) {
    const headers = Array.from(headerRow.querySelectorAll('th, td')).map(cell => cell.textContent?.trim() || '');
    if (headers.some(h => h)) {
      lines.push('| ' + headers.join(' | ') + ' |');
      lines.push('| ' + headers.map(() => '---').join(' | ') + ' |');
    }
  }

  // Process body rows
  const bodyRows = table.querySelectorAll('tbody tr');
  const rowsToProcess = bodyRows.length > 0 ? bodyRows : table.querySelectorAll('tr');

  for (const row of rowsToProcess) {
    if (row === headerRow) continue;
    const cells = Array.from(row.querySelectorAll('td')).map(cell => cell.textContent?.trim() || '');
    if (cells.length > 0) {
      lines.push('| ' + cells.join(' | ') + ' |');
    }
  }

  return lines.join(' | ');
}

/**
 * Extract text from a same-origin iframe.
 * Cross-origin iframes are skipped (caught by try/catch).
 */
function extractFromIframe(iframeElement: HTMLIFrameElement): string {
  let result = '';
  try {
    const iframeDoc = iframeElement.contentDocument || iframeElement.contentWindow?.document;
    if (iframeDoc && iframeDoc.body) {
      const parts: string[] = [];
      walkDOM(iframeDoc.body, parts);
      result = parts.join(' ').trim();
    }
  } catch (e) {
    // Cross-origin iframe — cannot access, skip silently
  }
  return result;
}

/**
 * Extract text from a shadow root recursively.
 */
function extractFromShadowRoot(shadowRoot: ShadowRoot): string {
  if (!shadowRoot) return '';
  let result = '';
  for (const node of Array.from(shadowRoot.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) result += text + ' ';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childResult = processElement(node as Element);
      if (childResult) {
        if (result) result += '|';
        result += childResult;
      }
    }
  }
  return result;
}

/**
 * Process a single element and its children.
 * Returns the structured text representation of this element.
 */
function processElement(el: Element): string {
  if (!el) return '';

  const tag = el.tagName;

  // Skip unwanted tags
  if (SKIP_TAGS.has(tag)) return '';

  // Skip invisible elements
  if (!isVisible(el)) return '';

  let result = '';

  // Add pseudo element text (::before, ::after)
  const pseudoText = getPseudoText(el);
  if (pseudoText) {
    result += pseudoText;
  }

  // Process specific element types (return early, no child recursion needed)
  if (tag.startsWith('H') && tag.length === 2 && tag[1] >= '1' && tag[1] <= '6') {
    return processHeading(el);
  }

  if (tag === 'A') {
    return processLink(el as HTMLAnchorElement);
  }

  if (tag === 'IMG') {
    return processImage(el as HTMLImageElement);
  }

  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
    return processFormElement(el);
  }

  if (tag === 'LI') {
    const text = el.textContent?.trim() || '';
    return text ? `- ${text}` : '';
  }

  if (tag === 'BR') {
    return '\n';
  }

  if (tag === 'HR') {
    return '\n---\n';
  }

  if (tag === 'TABLE') {
    return processTable(el as HTMLTableElement);
  }

  // Handle iframes — extract content from same-origin iframes
  if (tag === 'IFRAME') {
    const iframeContent = extractFromIframe(el as HTMLIFrameElement);
    if (iframeContent) {
      return `[IFRAME:${iframeContent}]`;
    }
    return '';
  }

  // For block-level elements, add newlines
  if (!INLINE_TAGS.has(tag)) {
    result += '\n';
  }

  // Process child nodes
  let hasContent = !!result.trim();
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent?.trim();
      if (text) {
        if (hasContent) result += '|';
        result += text + ' ';
        hasContent = true;
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const childEl = child as Element;

      // Handle shadow DOM on child
      if (childEl.shadowRoot) {
        const shadowText = extractFromShadowRoot(childEl.shadowRoot);
        if (shadowText) {
          if (hasContent) result += '|';
          result += `[SHADOW:${shadowText}]`;
          hasContent = true;
        }
        // Also process the element's own children (light DOM)
        const childResult = processElement(childEl);
        if (childResult) {
          if (hasContent) result += '|';
          result += childResult;
          hasContent = true;
        }
      } else {
        const childResult = processElement(childEl);
        if (childResult) {
          if (hasContent) result += '|';
          result += childResult;
          hasContent = true;
        }
      }
    }
  }

  // Also check for shadow DOM on current element (in case it was added dynamically)
  if (el.shadowRoot) {
    const shadowText = extractFromShadowRoot(el.shadowRoot);
    if (shadowText) {
      if (hasContent) result += '|';
      result += `[SHADOW:${shadowText}]`;
    }
  }

  // Trailing newline for block elements
  if (!INLINE_TAGS.has(tag)) {
    result += '\n';
  }

  return result;
}

/**
 * Recursively walk the DOM tree and extract structured text.
 * This is the core function that converts the DOM into clean text.
 */
function walkDOM(node: Node, output: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent?.trim();
    if (text) {
      output.push(text);
    }
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const el = node as Element;
  const result = processElement(el);
  if (result) {
    output.push(result);
  }
}

/**
 * Main capture function — parses the current page's DOM
 * into clean, structured text with full support for
 * iframes, shadow DOM, and pseudo elements.
 */
function captureDOM(): DomCaptureResult {
  const title = document.title || '';
  const url = window.location.href || '';

  const outputParts: string[] = [];
  walkDOM(document.body, outputParts);

  let content = outputParts.join(' ')
    // Collapse multiple newlines
    .replace(/\n{3,}/g, '\n\n')
    // Collapse multiple spaces (but not newlines)
    .replace(/[^\S\n]{2,}/g, ' ')
    .trim();

  // Compute DOM summary statistics
  const totalHeadings = document.querySelectorAll('h1, h2, h3, h4, h5, h6').length;
  const totalLinks = document.querySelectorAll('a[href]').length;
  const totalImages = document.querySelectorAll('img').length;
  const totalForms = document.querySelectorAll('form').length;
  const totalButtons = document.querySelectorAll('button, input[type="button"], input[type="submit"]').length;
  const totalIframes = document.querySelectorAll('iframe').length;

  // Count shadow DOM hosts
  let shadowHostCount = 0;
  document.querySelectorAll('*').forEach(el => {
    if (el.shadowRoot) shadowHostCount++;
  });

  const bodyLength = document.body?.innerText?.length || 0;

  return {
    title,
    url,
    content,
    domSummary: {
      totalHeadings,
      totalLinks,
      totalImages,
      totalForms,
      totalButtons,
      totalIframes,
      shadowHostCount,
      bodyLength,
      textLength: content.length,
    },
  };
}

// ---- Message Listener ----
// Listen for CAPTURE_DOM messages from the popup/service worker
chrome.runtime.onMessage.addListener(
  (message, _sender, sendResponse) => {
    if (message.type === 'CAPTURE_DOM') {
      const result = captureDOM();
      sendResponse(result);
    }
    // Return true to indicate async response capability
    return true;
  }
);
