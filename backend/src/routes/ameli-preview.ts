import fs from 'fs';
import path from 'path';
import { Router, Request, Response } from 'express';
import { config } from '../config';
import { insertBeforeHtmlEndTag } from '../utils/html-injection';
import { getDraftDir, verifyDraftPreviewToken } from '../services/ameli/workspace.service';

const router = Router();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const SELECTOR_BRIDGE_SCRIPT = `
<script data-ameli-bridge>
(function() {
  var selectMode = false;
  var hovered = null;
  var prevOutline = "";

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    var parts = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== "html") {
      var tag = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift("#" + CSS.escape(cur.id));
        break;
      }
      var idx = 1;
      var sib = cur.previousElementSibling;
      while (sib) {
        if (sib.tagName === cur.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(tag + ":nth-of-type(" + idx + ")");
      cur = cur.parentElement;
    }
    return parts.join(" > ");
  }

  window.addEventListener("message", function(ev) {
    if (ev.data && ev.data.type === "ameli-toggle-select") {
      selectMode = Boolean(ev.data.enabled);
      if (!selectMode && hovered) {
        hovered.style.outline = prevOutline;
        hovered = null;
      }
      document.body.style.cursor = selectMode ? "crosshair" : "";
    }
  });

  document.addEventListener("mouseover", function(ev) {
    if (!selectMode) return;
    var t = ev.target;
    if (!t || t === document.body || t === document.documentElement) return;
    if (hovered && hovered !== t) hovered.style.outline = prevOutline;
    hovered = t;
    prevOutline = t.style.outline || "";
    t.style.outline = "2px solid #10b981";
  }, true);

  document.addEventListener("click", function(ev) {
    if (!selectMode) return;
    var t = ev.target;
    if (!t || t === document.body || t === document.documentElement) return;
    ev.preventDefault();
    ev.stopPropagation();
    var text = (t.innerText || t.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 140);
    var html = (t.outerHTML || "").slice(0, 320);
    window.parent.postMessage({
      type: "ameli-element-selected",
      selector: cssPath(t),
      tag: t.tagName.toLowerCase(),
      text: text,
      outerHtmlSnippet: html
    }, "${config.frontendUrl}");
  }, true);
})();
</script>
`;

function serveDraftFile(req: Request, res: Response, token: string, rawSubPath: string): void {
  const verified = verifyDraftPreviewToken(token);
  if (!verified) {
    res.status(401).send('Срок действия превью истёк. Обновите страницу редактора.');
    return;
  }

  const draftDir = getDraftDir(verified.projectId);
  if (!fs.existsSync(draftDir)) {
    res.status(404).send('Черновик пока пуст. Попросите Ameli создать сайт или загрузите архив.');
    return;
  }

  const cleanSub = (rawSubPath || 'index.html').replace(/^\/+/, '').split('?')[0] || 'index.html';
  if (cleanSub.includes('..') || cleanSub.includes('\0')) {
    res.status(400).send('Некорректный путь');
    return;
  }

  let filePath = path.resolve(draftDir, cleanSub);
  if (filePath !== draftDir && !filePath.startsWith(draftDir + path.sep)) {
    res.status(400).send('Некорректный путь');
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Файл не найден в черновике');
    return;
  }
  if (fs.lstatSync(filePath).isSymbolicLink()) {
    res.status(403).send('Запрещено');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.removeHeader('X-Frame-Options');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');

  if (ext === '.html' || ext === '.htm') {
    let html = fs.readFileSync(filePath, 'utf-8');
    const baseHref = `/api/internal/ameli-preview/${encodeURIComponent(token)}/`;
    const baseTag = `<base href="${baseHref}">`;
    if (html.includes('<head>')) {
      html = html.replace('<head>', `<head>\n${baseTag}`);
    } else if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>\n${baseTag}`);
    }
    html = insertBeforeHtmlEndTag(html, 'body', SELECTOR_BRIDGE_SCRIPT);
    res.send(html);
    return;
  }

  res.sendFile(filePath);
}

router.get('/ameli-preview/:token', (req: Request, res: Response) => {
  const token = String(req.params.token || '');
  if (!req.originalUrl.split('?')[0].endsWith('/')) {
    res.redirect(`/api/internal/ameli-preview/${encodeURIComponent(token)}/index.html`);
    return;
  }
  serveDraftFile(req, res, token, 'index.html');
});

router.get('/ameli-preview/:token/*', (req: Request, res: Response) => {
  const token = String(req.params.token || '');
  const rest = String((req.params as Record<string, string>)[0] || 'index.html');
  serveDraftFile(req, res, token, rest);
});

export default router;
