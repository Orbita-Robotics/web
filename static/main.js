document.addEventListener("DOMContentLoaded", () => {

  /* ========================================================================
     THEME TOGGLE (runs on every page)
     ======================================================================== */
  const themeToggleBtns = document.querySelectorAll("[data-theme-toggle]");

  const applyTheme = (isDark) => {
    document.body.classList.toggle("dark-mode", isDark);
    themeToggleBtns.forEach((button) => {
      button.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
      button.title = isDark ? "Light mode" : "Dark mode";
      if (button.id === "themeToggleBtn") button.textContent = isDark ? "☀" : "☾";
    });
    localStorage.setItem("orbita-theme", isDark ? "dark" : "light");
  };

  const savedTheme = localStorage.getItem("orbita-theme");
  const prefersDarkMode = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const initialDarkMode = savedTheme ? savedTheme === "dark" : prefersDarkMode;
  applyTheme(initialDarkMode);

  themeToggleBtns.forEach((button) => {
    button.addEventListener("click", () => {
      const isDark = !document.body.classList.contains("dark-mode");
      applyTheme(isDark);
    });
  });

  /* ========================================================================
     0. PROFILE PANEL & LOGOUT  (runs on every page)
     ======================================================================== */
  const avatarBtn    = document.getElementById("navAvatarBtn");
  const profilePanel = document.getElementById("profilePanel");
  const logoutBtn    = document.getElementById("logoutBtn");

  if (avatarBtn && profilePanel) {
    avatarBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = profilePanel.classList.toggle("open");
      avatarBtn.setAttribute("aria-expanded", isOpen);
    });

    document.addEventListener("click", (e) => {
      if (!profilePanel.contains(e.target) && e.target !== avatarBtn) {
        profilePanel.classList.remove("open");
        avatarBtn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        profilePanel.classList.remove("open");
        avatarBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      try {
        await fetch("/api/logout", { method: "POST" });
      } catch (_) { /* ignore network errors — redirect anyway */ }
      window.location.href = "/login";
    });
  }

  /* ========================================================================
     1. LOGIN FLOW (Runs only on login.html)
     ======================================================================== */
  const loginForm = document.getElementById("loginForm");
  
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault(); 
      
      const usernameInput = document.getElementById("username").value;
      const passwordInput = document.getElementById("password").value;
      const btn = loginForm.querySelector("button");
      btn.innerText = "Authenticating...";

      try {
        const response = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: usernameInput, password: passwordInput })
        });

        const data = await response.json();

        if (response.ok) {
          window.location.href = data.is_approved ? "/dashboard" : "/pending";
        } else {
          alert(data.error || "Login failed. Please try again.");
          btn.innerText = "Log In";
        }
      } catch (error) {
        console.error("Login Error:", error);
        btn.innerText = "Log In";
      }
    });
  }

  /* ========================================================================
     2. MASTER PROJECT FETCHING & RENDERING ENGINE
     ======================================================================== */
  
  // Global storage cache so the task modal can look up project details safely
  let globalProjectsCache = [];

  // The Fetching Engine (Calls the database and saves the data)
  window.cachedRefreshTrigger = async function() {
    try {
      const response = await fetch('/api/projects');
      if (!response.ok) throw new Error("Database fetch failed.");
      
      globalProjectsCache = await response.json();
      
      // Pass the cached data directly to the renderer
      renderActiveProjects(globalProjectsCache);
    } catch (err) {
      console.error("Cache compilation failure:", err);
    }
  };

  // The Rendering Engine (Paints the data onto the HTML canvas)
  function renderActiveProjects(projects) {
    const canvas = document.getElementById("activeProjectsCanvas");
    if (!canvas) return;
    
    // Clear out old data completely before redrawing
    canvas.innerHTML = ""; 

    if (projects.length === 0) {
      canvas.innerHTML = `<p style="font-size:13px; color:var(--text-3); text-align:center; padding:40px;">No active project paths. Use the console to deploy a new one.</p>`;
      return;
    }

    projects.forEach(project => {
      const cardElement = document.createElement("div");
      cardElement.className = "project-workspace-card";

      // Base card skeleton framework
      cardElement.innerHTML = `
        <div class="project-meta-header">
          <div class="project-title-area">
            <h2>${project.title}</h2>
            <p>${project.description || "No description provided."}</p>
            <div class="project-team-row"></div>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px; align-items:flex-end;">
            <button class="gantt-btn append-task-trigger-btn" data-auth-only data-id="${project.id}" data-title="${project.title}">
              + Manage Tasks
            </button>
            <button class="gantt-btn edit-project-trigger-btn" data-auth-only data-id="${project.id}" style="background:#475569;">
              ✎ Edit Project
            </button>
          </div>
        </div>
        <div class="nested-tasks-box">
          <h4>Project Subtasks Tracker Blueprint</h4>
          <div class="subtasks-list-target"></div>
        </div>
      `;

      // Render Users / Avatars safely from the new database junction schema
      const activeTeamRow = cardElement.querySelector(".project-team-row");
      if (project.project_members && project.project_members.length > 0) {
        const creatorId = String(project.created_by || "");
        const sortedMembers = [...project.project_members].sort((a, b) => {
          if (creatorId && String(a.user_id) === creatorId) return -1;
          if (creatorId && String(b.user_id) === creatorId) return 1;
          return 0;
        });

        sortedMembers.forEach(member => {
          const userObj = member.users;
          const username = userObj ? userObj.username : "User";
          const userInitials = username.substring(0, 2).toUpperCase();
          const isCreator = creatorId && String(member.user_id) === creatorId;

          const avatarBadge = document.createElement("div");
          avatarBadge.className = "badge-avatar";
          avatarBadge.title = isCreator ? `${username} (Creator)` : username;
          avatarBadge.innerText = userInitials;
          avatarBadge.style.backgroundColor = isCreator ? "#d97706" : "#2b6cb0";

          activeTeamRow.appendChild(avatarBadge);
        });
      } else {
        activeTeamRow.innerHTML = `<span style="font-size: 12px; color: var(--text-3);">No operators assigned</span>`;
      }

      // Render Subtasks list
      const subtaskContainer = cardElement.querySelector(".subtasks-list-target");
      if (project.project_tasks && project.project_tasks.length > 0) {
        project.project_tasks.forEach(task => {
          const taskRow = `
            <div class="subtask-item-row">
              <strong>${task.title}</strong>
              <span style="font-size: 11px; color: var(--text-3); font-weight:700;">
                ${task.start_date} → ${task.end_date}
              </span>
            </div>
          `;
          subtaskContainer.insertAdjacentHTML('beforeend', taskRow);
        });
      } else {
        subtaskContainer.innerHTML = `<span style="font-size:12px; color:var(--text-3); font-style:italic;">No tasks generated yet.</span>`;
      }

      // Drop the finished HTML card block onto the screen
      canvas.appendChild(cardElement);
    });
  }

  /* ========================================================================
     3. INITIALIZE AND LOG NEW PROJECT PATHS (Form Submission)
     ======================================================================== */
  const projectForm = document.getElementById("projectForm");
  
  if (projectForm) {
    projectForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      // Collect selected user IDs natively from the workspace checkboxes
      const checkedMembers = Array.from(
        document.querySelectorAll("#projMemberChecklist input:checked")
      ).map(el => el.value);

      const payload = {
        title: document.getElementById("projectTitle").value.trim(),
        description: document.getElementById("projectDescription").value.trim(),
        start_date: document.getElementById("projectStart").value,
        end_date: document.getElementById("projectEnd").value,
        members: checkedMembers
      };

      try {
        const response = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (response.ok) {
          projectForm.reset();
          // Force layout refresh via the global cache trigger
          window.cachedRefreshTrigger(); 
        } else {
          const errData = await response.json();
          console.error("Database rejection response:", errData.error);
          alert("Failed to write project: " + errData.error);
        }
      } catch (err) {
        console.error("Critical project submission disruption caught:", err);
      }
    });
  }

  /* ========================================================================
     4. POPULATE GLOBAL USER CHECKLISTS
     ======================================================================== */
  async function populateUserChecklists() {
    try {
      const response = await fetch('/api/users');
      if (!response.ok) throw new Error("Server network registry error");

      const users = await response.json();
      const projContainer = document.getElementById("projMemberChecklist");
      if (projContainer) projContainer.innerHTML = "";

      users.forEach(user => {
        const isMe = window.CURRENT_USER_ID && String(user.id) === String(window.CURRENT_USER_ID);
        const checkboxHTML = `
          <label class="member-checkbox-row">
            <input type="checkbox" value="${user.id}" ${isMe ? "checked" : ""}>
            <span>${user.username}${isMe ? ' <em style="color:#0ea5e9;font-size:11px;">(You — Creator)</em>' : ""}</span>
          </label>
        `;
        if (projContainer) projContainer.insertAdjacentHTML('beforeend', checkboxHTML);
      });
    } catch (err) {
      console.error("Failed to build team workspace checkboxes:", err);
    }
  }

  /* ========================================================================
     5. MODAL SUBTASK ENGINE MANAGEMENT (Manage & Delete Workspace Tasks)
     ======================================================================== */
  const taskModal = document.getElementById("taskModal");
  const modalTaskForm = document.getElementById("modalTaskForm");
  const modalProjIdInput = document.getElementById("modalProjId");
  const modalSubtitle = document.getElementById("modalSubtitle");
  const modalExistingTasksList = document.getElementById("modalExistingTasksList");
  const taskMemberChecklist = document.getElementById("taskMemberChecklist");

  // A) OPEN MODAL ON BUTTON CLICK
  const activeProjectsCanvas = document.getElementById("activeProjectsCanvas");
  if (activeProjectsCanvas) {
    activeProjectsCanvas.addEventListener("click", async (e) => {
      const triggerBtn = e.target.closest(".append-task-trigger-btn");
      if (triggerBtn) {
        const projectId = triggerBtn.getAttribute("data-id");
        const projectTitle = triggerBtn.getAttribute("data-title");

        if (modalProjIdInput) modalProjIdInput.value = projectId;
        if (modalSubtitle) modalSubtitle.innerText = `Target System Scope: ${projectTitle}`;
        if (modalTaskForm) modalTaskForm.reset();

        await syncModalState(projectId);

        if (taskModal) {
          taskModal.classList.add("is-active");
          taskModal.style.display = "flex";
          taskModal.removeAttribute("aria-hidden");
        }
        return;
      }

      const editBtn = e.target.closest(".edit-project-trigger-btn");
      if (editBtn) {
        const projectId = editBtn.getAttribute("data-id");
        try {
          await openEditProjectModal(projectId);
        } catch (err) {
          console.error("Error opening edit project modal:", err);
        }
      }
    });
  }

  // B) SYNC DATA TO THE MODAL
  async function syncModalState(projectId) {
    // String wrapper guarantees a match regardless of database type
    const project = globalProjectsCache.find(p => String(p.id) === String(projectId));
    if (!project) return;
    
    // 1. Populate the checklist with ONLY users assigned to this project
    if (taskMemberChecklist) {
      taskMemberChecklist.innerHTML = "";
      if (project.project_members && project.project_members.length > 0) {
        project.project_members.forEach(member => {
          const username = member.users ? member.users.username : "Team Member";
          const userId = member.user_id; 
          
          const checkboxRow = `
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
              <input type="checkbox" name="task_operator" value="${userId}">
              <span style="font-size: 13px;">${username}</span>
            </label>
          `;
          taskMemberChecklist.insertAdjacentHTML('beforeend', checkboxRow);
        });
      } else {
        taskMemberChecklist.innerHTML = `<span style="font-size:12px; color:#64748b; padding:4px;">No members allocated to this project path.</span>`;
      }
    }

    // 2. Populate existing tasks with Delete buttons
    if (modalExistingTasksList) {
      modalExistingTasksList.innerHTML = "";
      if (project.project_tasks && project.project_tasks.length > 0) {
        project.project_tasks.forEach(task => {
          const taskItemRow = document.createElement("div");
          taskItemRow.style.cssText = "display:flex; justify-content:space-between; align-items:center; background:#ffffff; border:1px solid #e2e8f0; padding:8px 12px; border-radius:6px;";
          
          taskItemRow.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:2px;">
              <strong style="font-size:13px; color:#1e293b;">${task.title}</strong>
              <span style="font-size:11px; color:#64748b;">${task.start_date} → ${task.end_date}</span>
            </div>
            <button type="button" class="delete-task-action-trigger" data-task-id="${task.id}" style="background:#ef4444; border:none; color:#fff; font-size:11px; font-weight:700; padding:4px 8px; border-radius:4px; cursor:pointer;">
              Delete
            </button>
          `;
          modalExistingTasksList.appendChild(taskItemRow);
        });
      } else {
        modalExistingTasksList.innerHTML = `<span style="font-size:12px; color:#64748b; font-style:italic; padding:4px;">No operational task nodes logged.</span>`;
      }
    }
  }

  // C) HANDLE DELETING TASKS
  if (modalExistingTasksList) {
    modalExistingTasksList.addEventListener("click", async (e) => {
      const deleteBtn = e.target.closest(".delete-task-action-trigger");
      if (!deleteBtn) return;

      const taskId = deleteBtn.getAttribute("data-task-id");
      const parentProjId = modalProjIdInput.value;

      if (confirm("Are you sure you want to detach this subtask node?")) {
        try {
          const response = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
          if (response.ok) {
            await window.cachedRefreshTrigger(); // Re-fetch the database layout
            await syncModalState(parentProjId); // Instantly update the modal UI
          } else {
            alert("Database rejected task termination.");
          }
        } catch (err) {
          console.error("Error executing task removal query:", err);
        }
      }
    });
  }

  // D) HANDLE ADDING NEW TASKS (SUBMITTING THE FORM)
  if (modalTaskForm) {
    modalTaskForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const projectId = modalProjIdInput.value;
      
      // Get all checked user IDs from the dynamic list
      const selectedOperators = Array.from(
        document.querySelectorAll("#taskMemberChecklist input[name='task_operator']:checked")
      ).map(el => el.value);

      const payload = {
        title: document.getElementById("taskTitle").value.trim(),
        start_date: document.getElementById("taskStart").value,
        end_date: document.getElementById("taskEnd").value,
        members: selectedOperators // Send assigned user IDs
      };

      // Change button text to show loading state
      const submitBtn = modalTaskForm.querySelector(".modal-btn-submit");
      const originalText = submitBtn.innerText;
      submitBtn.innerText = "Injecting...";

      try {
        const response = await fetch(`/api/projects/${projectId}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (response.ok) {
          modalTaskForm.reset();
          await window.cachedRefreshTrigger(); // Reload everything on the canvas
          await syncModalState(projectId); // Instantly show the new task inside the modal
        } else {
          const fallback = await response.json();
          alert("Insertion rejected: " + fallback.error);
        }
      } catch (err) {
        console.error("Critical submission crash caught:", err);
      } finally {
        submitBtn.innerText = originalText;
      }
    });
  }

  // E) HANDLE CLOSING THE MODAL (X Button, Cancel Button, Background Click)
  const closeBtn = document.getElementById("closeTaskModal");
  const cancelBtn = document.getElementById("cancelTaskModalBtn");

  // A helper function to close the modal perfectly
  function closeModal() {
    if (taskModal) {
      taskModal.classList.remove("is-active"); // <-- ADD THIS LINE
      taskModal.style.display = "none";
      taskModal.setAttribute("aria-hidden", "true");
    }
  }

  // Bind the buttons
  if (closeBtn) closeBtn.addEventListener("click", closeModal);
  if (cancelBtn) cancelBtn.addEventListener("click", closeModal);

  // Close when clicking the dark background overlay (clicking outside the white card)
  if (taskModal) {
    taskModal.addEventListener("click", (e) => {
      if (e.target === taskModal) {
        closeModal();
      }
    });
  }

  /* ========================================================================
     5F. EDIT PROJECT MODAL ENGINE
     ======================================================================== */
  const editProjectModal = document.getElementById("editProjectModal");
  const editProjectForm  = document.getElementById("editProjectForm");

  async function openEditProjectModal(projectId) {
    const project = globalProjectsCache.find(p => String(p.id) === String(projectId));
    if (!project) return;

    document.getElementById("editProjId").value              = project.id;
    document.getElementById("editProjectTitle").value        = project.title || "";
    document.getElementById("editProjectDescription").value  = project.description || "";
    document.getElementById("editProjectStart").value        = project.start_date || "";
    document.getElementById("editProjectEnd").value          = project.end_date || "";
    if (document.getElementById("editModalSubtitle")) {
      document.getElementById("editModalSubtitle").innerText = `Editing: ${project.title}`;
    }

    const editMemberChecklist = document.getElementById("editMemberChecklist");
    if (editMemberChecklist) {
      editMemberChecklist.innerHTML = '<span style="font-size:12px; color:#64748b;">Loading members...</span>';
      try {
        const res   = await fetch('/api/users');
        const users = await res.json();
        const currentMemberIds = (project.project_members || []).map(m => String(m.user_id));

        const creatorId = String(project.created_by || "");
        editMemberChecklist.innerHTML = "";
        users.forEach(user => {
          const checked = currentMemberIds.includes(String(user.id)) ? "checked" : "";
          const isCreator = creatorId && String(user.id) === creatorId;
          const creatorNote = isCreator
            ? ' <em style="color:#d97706; font-size:11px;">(Creator)</em>' : "";
          const disabledAttr = isCreator ? "disabled" : "";
          editMemberChecklist.insertAdjacentHTML('beforeend', `
            <label class="member-checkbox-row" ${isCreator ? 'style="opacity:0.85;"' : ''}>
              <input type="checkbox" value="${user.id}" ${checked} ${disabledAttr}>
              <span>${user.username}${creatorNote}</span>
            </label>
          `);
        });
      } catch (err) {
        editMemberChecklist.innerHTML = '<span style="color:#ef4444; font-size:12px;">Failed to load users.</span>';
      }
    }

    if (editProjectModal) {
      editProjectModal.classList.add("is-active");
      editProjectModal.style.display = "flex";
      editProjectModal.removeAttribute("aria-hidden");
    }
  }

  function closeEditModal() {
    if (editProjectModal) {
      editProjectModal.classList.remove("is-active");
      editProjectModal.style.display = "none";
      editProjectModal.setAttribute("aria-hidden", "true");
    }
  }

  const closeEditBtn  = document.getElementById("closeEditProjectModal");
  const cancelEditBtn = document.getElementById("cancelEditProjectBtn");
  if (closeEditBtn)  closeEditBtn.addEventListener("click", closeEditModal);
  if (cancelEditBtn) cancelEditBtn.addEventListener("click", closeEditModal);
  if (editProjectModal) {
    editProjectModal.addEventListener("click", (e) => {
      if (e.target === editProjectModal) closeEditModal();
    });
  }

  if (editProjectForm) {
    editProjectForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const projectId = document.getElementById("editProjId").value;
      const checkedMembers = Array.from(
        document.querySelectorAll("#editMemberChecklist input:checked")
      ).map(el => el.value);

      const payload = {
        title:       document.getElementById("editProjectTitle").value.trim(),
        description: document.getElementById("editProjectDescription").value.trim(),
        start_date:  document.getElementById("editProjectStart").value,
        end_date:    document.getElementById("editProjectEnd").value,
        members:     checkedMembers
      };

      const submitBtn = document.getElementById("editProjectSubmitBtn");
      const originalText = submitBtn.innerText;
      submitBtn.innerText = "Saving...";

      try {
        const response = await fetch(`/api/projects/${projectId}`, {
          method:  'PUT',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify(payload)
        });

        if (response.ok) {
          closeEditModal();
          await window.cachedRefreshTrigger();
        } else {
          const err = await response.json();
          alert("Failed to update project: " + err.error);
        }
      } catch (err) {
        console.error("Error updating project:", err);
      } finally {
        submitBtn.innerText = originalText;
      }
    });
  }

  /* ========================================================================
     6. INITIALIZATION HOOKS (Trigger data injection on page load)
     ======================================================================== */
  if (document.getElementById("activeProjectsCanvas")) {
    window.cachedRefreshTrigger();
    if (typeof populateUserChecklists === "function") {
      populateUserChecklists();
    }
  }

});

