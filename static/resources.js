/* ====================================================================
   RESOURCES — Literature Framework
   ==================================================================== */

(() => {
  "use strict";

  /* ── State ── */
  let chart = null;
  let currentProjectId = null;
  let currentPaper = null;        // paper currently shown in the detail modal
  let indexGroups = new Map(); // index string → [paper, …]
  let resizeAttached = false;

  /* ── DOM cache ── */
  const $ = id => document.getElementById(id);
  let el = {};

  document.addEventListener("DOMContentLoaded", () => {
    initializeResourcesPage();
  });

  if (document.readyState !== "loading") {
    initializeResourcesPage();
  }

  function initializeResourcesPage() {
    el = {
      /* page */
      treeCanvas:       $("treeCanvas"),
      treePlaceholder:  $("treePlaceholder"),
      projectSelector:  $("resProjectSelector"),
      addBtn:           $("addArticleBtn"),

      /* detail modal */
      articleModal:     $("articleViewModal"),
      closeArticleView: $("closeArticleView"),
      viewIndex:        $("viewIndex"),
      viewTitle:        $("viewTitle"),
      viewLink:         $("viewLink"),
      viewSummarize:    $("viewSummarize"),
      viewProposal:     $("viewProposal"),
      viewAdvantages:   $("viewAdvantages"),
      viewDisadvantages:$("viewDisadvantages"),
      viewIdea:         $("viewIdea"),
      viewRelation:     $("viewRelation"),
      viewGeneralities: $("viewGeneralities"),
      viewExamples:     $("viewExamples"),
      secSummarize:     $("sec-summarize"),
      secProposal:      $("sec-proposal"),
      secPropsCons:     $("sec-pros-cons"),
      secAdvantages:    $("sec-advantages"),
      secDisadvantages: $("sec-disadvantages"),
      secIdea:          $("sec-idea"),
      secNotesBlock:    $("sec-notes-block"),
      secRelation:      $("sec-relation"),
      secGeneralities:  $("sec-generalities"),
      secExamplesBlock: $("sec-examples-block"),

      /* selection modal */
      selectModal:      $("paperSelectModal"),
      selectModalIndex: $("selectModalIndex"),
      paperSelectList:  $("paperSelectList"),
      closePaperSelect: $("closePaperSelect"),

      /* add form modal */
      addModal:         $("addArticleModal"),
      addForm:          $("addArticleForm"),
      closeAddArticle:  $("closeAddArticle"),
      closeAddArticle2: $("closeAddArticle2"),
      addIndex:         $("addIndex"),
      addTitle:         $("addTitle"),
      addLink:          $("addLink"),
      addSummarize:     $("addSummarize"),
      addProposal:      $("addProposal"),
      addAdvantages:    $("addAdvantages"),
      addDisadvantages: $("addDisadvantages"),
      addIdea:          $("addIdea"),
      addRelation:      $("addRelation"),
      addGeneralities:  $("addGeneralities"),
      addExamples:      $("addExamples"),

      /* edit form modal */
      editModal:         $("editArticleModal"),
      editForm:          $("editArticleForm"),
      editPaperId:       $("editPaperId"),
      closeEditArticle:  $("closeEditArticle"),
      closeEditArticle2: $("closeEditArticle2"),
      editArticleBtn:    $("editArticleBtn"),
      editIndex:         $("editIndex"),
      editTitle:         $("editTitle"),
      editLink:          $("editLink"),
      editSummarize:     $("editSummarize"),
      editProposal:      $("editProposal"),
      editAdvantages:    $("editAdvantages"),
      editDisadvantages: $("editDisadvantages"),
      editIdea:          $("editIdea"),
      editRelation:      $("editRelation"),
      editGeneralities:  $("editGeneralities"),
      editExamples:      $("editExamples"),

      /* delete confirmation modal */
      deleteArticleBtn:   $("deleteArticleBtn"),
      deleteConfirmModal: $("deleteConfirmModal"),
      deleteConfirmTitle: $("deleteConfirmTitle"),
      cancelDeleteBtn:    $("cancelDeleteBtn"),
      confirmDeleteBtn:   $("confirmDeleteBtn"),
      closeDeleteConfirm: $("closeDeleteConfirm"),

      /* tree controls */
      treeControls: $("treeControls"),
      treeHint:     $("treeHint"),
      zoomInBtn:    $("zoomInBtn"),
      zoomOutBtn:   $("zoomOutBtn"),
      resetViewBtn: $("resetViewBtn"),
    };

    if (!el.projectSelector) return; // not on resources page

    setupListeners();
    init();
  }

  /* ────────────────────────────────────────────────────────────
     EVENT LISTENERS
  ──────────────────────────────────────────────────────────── */
  function setupListeners() {
    el.projectSelector.addEventListener("change", e => {
      const id = e.target.value;
      currentProjectId = id || null;
      if (!id) {
        show(el.addBtn, false);
        showPlaceholder("Select a project to map its literature diagram.");
        return;
      }
      el.addBtn.style.display = "inline-flex";
      loadPapers(id);
    });

    el.addBtn?.addEventListener("click", () => openModal(el.addModal));

    el.closeArticleView?.addEventListener("click", () => closeModal(el.articleModal));
    el.closePaperSelect?.addEventListener("click", () => closeModal(el.selectModal));
    el.closeAddArticle?.addEventListener("click",  () => closeModal(el.addModal));
    el.closeAddArticle2?.addEventListener("click", () => closeModal(el.addModal));

    el.editArticleBtn?.addEventListener("click", () => {
      if (currentPaper) {
        closeModal(el.articleModal);
        openEditModal(currentPaper);
      }
    });
    el.closeEditArticle?.addEventListener("click",  () => closeModal(el.editModal));
    el.closeEditArticle2?.addEventListener("click", () => closeModal(el.editModal));

    /* Delete paper flow */
    el.deleteArticleBtn?.addEventListener("click", () => {
      if (currentPaper) {
        setText(el.deleteConfirmTitle, `"${currentPaper.title}"`);
        openModal(el.deleteConfirmModal);
      }
    });
    el.closeDeleteConfirm?.addEventListener("click", () => closeModal(el.deleteConfirmModal));
    el.cancelDeleteBtn?.addEventListener("click",    () => closeModal(el.deleteConfirmModal));
    el.confirmDeleteBtn?.addEventListener("click",   () => {
      if (currentPaper) {
        closeModal(el.deleteConfirmModal);
        closeModal(el.articleModal);
        deletePaper(currentPaper);
      }
    });

    /* Zoom controls */
    el.zoomInBtn?.addEventListener("click",   () => zoomChart(-150));
    el.zoomOutBtn?.addEventListener("click",  () => zoomChart(150));
    el.resetViewBtn?.addEventListener("click", resetChartView);

    /* Close on overlay click */
    [el.articleModal, el.selectModal, el.addModal, el.editModal, el.deleteConfirmModal].forEach(m => {
      m?.addEventListener("click", e => { if (e.target === m) closeModal(m); });
    });

    document.addEventListener("keydown", e => {
      if (e.key === "Escape") closeAllModals();
    });

    el.addForm?.addEventListener("submit", handleAddSubmit);
    el.editForm?.addEventListener("submit", handleEditSubmit);
  }

  /* ────────────────────────────────────────────────────────────
     INITIALIZATION
  ──────────────────────────────────────────────────────────── */
  async function init() {
    if (typeof echarts === "undefined") {
      showPlaceholder("ECharts failed to load. Please refresh the page.");
      return;
    }
    await loadProjects();
  }

  async function loadProjects() {
    try {
      const res = await fetch("/api/projects", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data.projects || []);

      el.projectSelector.innerHTML = "";
      el.projectSelector.disabled = false;

      if (!list.length) {
        el.projectSelector.appendChild(makeOption("", "No projects available"));
        el.projectSelector.disabled = true;
        showPlaceholder("No projects found. Create a project first.");
        return;
      }

      el.projectSelector.appendChild(makeOption("", "— Select a project —"));
      list.forEach(p => el.projectSelector.appendChild(
        makeOption(p.id, p.title || p.name || "Untitled project")
      ));

      showPlaceholder("Select a project to map its literature diagram.");
    } catch (err) {
      console.error("[Resources] loadProjects:", err);
      el.projectSelector.innerHTML = "";
      el.projectSelector.disabled = true;
      el.projectSelector.appendChild(makeOption("", "No projects available"));
      showPlaceholder("Could not load projects. Check the browser console or create a project first.");
    }
  }

  /* ────────────────────────────────────────────────────────────
     PAPER LOADING & NORMALISATION
  ──────────────────────────────────────────────────────────── */
  async function loadPapers(projectId) {
    showPlaceholder("Loading literature…");
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/papers`, {
        headers: { Accept: "application/json" }
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const papers = await res.json();
      if (!Array.isArray(papers)) throw new Error("API did not return an array.");

      const normalized = normalizePapers(papers);
      buildGroups(normalized);
      renderDiagram();
    } catch (err) {
      console.error("[Resources] loadPapers:", err);
      showPlaceholder("Error loading papers. Check the browser console.");
    }
  }

  function normalizePapers(papers) {
    return papers
      .map((p, i) => ({
        ...p,
        index: hasVal(p.index) ? String(p.index).trim() : `unknown-${i + 1}`,
        title: hasVal(p.title)  ? String(p.title).trim()  : "Untitled paper"
      }))
      .sort((a, b) => compareIdx(a.index, b.index));
  }

  /* Group papers that share the same index into one node */
  function buildGroups(papers) {
    indexGroups = new Map();
    papers.forEach(p => {
      if (!indexGroups.has(p.index)) indexGroups.set(p.index, []);
      indexGroups.get(p.index).push(p);
    });
  }

  /* ────────────────────────────────────────────────────────────
     DIAGRAM RENDERING
  ──────────────────────────────────────────────────────────── */
  function renderDiagram() {
    if (!el.treeCanvas || !el.treePlaceholder) return;

    if (indexGroups.size === 0) {
      showPlaceholder("No papers found for this project. Use '+ Add Paper' to begin.");
      return;
    }

    el.treePlaceholder.style.display = "none";
    el.treeCanvas.style.display = "block";

    const hierarchy = buildHierarchy();

    const option = {
      backgroundColor: "transparent",

      tooltip: {
        trigger: "item",
        backgroundColor: "#1e293b",
        borderColor: "#334155",
        borderWidth: 1,
        padding: [10, 14],
        textStyle: {
          color: "#f1f5f9",
          fontFamily: "'Plus Jakarta Sans', sans-serif",
          fontSize: 13
        },
        formatter: params => {
          if (!params.data || params.data.isRoot) return "Literature Map";
          const papers = params.data.papers || [];
          const idx = params.data.paperIndex || "";
          if (!papers.length) return params.name;
          if (papers.length === 1) {
            return `<b style="color:#38bdf8">${esc(idx)}</b><br>${esc(papers[0].title)}`;
          }
          const lines = papers.slice(0, 6).map(p => `· ${esc(p.title)}`).join("<br>");
          const more = papers.length > 6 ? `<br><i style="color:#64748b">…and ${papers.length - 6} more</i>` : "";
          return `<b style="color:#7c3aed">${esc(idx)}</b> <span style="color:#64748b">(${papers.length} papers)</span><br>${lines}${more}`;
        }
      },

      series: [{
        type: "tree",
        data: [hierarchy],

        top: "5%",
        left: "8%",
        bottom: "5%",
        right: "22%",

        orient: "LR",
        roam: true,
        initialTreeDepth: -1,
        expandAndCollapse: false,
        symbol: "circle",
        symbolSize: 10,

        label: {
          show: true,
          position: "right",
          verticalAlign: "middle",
          align: "left",
          distance: 8,
          backgroundColor: "rgba(255,255,255,0.92)",
          borderColor: "#e2e8f0",
          borderWidth: 1,
          borderRadius: 4,
          padding: [3, 8, 3, 8],
          formatter: params => {
            if (params.data?.isRoot) return "{root|Literature Map}";
            const papers = params.data?.papers || [];
            const idx = params.data?.paperIndex || "";
            if (!papers.length) return `{idx|${idx}}`;

            if (papers.length === 1) {
              return `{idx|${idx}}  {t|${clip(papers[0].title, 30)}}`;
            }

            /* Multiple papers — stack titles vertically */
            const lines = papers.slice(0, 5)
              .map(p => `{t|· ${clip(p.title, 32)}}`)
              .join("\n");
            const extra = papers.length > 5
              ? `\n{more|…+${papers.length - 5} more}`
              : "";
            return `{midx|${idx}}\n${lines}${extra}`;
          },
          rich: {
            root: { color: "#2b2b2b", fontWeight: "bold", fontSize: 15 },
            idx:  { color: "#2b2b2b", fontWeight: "bold", fontSize: 12, padding: [0, 4, 0, 0] },
            midx: { color: "#2b2b2b", fontWeight: "bold", fontSize: 12, padding: [0, 4, 0, 0] },
            t:    { color: "#1e293b", fontSize: 12, fontFamily: "'Plus Jakarta Sans', sans-serif", lineHeight: 20 },
            more: { color: "#64748b", fontSize: 11, fontStyle: "italic" }
          }
        },

        lineStyle: { color: "#d9d9d9", width: 1.5, curveness: 0.42 },

        emphasis: {
          focus: "descendant",
          label: { fontWeight: "bold" },
          lineStyle: { color: "#93c5fd", width: 2 }
        },

        animationDuration: 380,
        animationDurationUpdate: 550
      }]
    };

    requestAnimationFrame(() => {
      if (chart) chart.dispose();
      chart = echarts.init(el.treeCanvas);
      chart.setOption(option, true);
      chart.resize();
      attachChartClick();
      attachResize();
      show(el.treeControls, true);
      show(el.treeHint, true);
    });
  }

  /* ── Hierarchy builder ── */
  function buildHierarchy() {
    const root = {
      name: "Literature Map",
      isRoot: true,
      children: [],
      symbolSize: 14,
      itemStyle: { color: "#ffffff", borderColor: "#2b2b2b", borderWidth: 2 }
    };

    const nodeMap = new Map();

    indexGroups.forEach((papers, index) => {
      const multi = papers.length > 1;
      nodeMap.set(index, {
        name: papers.map(p => p.title).join(" / "),
        value: index,
        paperIndex: index,
        papers,
        children: [],
        symbolSize: multi ? 14 : 10,
        itemStyle: {
          color: "#ffffff",
          borderColor: "#2b2b2b",
          borderWidth: 2
        }
      });
    });

    nodeMap.forEach((node, index) => {
      const parentIdx = parentOf(index);
      if (parentIdx && nodeMap.has(parentIdx)) {
        nodeMap.get(parentIdx).children.push(node);
      } else {
        root.children.push(node);
      }
    });

    sortTree(root);
    return root;
  }

  /* ── Utilities for hierarchy ── */
  function parentOf(index) {
    const parts = String(index).trim().split(".").filter(Boolean);
    if (parts.length <= 1) return null;
    parts.pop();
    return parts.join(".");
  }

  function sortTree(node) {
    if (!node.children?.length) return;
    node.children.sort((a, b) => compareIdx(a.paperIndex || "", b.paperIndex || ""));
    node.children.forEach(sortTree);
  }

  function compareIdx(a, b) {
    const ap = String(a).split(".").map(Number);
    const bp = String(b).split(".").map(Number);
    if (ap.some(isNaN) || bp.some(isNaN)) {
      return String(a).localeCompare(String(b), undefined, { numeric: true });
    }
    for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
      const d = (ap[i] ?? -1) - (bp[i] ?? -1);
      if (d !== 0) return d;
    }
    return 0;
  }

  /* ── Chart click handler ── */
  function attachChartClick() {
    if (!chart) return;
    chart.off("click");
    chart.on("click", params => {
      const data = params.data;
      if (!data || data.isRoot) return;

      const papers = data.papers || [];
      if (!papers.length) return;

      if (papers.length === 1) {
        openArticleModal(papers[0]);
      } else {
        openSelectionModal(data.paperIndex, papers);
      }
    });
  }

  function attachResize() {
    if (resizeAttached) return;
    window.addEventListener("resize", () => { if (chart) chart.resize(); });
    resizeAttached = true;
  }

  /* ────────────────────────────────────────────────────────────
     SELECTION MODAL  (for same-index grouped nodes)
  ──────────────────────────────────────────────────────────── */
  function openSelectionModal(index, papers) {
    if (!el.selectModal || !el.paperSelectList) return;

    setText(el.selectModalIndex, index);
    el.paperSelectList.innerHTML = "";

    papers.forEach(paper => {
      const btn = document.createElement("button");
      btn.className = "paper-select-item";
      btn.innerHTML =
        `<span class="paper-select-item-title">${esc(paper.title)}</span>` +
        `<span class="paper-select-item-arrow">›</span>`;
      btn.addEventListener("click", () => {
        closeModal(el.selectModal);
        openArticleModal(paper);
      });
      el.paperSelectList.appendChild(btn);
    });

    openModal(el.selectModal);
  }

  /* ────────────────────────────────────────────────────────────
     ARTICLE DETAIL MODAL
  ──────────────────────────────────────────────────────────── */
  function openArticleModal(paper) {
    if (!paper || !el.articleModal) return;
    currentPaper = paper;

    setText(el.viewIndex, paper.index || "");
    setText(el.viewTitle, paper.title || "Untitled paper");

    /* Link */
    if (el.viewLink) {
      if (hasVal(paper.link)) {
        el.viewLink.href = String(paper.link).trim();
        el.viewLink.style.display = "inline-flex";
      } else {
        el.viewLink.removeAttribute("href");
        el.viewLink.style.display = "none";
      }
    }

    /* Text fields in main container */
    setField(el.secSummarize,   el.viewSummarize,    paper.summarize);
    setField(el.secProposal,    el.viewProposal,      paper.proposal);
    setField(el.secIdea,        el.viewIdea,          paper.idea);

    /* Advantages / Disadvantages */
    const adv = parseList(paper.advantages);
    const dis = parseList(paper.disadvantages);
    setList(el.secAdvantages,   el.viewAdvantages,    adv);
    setList(el.secDisadvantages,el.viewDisadvantages, dis);
    show(el.secPropsCons, adv.length > 0 || dis.length > 0);

    /* Notes container */
    setField(el.secRelation,    el.viewRelation,      paper.relation);
    setField(el.secGeneralities,el.viewGeneralities,  paper.generalities);
    show(el.secNotesBlock, hasVal(paper.relation) || hasVal(paper.generalities));

    /* Examples container */
    const hasEx = hasVal(paper.examples);
    show(el.secExamplesBlock, hasEx);
    if (hasEx) setText(el.viewExamples, paper.examples);

    openModal(el.articleModal);
  }

  /* ────────────────────────────────────────────────────────────
     ADD PAPER FORM
  ──────────────────────────────────────────────────────────── */
  async function handleAddSubmit(e) {
    e.preventDefault();

    if (!currentProjectId) {
      alert("Please select a project first.");
      return;
    }

    const payload = {
      index:         fieldVal(el.addIndex),
      title:         fieldVal(el.addTitle),
      link:          fieldVal(el.addLink)         || null,
      summarize:     fieldVal(el.addSummarize)    || null,
      proposal:      fieldVal(el.addProposal)     || null,
      advantages:    toList(fieldVal(el.addAdvantages)),
      disadvantages: toList(fieldVal(el.addDisadvantages)),
      idea:          fieldVal(el.addIdea)         || null,
      relation:      fieldVal(el.addRelation)     || null,
      generalities:  fieldVal(el.addGeneralities) || null,
      examples:      fieldVal(el.addExamples)     || null
    };

    if (!payload.index || !payload.title) {
      alert("Index and Title are required fields.");
      return;
    }

    const btn = $("submitAddArticle");
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(currentProjectId)}/papers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }

      closeModal(el.addModal);
      el.addForm.reset();
      await loadPapers(currentProjectId);
    } catch (err) {
      console.error("[Resources] save paper:", err);
      alert(schemaMsg(err.message, "save"));
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML =
          `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save Paper`;
      }
    }
  }

  /* ────────────────────────────────────────────────────────────
     EDIT PAPER FORM
  ──────────────────────────────────────────────────────────── */
  function openEditModal(paper) {
    if (!paper || !el.editModal) return;

    el.editPaperId.value        = paper.title || "";   // title is our composite key (no id column)
    el.editIndex.value          = paper.index || "";
    el.editTitle.value          = paper.title || "";
    el.editLink.value           = paper.link  || "";
    el.editSummarize.value      = paper.summarize    || "";
    el.editProposal.value       = paper.proposal     || "";
    el.editAdvantages.value     = fromList(paper.advantages);
    el.editDisadvantages.value  = fromList(paper.disadvantages);
    el.editIdea.value           = paper.idea         || "";
    el.editRelation.value       = paper.relation     || "";
    el.editGeneralities.value   = paper.generalities || "";
    el.editExamples.value       = paper.examples     || "";

    openModal(el.editModal);
  }

  async function handleEditSubmit(e) {
    e.preventDefault();

    const originalTitle = el.editPaperId?.value;
    if (!originalTitle) { alert("Paper identifier missing — cannot save."); return; }
    if (!currentProjectId) { alert("No project selected — cannot save."); return; }

    const payload = {
      original_title: originalTitle,
      index:         fieldVal(el.editIndex),
      title:         fieldVal(el.editTitle),
      link:          fieldVal(el.editLink)         || null,
      summarize:     fieldVal(el.editSummarize)    || null,
      proposal:      fieldVal(el.editProposal)     || null,
      advantages:    toList(fieldVal(el.editAdvantages)),
      disadvantages: toList(fieldVal(el.editDisadvantages)),
      idea:          fieldVal(el.editIdea)         || null,
      relation:      fieldVal(el.editRelation)     || null,
      generalities:  fieldVal(el.editGeneralities) || null,
      examples:      fieldVal(el.editExamples)     || null
    };

    if (!payload.index || !payload.title) {
      alert("Index and Title are required fields.");
      return;
    }

    const btn = $("submitEditArticle");
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(currentProjectId)}/papers`, {
        method:  "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body:    JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }

      closeModal(el.editModal);
      await loadPapers(currentProjectId);
    } catch (err) {
      console.error("[Resources] edit paper:", err);
      alert(schemaMsg(err.message, "save"));
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML =
          `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save Changes`;
      }
    }
  }

  /* ────────────────────────────────────────────────────────────
     MODAL UTILITIES
  ──────────────────────────────────────────────────────────── */
  const allModals = () => [el.articleModal, el.selectModal, el.addModal, el.editModal, el.deleteConfirmModal];

  function openModal(modal) {
    if (!modal) return;
    modal.style.setProperty("display", "flex", "important");
    modal.style.setProperty("opacity", "1", "important");
    modal.style.setProperty("pointer-events", "auto", "important");
    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.style.setProperty("display", "none", "important");
    modal.style.removeProperty("opacity");
    modal.style.removeProperty("pointer-events");
    modal.classList.remove("active");
    modal.setAttribute("aria-hidden", "true");
    /* Unlock scroll only when ALL modals are closed */
    if (allModals().every(m => !m?.classList.contains("active"))) {
      document.body.classList.remove("modal-open");
    }
  }

  function closeAllModals() {
    allModals().forEach(closeModal);
    document.body.classList.remove("modal-open");
  }

  /* ────────────────────────────────────────────────────────────
     DOM HELPERS
  ──────────────────────────────────────────────────────────── */
  function setField(sectionEl, contentEl, value) {
    const visible = hasVal(value);
    show(sectionEl, visible);
    if (contentEl) contentEl.textContent = visible ? String(value).trim() : "";
  }

  function setList(sectionEl, listEl, items) {
    show(sectionEl, items.length > 0);
    if (!listEl) return;
    listEl.innerHTML = "";
    items.forEach(item => {
      const li = document.createElement("li");
      li.textContent = typeof item === "object" ? JSON.stringify(item) : String(item);
      listEl.appendChild(li);
    });
  }

  function show(el, visible) {
    if (el) el.style.display = visible ? "" : "none";
  }

  function setText(el, text) {
    if (el) el.textContent = text == null ? "" : String(text);
  }

  function hasVal(v) {
    if (v == null) return false;
    if (Array.isArray(v)) return v.length > 0;
    return String(v).trim() !== "";
  }

  function fieldVal(el) {
    return el?.value?.trim() ?? "";
  }

  function toList(text) {
    if (!text) return [];
    return text.split("\n").map(s => s.trim()).filter(Boolean);
  }

  function fromList(arr) {
    if (!arr) return "";
    if (typeof arr === "string") {
      try {
        const parsed = JSON.parse(arr);
        arr = Array.isArray(parsed) ? parsed : [arr];
      } catch { return arr; }
    }
    if (!Array.isArray(arr) || !arr.length) return "";
    return arr.map(x => (x == null ? "" : typeof x === "object" ? JSON.stringify(x) : String(x))).join("\n");
  }

  function parseList(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map(normalItem).filter(Boolean);
    if (typeof raw === "string") {
      const t = raw.trim();
      if (!t) return [];
      try {
        const parsed = JSON.parse(t);
        if (Array.isArray(parsed)) return parsed.map(normalItem).filter(Boolean);
      } catch { /* not JSON */ }
      return t.split("\n").map(normalItem).filter(Boolean);
    }
    return [];
  }

  function normalItem(x) {
    if (x == null) return "";
    if (typeof x === "object") return JSON.stringify(x);
    return String(x).trim();
  }

  function makeOption(value, text) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  }

  function clip(str, max) {
    const s = String(str || "");
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ────────────────────────────────────────────────────────────
     DELETE PAPER
  ──────────────────────────────────────────────────────────── */
  async function deletePaper(paper) {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(currentProjectId)}/papers`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ title: paper.title })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      await loadPapers(currentProjectId);
    } catch (err) {
      console.error("[Resources] delete paper:", err);
      alert("Failed to delete: " + err.message);
    }
  }

  /* ────────────────────────────────────────────────────────────
     ZOOM CONTROLS
  ──────────────────────────────────────────────────────────── */
  function zoomChart(deltaY) {
    if (!chart || !el.treeCanvas) return;
    const rect = el.treeCanvas.getBoundingClientRect();
    el.treeCanvas.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY,
      clientX: rect.left + rect.width  / 2,
      clientY: rect.top  + rect.height / 2
    }));
  }

  function resetChartView() {
    if (chart) chart.dispatchAction({ type: "restore" });
  }

  /* ── Schema error helper ── */
  function schemaMsg(msg, action) {
    if (String(msg).includes("double precision") || String(msg).includes("22P02")) {
      return `Cannot ${action}: the 'index' column in your database is typed as a number and cannot store hierarchical indices like "1.1.1".\n\nFix it by running this SQL in your Supabase SQL Editor:\n\nALTER TABLE "Paper_information" ALTER COLUMN "index" TYPE TEXT;`;
    }
    return `Failed to ${action}: ` + msg;
  }

  function showPlaceholder(msg) {
    if (el.treeCanvas) el.treeCanvas.style.display = "none";
    show(el.treeControls, false);
    show(el.treeHint, false);
    if (el.treePlaceholder) {
      el.treePlaceholder.style.display = "block";
      const p = el.treePlaceholder.querySelector("p");
      if (p) p.textContent = msg;
      else el.treePlaceholder.textContent = msg;
    }
  }

})();
