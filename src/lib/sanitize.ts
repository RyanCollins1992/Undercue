// Allow-list HTML sanitiser for presenter scripts. Script HTML comes from our
// own PDF converter or the editor, but it is stored on disk, so it is always
// re-sanitised before display: only formatting tags, no attributes, no links,
// no images, no scripts.

const ALLOWED = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'MARK', 'CODE', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT']);

export function sanitize(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const walk = (node: Element) => {
    for (const child of [...node.children]) {
      if (DROP_WITH_CONTENT.has(child.tagName)) { child.remove(); continue; }
      walk(child);
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
      } else {
        for (const a of [...child.attributes]) child.removeAttribute(a.name);
      }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

export const htmlToText = (html: string) => {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
};

export const isEmptyHtml = (html: string) => !htmlToText(html);
