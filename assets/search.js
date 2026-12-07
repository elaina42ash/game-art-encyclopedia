// 使用与静态正文同时写入的索引，标题和正文检索由浏览器完成。
(() => {
  "use strict";

  // 摘要按显示字符数截取，并为第一处命中保留前文。
  const SNIPPET_LENGTH = 124;
  const SNIPPET_LEADING_CONTEXT = 28;

  /**
   * 统计文本命中的去重关键词数量。
   * @param {string} text 已转为小写的检索文本。
   * @param {string[]} terms 已转为小写的关键词。
   * @returns {number} 在当前文本出现的关键词数量。
   */
  function countMatches(text, terms) {
    return terms.filter((term) => text.includes(term)).length;
  }

  /**
   * 查找符合所有词的文章，并保留相关度最高的正文位置。
   * @param {object[]} articles 原始文章索引。
   * @param {string[]} terms 去重后的小写关键词。
   * @returns {object[]} 按标题、节标题、正文命中顺序排列的文章。
   */
  function findArticles(articles, terms) {
    const matches = [];
    for (const article of articles) {
      // 1. 所有词均须出现在同一篇文章中，位置可以分布在不同小节。
      const articleTitle = [article.id, article.title, article.englishTitle].join(" ").toLowerCase();
      const foundTerms = new Set(terms.filter((term) => articleTitle.includes(term)));
      let bestSection = null;

      // 2. 保留最相关的小节作为摘要及页面深链接的来源。
      for (const section of article.sections) {
        const heading = section.heading.toLowerCase();
        const content = section.text.toLowerCase();
        const headingMatches = countMatches(heading, terms);
        const bodyMatches = countMatches(content, terms);
        if (headingMatches + bodyMatches === 0) {
          continue;
        }
        for (const term of terms) {
          if (heading.includes(term) || content.includes(term)) {
            foundTerms.add(term);
          }
        }
        if (
          !bestSection
          || headingMatches > bestSection.headingMatches
          || (headingMatches === bestSection.headingMatches && bodyMatches > bestSection.bodyMatches)
        ) {
          bestSection = { ...section, headingMatches, bodyMatches };
        }
      }

      if (foundTerms.size === terms.length) {
        matches.push({ article, bestSection, titleMatches: countMatches(articleTitle, terms) });
      }
    }

    // 3. 相同相关度使用书稿编号保证顺序稳定。
    return matches.sort((first, second) =>
      second.titleMatches - first.titleMatches
      || (second.bestSection?.headingMatches ?? 0) - (first.bestSection?.headingMatches ?? 0)
      || (second.bestSection?.bodyMatches ?? 0) - (first.bestSection?.bodyMatches ?? 0)
      || first.article.id.localeCompare(second.article.id));
  }

  /**
   * 文本较长时，从第一处命中附近截取阅读摘要。
   * @param {string} text 原始文本。
   * @param {RegExp} termPattern 只对检索词作字面量匹配的表达式。
   * @returns {string} 带省略标记的可读摘要。
   */
  function makeSnippet(text, termPattern) {
    if (text.length <= SNIPPET_LENGTH) {
      return text;
    }
    const firstMatch = text.search(termPattern);
    const start = Math.max(0, firstMatch - SNIPPET_LEADING_CONTEXT);
    const excerpt = text.slice(start, start + SNIPPET_LENGTH).trim();
    return (start > 0 ? "…" : "") + excerpt + (start + SNIPPET_LENGTH < text.length ? "…" : "");
  }

  /**
   * 用文本节点和 mark 元素显示命中文字。
   * @param {HTMLElement} target 接收高亮文本的结果元素。
   * @param {string} text 原文。
   * @param {RegExp} termPattern 关键词字面量匹配。
   */
  function appendHighlights(target, text, termPattern) {
    let position = 0;
    for (const match of text.matchAll(termPattern)) {
      target.append(document.createTextNode(text.slice(position, match.index)));
      const highlight = document.createElement("mark");
      highlight.textContent = match[0];
      target.append(highlight);
      position = match.index + match[0].length;
    }
    target.append(document.createTextNode(text.slice(position)));
  }

  /**
   * 将单篇结果显示为标题链接、章节位置和一段摘要。
   * @param {object} result 带最佳小节位置的匹配结果。
   * @param {RegExp} termPattern 关键词字面量匹配。
   * @returns {HTMLLIElement} 可直接加入结果列表的节点。
   */
  function createResult(result, termPattern) {
    const { article, bestSection, titleMatches } = result;
    const item = document.createElement("li");
    item.className = "search-result";

    const context = document.createElement("div");
    context.className = "result-context";
    const chapterLink = document.createElement("a");
    chapterLink.href = article.chapterUrl;
    chapterLink.textContent = article.chapterTitle;
    context.append(chapterLink, " / " + article.id);

    const heading = document.createElement("h2");
    const titleLink = document.createElement("a");
    titleLink.href = article.url;
    appendHighlights(titleLink, article.title, termPattern);
    heading.append(titleLink);
    item.append(context, heading);

    // 直接命中题名时显示篇目简介，正文命中则提供对应小节的入口。
    const useSection = bestSection && (titleMatches === 0 || Boolean(bestSection.anchor));
    if (useSection && bestSection.anchor) {
      const sectionLink = document.createElement("a");
      sectionLink.href = article.url + "#" + bestSection.anchor;
      const sectionName = document.createElement("p");
      sectionName.className = "result-context";
      appendHighlights(sectionLink, bestSection.heading, termPattern);
      sectionName.append(sectionLink);
      item.append(sectionName);
    }
    const excerpt = document.createElement("p");
    const text = useSection ? bestSection.text || bestSection.heading : article.summary;
    appendHighlights(excerpt, makeSnippet(text, termPattern), termPattern);
    item.append(excerpt);

    return item;
  }

  const searchPage = document.querySelector("[data-search-page]");
  const field = searchPage.querySelector("[name=q]");
  const status = document.querySelector("[data-search-status]");
  const list = document.querySelector("[data-search-results]");
  const query = new URLSearchParams(window.location.search).get("q")?.trim() ?? "";
  field.value = query;

  if (!query) {
    return;
  }
  if (!Array.isArray(window.manuscriptSearchIndex)) {
    status.textContent = "搜索索引未载入，请刷新页面，或通过章节目录浏览。";
    return;
  }

  // 转义输入中的表达式符号，搜索按字面意义匹配。
  const terms = [...new Set(query.toLowerCase().split(/\s+/u))];
  const patternSource = [...terms]
    .sort((first, second) => second.length - first.length)
    .map((term) => term.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("|");
  const termPattern = new RegExp(patternSource, "giu");
  const results = findArticles(window.manuscriptSearchIndex, terms);

  if (results.length === 0) {
    status.textContent = "未找到“" + query + "”。可以尝试更短的关键词或浏览章节目录。";
    return;
  }
  status.textContent = "“" + query + "”找到 " + results.length + " 篇文章";

  const resultNodes = document.createDocumentFragment();
  for (const result of results) {
    resultNodes.append(createResult(result, termPattern));
  }
  list.append(resultNodes);
})();