/* ========================================================================
   7. BOM & MATERIALS ENGINE
   ======================================================================== */
const bomMainCanvas = document.getElementById("bomMainCanvas");

  if (bomMainCanvas) {
  let currentBomsData = [];
  const projectSelector  = document.getElementById("bomProjectSelector");
  const bomListContainer = document.getElementById("bomListContainer");
  const matModal  = document.getElementById("materialModal");
  const matForm   = document.getElementById("materialForm");
  const qtyInput   = document.getElementById("matQty");
  const priceInput = document.getElementById("matPrice");

  // ── Live exchange rate (display only) ──────────────────────────────────────
  async function fetchLiveCurrency() {
    try {
      const res  = await fetch('https://open.er-api.com/v6/latest/USD');
      const data = await res.json();
      document.getElementById("liveExchangeRate").innerText =
        `Live Rate: 1 USD = $${data.rates.MXN.toFixed(2)} MXN`;
    } catch {
      document.getElementById("liveExchangeRate").innerText =
        `Using fallback rate: 1 USD = $17.00 MXN`;
    }
  }

  // ── MXN auto-calculator ────────────────────────────────────────────────────
  function calculateTotals() {
    const total = (parseFloat(qtyInput.value) || 0) * (parseFloat(priceInput.value) || 0);
    document.getElementById("calcTotal").innerText = `$${total.toFixed(2)} MXN`;
  }
  [qtyInput, priceInput].forEach(el => el.addEventListener("input", calculateTotals));

  // ── Modal helpers ──────────────────────────────────────────────────────────
  function openMaterialModal() {
    matModal.classList.add("is-active");
    matModal.style.display = "flex";
  }
  function closeMaterialModal() {
    matModal.classList.remove("is-active");
    matModal.style.display = "none";
    document.getElementById("matEditId").value = "";
  }

  document.getElementById("closeMatModal").addEventListener("click", closeMaterialModal);
  document.getElementById("cancelMatBtn").addEventListener("click", closeMaterialModal);
  matModal.addEventListener("click", e => { if (e.target === matModal) closeMaterialModal(); });

  // ── Open modal for ADD ─────────────────────────────────────────────────────
  function openAddModal(bomId) {
    document.getElementById("matEditId").value  = "";
    document.getElementById("matBomId").value   = bomId;
    matForm.reset();
    document.getElementById("matStatus").value  = "In progress";
    document.getElementById("matModalTitle").innerText  = "Add material";
    document.getElementById("matSubmitBtn").innerText   = "Save material";
    calculateTotals();
    openMaterialModal();
  }

  // ── Open modal for EDIT ────────────────────────────────────────────────────
  function openEditModal(matId) {
    let material = null;
    for (const bom of currentBomsData) {
      material = (bom.bom_materials || []).find(m => String(m.id) === String(matId));
      if (material) break;
    }
    if (!material) return;

    document.getElementById("matEditId").value       = material.id;
    document.getElementById("matBomId").value        = material.bom_id;
    document.getElementById("matName").value         = material.product_name || "";
    document.getElementById("matCategory").value     = material.tag || "";
    document.getElementById("matQty").value          = material.quantity || 1;
    document.getElementById("matPrice").value        = material.unit_price || "";
    document.getElementById("matStatus").value       = material.original_currency || "In progress";
    document.getElementById("matLink").value         = material.supplier_link || "";
    document.getElementById("matQuoteLink").value    = material.quote_link || "";
    document.getElementById("matJustification").value = material.justification || "";
    document.getElementById("matModalTitle").innerText = "Edit material";
    document.getElementById("matSubmitBtn").innerText  = "Save changes";
    calculateTotals();
    openMaterialModal();
  }

  // ── Delegated clicks (add / edit / delete) ─────────────────────────────────
  bomListContainer.addEventListener("click", e => {
    const addBtn = e.target.closest(".add-mat-trigger");
    if (addBtn) { openAddModal(addBtn.getAttribute("data-bom-id")); return; }

    const editBtn = e.target.closest(".edit-mat-btn");
    if (editBtn) { openEditModal(editBtn.getAttribute("data-id")); return; }

    const delBtn = e.target.closest(".del-mat-btn");
    if (delBtn && confirm("Remove this material?")) {
      fetch(`/api/materials/${delBtn.getAttribute("data-id")}`, { method: "DELETE" })
        .then(() => projectSelector.dispatchEvent(new Event("change")));
    }
  });

  // ── Form submit (add & edit) ───────────────────────────────────────────────
  matForm.addEventListener("submit", async e => {
    e.preventDefault();
    const matEditId  = document.getElementById("matEditId").value;
    const bomId      = document.getElementById("matBomId").value;
    const qty        = parseFloat(qtyInput.value)   || 0;
    const unitPrice  = parseFloat(priceInput.value) || 0;

    const payload = {
      product_name:  document.getElementById("matName").value.trim(),
      category:      document.getElementById("matCategory").value.trim() || null,
      quantity:      qty,
      unit_price:    unitPrice,
      mxn_total:     parseFloat((qty * unitPrice).toFixed(4)),
      status:        document.getElementById("matStatus").value,
      supplier_link: document.getElementById("matLink").value.trim()      || null,
      quote_link:    document.getElementById("matQuoteLink").value.trim() || null,
      justification: document.getElementById("matJustification").value.trim() || null,
    };

    const submitBtn = document.getElementById("matSubmitBtn");
    const origText  = submitBtn.innerText;
    submitBtn.innerText  = "Saving...";
    submitBtn.disabled   = true;

    try {
      const url    = matEditId ? `/api/materials/${matEditId}` : `/api/boms/${bomId}/materials`;
      const method = matEditId ? "PUT" : "POST";
      const res    = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(payload)
      });

      if (res.ok) {
        closeMaterialModal();
        projectSelector.dispatchEvent(new Event("change"));
      } else {
        const err = await res.json();
        alert("Error saving material: " + err.error);
      }
    } catch (err) {
      console.error("Material save error:", err);
    } finally {
      submitBtn.innerText = origText;
      submitBtn.disabled  = false;
    }
  });

  // ── Render BOM tables ──────────────────────────────────────────────────────
  function renderBoms(boms) {
    currentBomsData = boms;
    bomListContainer.innerHTML = "";

    const allMaterials = boms.flatMap(bom => bom.bom_materials || []);
    const totalProjectPrice = allMaterials.reduce((sum, mat) => sum + (Number(mat.mxn_total) || 0), 0);

    boms.forEach(bom => {
      let rowsHtml = "";
      const bomTotal = (bom.bom_materials || []).reduce((sum, mat) => sum + (Number(mat.mxn_total) || 0), 0);

      if (bom.bom_materials && bom.bom_materials.length > 0) {
        const sorted = [...bom.bom_materials].sort((a, b) =>
          (a.product_name || "").localeCompare(b.product_name || ""));

        sorted.forEach(mat => {
          const unitFmt  = (mat.unit_price  || 0).toFixed(2);
          const totalFmt = (mat.mxn_total   || 0).toFixed(2);
          const statusVal  = mat.original_currency || "—";
          const statusSlug = statusVal.toLowerCase().replace(/\s+/g, "-");
          const isUrl = mat.supplier_link && mat.supplier_link.startsWith("http");
          const purchaseCell = isUrl
            ? `<a href="${mat.supplier_link}" target="_blank" style="color:#0ea5e9; text-decoration:none;">View ↗</a>`
            : (mat.supplier_link || "—");
          const quoteCell = mat.quote_link
            ? `<a href="${mat.quote_link}" target="_blank" style="color:#0ea5e9; text-decoration:none;">PDF ↗</a>`
            : "—";

          rowsHtml += `
          <tr>
            <td><strong>${mat.product_name || "—"}</strong></td>
            <td style="text-align:center;">${mat.quantity}</td>
            <td>$${unitFmt}</td>
            <td><strong style="color:#16a34a;">$${totalFmt} MXN</strong></td>
            <td>${purchaseCell}</td>
            <td>${quoteCell}</td>
            <td>${mat.tag ? `<span class="tag-badge">${mat.tag}</span>` : "—"}</td>
            <td><span class="status-badge status-${statusSlug}">${statusVal}</span></td>
            <td style="max-width:180px; font-size:11px; color:#64748b;">${mat.justification || "—"}</td>
            <td style="white-space:nowrap;">
              <button class="edit-mat-btn" data-id="${mat.id}" style="background:#475569; border:none; color:#fff; font-size:11px; font-weight:700; padding:4px 10px; border-radius:4px; cursor:pointer; margin-right:4px;">✎ Edit</button>
              <button class="del-mat-btn"  data-id="${mat.id}" style="background:#ef4444; border:none; color:#fff; font-size:11px; font-weight:700; padding:4px 8px;  border-radius:4px; cursor:pointer;">&times;</button>
            </td>
          </tr>`;
        });
      } else {
        rowsHtml = `<tr><td colspan="10" style="text-align:center; padding:24px; color:#64748b; font-style:italic;">No materials added yet. Click "+ Add material" to begin.</td></tr>`;
      }

      bomListContainer.insertAdjacentHTML("beforeend", `
        <div class="bom-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; gap:12px; flex-wrap:wrap;">
            <div>
              <h2 style="margin:0; font-size:18px;">${bom.name}</h2>
              <div style="margin-top:6px; font-size:13px; color:#475569; font-weight:700;">BOM total: <span style="color:#16a34a;">$${bomTotal.toFixed(2)} MXN</span></div>
            </div>
            <button class="add-mat-trigger" data-bom-id="${bom.id}"
              style="background:#0ea5e9; color:#fff; border:none; padding:8px 18px; border-radius:6px; cursor:pointer; font-weight:700;">
              + Add material
            </button>
          </div>
          <div style="overflow-x:auto;">
            <table class="material-table">
              <thead><tr>
                <th>Product</th>
                <th>Qty</th>
                <th>Unit Price (MXN)</th>
                <th>Total Price</th>
                <th>Purchase Link / Supplier</th>
                <th>Quote PDF</th>
                <th>Category</th>
                <th>Status</th>
                <th>Justification</th>
                <th>Actions</th>
              </tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `);
    });

    bomListContainer.insertAdjacentHTML("beforeend", `
      <div class="bom-summary-card" style="display:flex; justify-content:space-between; align-items:center; background:linear-gradient(135deg,#0f172a,#1e293b); color:#fff; padding:18px 20px; border-radius:12px; margin-top:12px; box-shadow:0 10px 20px rgba(15,23,42,0.12);">
        <div>
          <div style="font-size:12px; letter-spacing:0.08em; text-transform:uppercase; opacity:0.75;">Total BOM</div>
          <div style="font-size:30px; font-weight:800; margin-top:4px;">$${totalProjectPrice.toFixed(2)} MXN</div>
        </div>
        <div style="font-size:13px; opacity:0.85; text-align:right;">
          <div>${allMaterials.length} tracked items</div>
          <div style="margin-top:4px;">Across ${boms.length} BOM set${boms.length === 1 ? "" : "s"}</div>
        </div>
      </div>
    `);
  }

  // ── Load BOMs on project change ────────────────────────────────────────────
  projectSelector.addEventListener("change", async e => {
    const projId = e.target.value;
    if (!projId) { bomListContainer.innerHTML = ""; return; }

    bomListContainer.innerHTML = `<p style="text-align:center; padding:40px; color:#64748b;">Loading BOMs...</p>`;

    try {
      const res  = await fetch(`/api/projects/${projId}/boms`);
      const boms = await res.json();

      if (boms.length === 0) {
        const createRes = await fetch(`/api/projects/${projId}/boms`, {
          method:  "POST",
          headers: { "Content-Type": "application/json" },
          body:    JSON.stringify({ name: "Master production BOM" })
        });
        renderBoms([{ ...(await createRes.json()), bom_materials: [] }]);
      } else {
        renderBoms(boms);
      }
    } catch (err) {
      console.error("BOM load error:", err);
      bomListContainer.innerHTML = `<p style="color:#ef4444; text-align:center; padding:20px;">Error loading BOMs.</p>`;
    }
  });

  // ── Init ───────────────────────────────────────────────────────────────────
  async function initBomPage() {
    await fetchLiveCurrency();
    try {
      const res  = await fetch("/api/projects");
      const data = await res.json();
      projectSelector.innerHTML = '<option value="">— Select project to view BOMs —</option>';
      const list = Array.isArray(data) ? data : (data.projects || []);
      if (list.length > 0) {
        list.forEach(p => {
          projectSelector.innerHTML += `<option value="${p.id}">${p.title}</option>`;
        });
      } else {
        projectSelector.innerHTML = '<option value="">No projects found.</option>';
      }
    } catch {
      projectSelector.innerHTML = '<option value="">Error loading projects.</option>';
    }
  }

  initBomPage();
}