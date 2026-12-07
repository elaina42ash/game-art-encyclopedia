// 阅读目录、正文和图解互相独立，静态页面先提供完整的阅读入口。
(() => {
  "use strict";

  /**
   * 将同一组目录按视口显示为桌面侧栏或原生模态抽屉。
   * @param {HTMLElement} reader 阅读页布局根节点。
   */
  function enableReaderPanels(reader) {
    const drawer = reader.querySelector("[data-reader-drawer]");
    if (typeof drawer?.showModal !== "function") {
      return;
    }

    // 与样式表的平板布局断点一致。
    const compactViewport = window.matchMedia("(max-width: 1023px)");
    const drawerTitle = drawer.querySelector("[data-drawer-title]");
    const drawerContent = drawer.querySelector("[data-drawer-content]");
    const controls = [...reader.querySelectorAll("[data-panel-toggle]")];
    let activePanel = null;

    /** 同步按钮状态，桌面折叠与移动抽屉各自使用实际展开状态。 */
    function updateControls() {
      for (const control of controls) {
        const expanded = compactViewport.matches
          ? drawer.open && activePanel?.control === control
          : !reader.hasAttribute("data-" + control.dataset.panelToggle + "-collapsed");
        control.setAttribute("aria-expanded", String(expanded));
      }
    }

    for (const control of controls) {
      control.addEventListener("click", () => {
        // 1. 桌面直接收起对应列，剩余空间交还正文。
        if (!compactViewport.matches) {
          reader.toggleAttribute("data-" + control.dataset.panelToggle + "-collapsed");
          updateControls();
          return;
        }

        // 2. 小屏暂时移动原目录，保留节点、链接和章节的展开状态。
        if (activePanel) {
          return;
        }
        const panel = document.getElementById(control.getAttribute("aria-controls"));
        const home = document.createComment("目录原位");
        panel.replaceWith(home);
        drawerContent.append(panel);
        drawerTitle.textContent = control.textContent.trim();
        activePanel = { panel, home, control };
        drawer.showModal();
        updateControls();
      });
    }

    drawer.addEventListener("click", (event) => {
      if (event.target === drawer || event.target.closest('a[href^="#"]')) {
        drawer.close();
      }
    });

    drawer.addEventListener("close", () => {
      if (activePanel) {
        activePanel.home.replaceWith(activePanel.panel);
        activePanel = null;
      }
      updateControls();
    });

    compactViewport.addEventListener("change", () => {
      if (!compactViewport.matches && drawer.open) {
        drawer.close();
      }
      updateControls();
    });

    reader.setAttribute("data-reader-ready", "");
    updateControls();
  }

  /**
   * 按阅读位置更新页内目录的当前小节。
   * @param {HTMLElement} reader 阅读页布局根节点。
   */
  function enableSectionTracking(reader) {
    const header = document.querySelector(".site-header");
    const toolbar = reader.querySelector(".reader-tools");
    const locations = [...reader.querySelectorAll("[data-toc] a")].map((link) => ({
      link,
      section: document.getElementById(link.hash.slice(1)),
    }));
    if (locations.length === 0) {
      return;
    }

    let pendingFrame = false;
    let currentLink = null;

    /** 在下一帧选取固定顶栏下方最近经过的小节。 */
    function scheduleUpdate() {
      if (pendingFrame) {
        return;
      }
      pendingFrame = true;
      window.requestAnimationFrame(() => {
        pendingFrame = false;
        const obstruction = Math.max(header.getBoundingClientRect().bottom, toolbar.getBoundingClientRect().bottom);
        const readingEdge = obstruction + 32;
        let nextLink = null;
        for (const { link, section } of locations) {
          if (!section || section.getBoundingClientRect().top > readingEdge) {
            break;
          }
          nextLink = link;
        }
        if (currentLink !== nextLink) {
          currentLink?.removeAttribute("aria-current");
          nextLink?.setAttribute("aria-current", "location");
          currentLink = nextLink;
        }
      });
    }

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("hashchange", scheduleUpdate);
    scheduleUpdate();
  }

  /** 为内嵌图解提供适屏和原始画布尺寸两种查看方式。 */
  function enableFigureViewer() {
    const dialog = document.querySelector("[data-figure-dialog]");
    if (typeof dialog?.showModal !== "function") {
      return;
    }

    const figureView = dialog.querySelector("[data-figure-view]");
    const captionView = dialog.querySelector("[data-figure-caption]");
    const sizeButton = dialog.querySelector("[data-figure-size]");
    let activeFigure = null;

    for (const figure of document.querySelectorAll("main figure.diagram")) {
      const diagram = figure.querySelector("svg");
      if (!diagram) {
        continue;
      }

      const tools = document.createElement("div");
      tools.className = "figure-tools";
      const openButton = document.createElement("button");
      openButton.className = "small-button";
      openButton.type = "button";
      openButton.textContent = "放大查看";
      openButton.setAttribute("aria-haspopup", "dialog");
      const caption = figure.querySelector("figcaption")?.textContent.trim()
        || diagram.getAttribute("aria-label") || "";
      openButton.addEventListener("click", () => {
        // 1. 保留正文中的布局高度，移动原图以避免 SVG 内部标识冲突。
        if (activeFigure) {
          return;
        }
        const home = document.createElement("div");
        home.style.height = diagram.getBoundingClientRect().height + "px";
        home.setAttribute("aria-hidden", "true");
        diagram.replaceWith(home);
        activeFigure = { diagram, home };

        // 2. 以 SVG 的 viewBox 宽度提供原始尺寸，默认适应视口。
        const originalWidth = diagram.viewBox.baseVal.width;
        dialog.style.setProperty("--original-figure-width", originalWidth + "px");
        captionView.textContent = caption;
        figureView.prepend(diagram);
        dialog.showModal();
      });
      tools.append(openButton);
      figure.append(tools);
    }

    sizeButton.addEventListener("click", () => {
      const original = dialog.toggleAttribute("data-original-size");
      sizeButton.textContent = original ? "适应窗口" : "原始尺寸";
    });

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        dialog.close();
      }
    });

    dialog.addEventListener("close", () => {
      if (activeFigure) {
        activeFigure.home.replaceWith(activeFigure.diagram);
        activeFigure = null;
      }
      dialog.removeAttribute("data-original-size");
      sizeButton.textContent = "原始尺寸";
    });
  }

  const reader = document.querySelector("[data-reader]");
  if (reader) {
    enableReaderPanels(reader);
    enableSectionTracking(reader);
  }
  enableFigureViewer();
})();
