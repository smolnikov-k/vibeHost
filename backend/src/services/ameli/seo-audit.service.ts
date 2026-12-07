import fs from 'fs';
import path from 'path';
import * as parse5 from 'parse5';
import { config } from '../../config';
import { getDraftDir } from './workspace.service';

export interface SeoIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  page: string;
  title: string;
  detail: string;
  autoFixable: boolean;
}

export interface SeoAuditResult {
  score: number;
  checkedPages: number;
  summary: {
    critical: number;
    warning: number;
    passed: number;
  };
  issues: SeoIssue[];
}

interface ParseNode {
  nodeName: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: ParseNode[];
  value?: string;
}

function walkNodes(node: ParseNode, visitor: (n: ParseNode) => void): void {
  visitor(node);
  if (node.childNodes) {
    for (const child of node.childNodes) {
      walkNodes(child, visitor);
    }
  }
}

function getAttr(node: ParseNode, name: string): string | undefined {
  return node.attrs?.find((a) => a.name.toLowerCase() === name.toLowerCase())?.value;
}

function getText(node: ParseNode): string {
  let out = '';
  walkNodes(node, (n) => {
    if (n.nodeName === '#text' && n.value) out += n.value;
  });
  return out.trim().replace(/\s+/g, ' ');
}

function collectHtmlFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (curr: string) => {
    if (out.length >= 30) return;
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      if (out.length >= 30) return;
      const full = path.join(curr, entry.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(html|htm)$/i.test(entry.name)) {
        out.push(path.relative(dir, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(dir);
  return out.sort();
}

export function runSeoAudit(projectId: string, slug: string, metrikaId?: string | null): SeoAuditResult {
  const draftDir = getDraftDir(projectId);
  const liveDir = path.join(config.sitesDir, slug);
  const targetDir = fs.existsSync(draftDir) && fs.readdirSync(draftDir).length > 0 ? draftDir : liveDir;

  const issues: SeoIssue[] = [];
  let passed = 0;

  if (!fs.existsSync(targetDir)) {
    return {
      score: 0,
      checkedPages: 0,
      summary: { critical: 1, warning: 0, passed: 0 },
      issues: [{
        id: 'no-files',
        severity: 'critical',
        page: '/',
        title: 'Нет файлов сайта',
        detail: 'Загрузите архив или создайте сайт с помощью Ameli.',
        autoFixable: false,
      }],
    };
  }

  const htmlFiles = collectHtmlFiles(targetDir);
  if (htmlFiles.length === 0) {
    return {
      score: 0,
      checkedPages: 0,
      summary: { critical: 1, warning: 0, passed: 0 },
      issues: [{
        id: 'no-html',
        severity: 'critical',
        page: '/',
        title: 'Не найдены HTML-страницы',
        detail: 'В проекте нет ни одного .html файла (включая index.html).',
        autoFixable: true,
      }],
    };
  }

  const titlesSeen = new Map<string, string>();
  const descsSeen = new Map<string, string>();

  for (const rel of htmlFiles) {
    const raw = fs.readFileSync(path.join(targetDir, rel), 'utf-8');
    const doc = parse5.parse(raw) as unknown as ParseNode;

    let titleText = '';
    let metaDesc = '';
    let hasViewport = false;
    let hasCanonical = false;
    let hasOgTitle = false;
    let hasOgDesc = false;
    let hasOgImage = false;
    let hasJsonLd = false;
    let h1Count = 0;
    let imgMissingAlt = 0;

    walkNodes(doc, (n) => {
      const tag = n.nodeName.toLowerCase();
      if (tag === 'title' && !titleText) {
        titleText = getText(n);
      } else if (tag === 'meta') {
        const name = (getAttr(n, 'name') || '').toLowerCase();
        const prop = (getAttr(n, 'property') || '').toLowerCase();
        const content = (getAttr(n, 'content') || '').trim();
        if (name === 'description' && content) metaDesc = content;
        if (name === 'viewport' && content) hasViewport = true;
        if (prop === 'og:title' && content) hasOgTitle = true;
        if (prop === 'og:description' && content) hasOgDesc = true;
        if (prop === 'og:image' && content) hasOgImage = true;
      } else if (tag === 'link') {
        const relAttr = (getAttr(n, 'rel') || '').toLowerCase();
        if (relAttr.split(/\s+/).includes('canonical') && getAttr(n, 'href')) {
          hasCanonical = true;
        }
      } else if (tag === 'script') {
        const type = (getAttr(n, 'type') || '').toLowerCase();
        if (type === 'application/ld+json') hasJsonLd = true;
      } else if (tag === 'h1') {
        h1Count += 1;
      } else if (tag === 'img') {
        const alt = getAttr(n, 'alt');
        if (alt === undefined) imgMissingAlt += 1;
      }
    });

    if (!titleText) {
      issues.push({
        id: `missing-title:${rel}`,
        severity: 'critical',
        page: rel,
        title: 'Отсутствует тег <title>',
        detail: 'Заголовок страницы обязателен для поиска и сниппета в Яндексе и Google.',
        autoFixable: true,
      });
    } else {
      if (titleText.length < 15 || titleText.length > 70) {
        issues.push({
          id: `title-length:${rel}`,
          severity: 'warning',
          page: rel,
          title: `Длина <title> (${titleText.length} симв.) вне нормы 15-70`,
          detail: `Текущий title: "${titleText.slice(0, 80)}"`,
          autoFixable: true,
        });
      } else {
        passed += 1;
      }
      if (titlesSeen.has(titleText)) {
        issues.push({
          id: `dup-title:${rel}`,
          severity: 'warning',
          page: rel,
          title: 'Дублируется <title>',
          detail: `Совпадает со страницей ${titlesSeen.get(titleText)}.`,
          autoFixable: true,
        });
      } else {
        titlesSeen.set(titleText, rel);
      }
    }

    if (!metaDesc) {
      issues.push({
        id: `missing-desc:${rel}`,
        severity: 'critical',
        page: rel,
        title: 'Отсутствует meta description',
        detail: 'Добавьте описание 70-160 символов для привлекательного сниппета.',
        autoFixable: true,
      });
    } else {
      if (metaDesc.length < 50 || metaDesc.length > 170) {
        issues.push({
          id: `desc-length:${rel}`,
          severity: 'warning',
          page: rel,
          title: `Длина meta description (${metaDesc.length} симв.) вне нормы 50-170`,
          detail: 'Рекомендуется 70-160 символов.',
          autoFixable: true,
        });
      } else {
        passed += 1;
      }
      if (descsSeen.has(metaDesc)) {
        issues.push({
          id: `dup-desc:${rel}`,
          severity: 'warning',
          page: rel,
          title: 'Дублируется meta description',
          detail: `Совпадает со страницей ${descsSeen.get(metaDesc)}.`,
          autoFixable: true,
        });
      } else {
        descsSeen.set(metaDesc, rel);
      }
    }

    if (h1Count === 0) {
      issues.push({
        id: `missing-h1:${rel}`,
        severity: 'critical',
        page: rel,
        title: 'Нет заголовка <h1>',
        detail: 'На каждой странице должен быть один главный заголовок <h1>.',
        autoFixable: true,
      });
    } else if (h1Count > 1) {
      issues.push({
        id: `multi-h1:${rel}`,
        severity: 'warning',
        page: rel,
        title: `Найдено ${h1Count} заголовков <h1>`,
        detail: 'Рекомендуется оставить один <h1>, остальные заменить на <h2>.',
        autoFixable: true,
      });
    } else {
      passed += 1;
    }

    if (imgMissingAlt > 0) {
      issues.push({
        id: `img-alt:${rel}`,
        severity: 'warning',
        page: rel,
        title: `У ${imgMissingAlt} изображений нет атрибута alt`,
        detail: 'Атрибуты alt помогают поиску по картинкам и доступности.',
        autoFixable: true,
      });
    } else {
      passed += 1;
    }

    if (!hasViewport) {
      issues.push({
        id: `viewport:${rel}`,
        severity: 'critical',
        page: rel,
        title: 'Отсутствует meta viewport',
        detail: 'Без него сайт плохо отображается на мобильных устройствах.',
        autoFixable: true,
      });
    } else {
      passed += 1;
    }

    if (!hasCanonical) {
      issues.push({
        id: `canonical:${rel}`,
        severity: 'info',
        page: rel,
        title: 'Не указан link rel="canonical"',
        detail: 'Помогает избежать дублей страниц в индексе.',
        autoFixable: true,
      });
    } else {
      passed += 1;
    }

    if (!hasOgTitle || !hasOgDesc) {
      issues.push({
        id: `og-tags:${rel}`,
        severity: 'warning',
        page: rel,
        title: 'Неполные OpenGraph-теги (og:title / og:description)',
        detail: 'Ссылки на сайт в Telegram и соцсетях будут выглядеть менее информативно.',
        autoFixable: true,
      });
    } else {
      passed += 1;
    }

    if (!hasOgImage) {
      issues.push({
        id: `og-image:${rel}`,
        severity: 'info',
        page: rel,
        title: 'Нет og:image',
        detail: 'При репосте ссылки в мессенджерах не будет превью-картинки.',
        autoFixable: false,
      });
    }

    if (!hasJsonLd && rel === 'index.html') {
      issues.push({
        id: `json-ld:${rel}`,
        severity: 'info',
        page: rel,
        title: 'Нет микроразметки Schema.org (JSON-LD)',
        detail: 'Разметка Organization / LocalBusiness улучшает представление в Яндексе и Google.',
        autoFixable: true,
      });
    } else if (hasJsonLd) {
      passed += 1;
    }
  }

  // Site-wide checks
  if (!fs.existsSync(path.join(targetDir, 'robots.txt'))) {
    issues.push({
      id: 'missing-robots',
      severity: 'warning',
      page: 'robots.txt',
      title: 'Отсутствует robots.txt',
      detail: 'Поисковые роботы ожидают robots.txt со ссылкой на Sitemap.',
      autoFixable: true,
    });
  } else {
    passed += 1;
  }

  if (!fs.existsSync(path.join(targetDir, 'sitemap.xml'))) {
    issues.push({
      id: 'missing-sitemap',
      severity: 'warning',
      page: 'sitemap.xml',
      title: 'Отсутствует sitemap.xml',
      detail: 'Карта сайта ускоряет индексацию всех страниц.',
      autoFixable: true,
    });
  } else {
    passed += 1;
  }

  if (!metrikaId) {
    issues.push({
      id: 'missing-metrika',
      severity: 'info',
      page: 'Настройки',
      title: 'Не подключена Яндекс Метрика',
      detail: 'Укажите номер счётчика - Ameli или платформа автоматически встроят его на все страницы.',
      autoFixable: false,
    });
  } else {
    passed += 1;
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;
  const penalty = criticalCount * 15 + warningCount * 6 + infoCount * 2;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    score,
    checkedPages: htmlFiles.length,
    summary: {
      critical: criticalCount,
      warning: warningCount,
      passed,
    },
    issues,
  };
}
