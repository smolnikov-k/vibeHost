import { parse } from 'parse5';

type HtmlNode = {
  tagName?: string;
  childNodes?: HtmlNode[];
  sourceCodeLocation?: { startOffset: number; endTag?: { startOffset: number } } | null;
};

/** Keep the original bytes, including HTML strings inside inline scripts. */
export function insertBeforeHtmlEndTag(html: string, tagName: 'head' | 'body', markup: string): string {
  const document = parse(html, { sourceCodeLocationInfo: true });
  function find(node: HtmlNode): number | undefined {
    if (node.tagName === tagName) return node.sourceCodeLocation?.endTag?.startOffset;
    for (const child of node.childNodes || []) {
      const offset = find(child);
      if (offset !== undefined) return offset;
    }
    return undefined;
  }
  const offset = find(document);
  return offset === undefined ? `${html}${markup}\n` : `${html.slice(0, offset)}${markup}\n${html.slice(offset)}`;
}
