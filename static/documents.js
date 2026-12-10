document.addEventListener("DOMContentLoaded", () => {
  const formProject = document.getElementById("formProject");
  const documentList = document.getElementById("documentList");
  const documentCount = document.getElementById("documentCount");
  const form = document.getElementById("documentForm");
  const formMessage = document.getElementById("formMessage");
  const hubMessage = document.getElementById("hubMessage");
  const uploadDialog = document.getElementById("uploadDialog");
  const openUploadButton = document.getElementById("openUploadButton");
  const closeUploadButton = document.getElementById("closeUploadButton");
  const cancelUploadButton = document.getElementById("cancelUploadButton");
  const projects = Array.from(formProject.options)
    .filter((option) => option.value)
    .map((option) => ({ id: option.value, title: option.textContent }));
  const projectsById = new Map(projects.map((project) => [project.id, project.title]));
  let documents = [];

  const setMessage = (element, message, isError = false) => {
    element.textContent = message;
    element.classList.toggle("is-error", isError);
  };

  function createDocumentCard(doc) {
    const card = document.createElement("article");
    card.className = "doc-card";

    const header = document.createElement("div");
    header.className = "doc-card-header";
    const title = document.createElement("h3");
    title.textContent = doc.title;
    const type = document.createElement("span");
    type.className = "doc-tag";
    type.textContent = String(doc.type || "resource").replace(/_/g, " ");
    header.append(title, type);

    const metadata = document.createElement("p");
    metadata.className = "doc-meta";
    metadata.textContent = `Added by ${doc.created_by || "Member"}`;

    const actions = document.createElement("div");
    actions.className = "doc-actions";
    if (doc.url) {
      const openLink = document.createElement("a");
      openLink.className = "doc-link";
      openLink.href = doc.url;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer";
      openLink.textContent = doc.filename ? "View / download" : "Open link";
      actions.appendChild(openLink);
    } else {
      const unavailable = document.createElement("span");
      unavailable.className = "doc-unavailable";
      unavailable.textContent = "The original upload is missing from this app.";
      actions.appendChild(unavailable);
    }

    if (doc.can_delete) {
      const deleteButton = document.createElement("button");
      deleteButton.className = "delete-doc-btn";
      deleteButton.type = "button";
      deleteButton.textContent = "Remove";
      deleteButton.addEventListener("click", async () => {
        if (!window.confirm(`Remove "${doc.title}" from the hub?`)) return;
        deleteButton.disabled = true;
        try {
          const response = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, { method: "DELETE" });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Could not remove the resource.");
          await loadDocuments();
        } catch (error) {
          window.alert(error.message);
          deleteButton.disabled = false;
        }
      });
      actions.appendChild(deleteButton);
    }

    card.append(header, metadata, actions);
    return card;
  }

  function createProjectColumn(project, resources, allowAdd = true) {
    const column = document.createElement("section");
    column.className = "project-column";
    column.setAttribute("aria-labelledby", `project-title-${project.id}`);

    const header = document.createElement("div");
    header.className = "project-column-header";
    const heading = document.createElement("div");
    heading.className = "project-heading";
    const title = document.createElement("h2");
    title.id = `project-title-${project.id}`;
    title.textContent = project.title;
    const count = document.createElement("span");
    count.className = "column-count";
    count.textContent = String(resources.length);
    count.setAttribute("aria-label", `${resources.length} documents`);
    heading.append(title, count);
    header.appendChild(heading);

    if (allowAdd) {
      const addButton = document.createElement("button");
      addButton.className = "project-add-btn";
      addButton.type = "button";
      addButton.dataset.addProject = project.id;
      addButton.setAttribute("aria-label", `Add a document to ${project.title}`);
      addButton.textContent = "+ Add";
      header.appendChild(addButton);
    }

    const list = document.createElement("div");
    list.className = "project-doc-list";
    if (resources.length) {
      resources.forEach((doc, index) => {
        const card = createDocumentCard(doc);
        card.style.animationDelay = `${Math.min(index, 8) * 55}ms`;
        list.appendChild(card);
      });
    } else {
      const empty = document.createElement("p");
      empty.className = "column-empty";
      empty.textContent = "No documents yet";
      list.appendChild(empty);
    }

    column.append(header, list);
    return column;
  }

  function renderDocuments() {
    documentList.replaceChildren();
    documentCount.textContent = `${documents.length} ${documents.length === 1 ? "document" : "documents"} across ${projects.length} projects`;

    projects.forEach((project) => {
      const resources = documents.filter((doc) => String(doc.project_id || "") === project.id);
      documentList.appendChild(createProjectColumn(project, resources));
    });

    const unassigned = documents.filter((doc) => !projectsById.has(String(doc.project_id || "")));
    if (unassigned.length) {
      documentList.appendChild(createProjectColumn(
        { id: "unassigned", title: "Unassigned" },
        unassigned,
        false
      ));
    }
  }

  async function loadDocuments() {
    const response = await fetch("/api/documents");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load project documents.");
    documents = result;
    renderDocuments();
  }

  function openUploadDialog(projectId = "") {
    form.reset();
    formProject.value = projectId;
    setMessage(formMessage, "");
    setMessage(hubMessage, "");
    uploadDialog.showModal();
    formProject.focus();
  }

  openUploadButton.addEventListener("click", () => openUploadDialog());
  closeUploadButton.addEventListener("click", () => uploadDialog.close());
  cancelUploadButton.addEventListener("click", () => uploadDialog.close());

  uploadDialog.addEventListener("click", (event) => {
    if (event.target === uploadDialog) uploadDialog.close();
  });

  documentList.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add-project]");
    if (addButton) openUploadDialog(addButton.dataset.addProject);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(formMessage, "");
    const file = document.getElementById("docFile").files[0];
    const url = document.getElementById("docUrl").value.trim();
    if (!file && !url) {
      setMessage(formMessage, "Add an HTTPS link or choose a file.", true);
      return;
    }

    const selectedProject = projectsById.get(formProject.value);
    const body = new FormData();
    body.append("project_id", formProject.value);
    body.append("title", document.getElementById("docTitle").value.trim());
    body.append("type", document.getElementById("docType").value);
    if (file) body.append("file", file);
    else body.append("url", url);

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const response = await fetch("/api/documents", { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not add the resource.");
      form.reset();
      uploadDialog.close();
      setMessage(hubMessage, `Added to ${selectedProject}.`);
      await loadDocuments();
    } catch (error) {
      setMessage(uploadDialog.open ? formMessage : hubMessage, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  loadDocuments().catch((error) => {
    documentCount.textContent = "Unable to load documents";
    setMessage(hubMessage, error.message, true);
  });
});
