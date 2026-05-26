document.addEventListener("DOMContentLoaded", () => {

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
      window.location.href = "/";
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
          window.location.href = "/dashboard"; 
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
            <button class="gantt-btn append-task-trigger-btn" data-id="${project.id}" data-title="${project.title}">
              + Manage Tasks
            </button>
            <button class="gantt-btn edit-project-trigger-btn" data-id="${project.id}" style="background:#475569;">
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
        project.project_members.forEach(member => {
          const userObj = member.users;
          const username = userObj ? userObj.username : "User";
          const userInitials = username.substring(0, 2).toUpperCase();

          const avatarBadge = document.createElement("div");
          avatarBadge.className = "badge-avatar";
          avatarBadge.title = username;
          avatarBadge.innerText = userInitials;
          avatarBadge.style.backgroundColor = "#2b6cb0"; 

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
        const checkboxHTML = `
          <label class="member-checkbox-row">
            <input type="checkbox" value="${user.id}">
            <span>${user.username}</span>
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
        await openEditProjectModal(projectId);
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

        editMemberChecklist.innerHTML = "";
        users.forEach(user => {
          const checked = currentMemberIds.includes(String(user.id)) ? "checked" : "";
          editMemberChecklist.insertAdjacentHTML('beforeend', `
            <label class="member-checkbox-row">
              <input type="checkbox" value="${user.id}" ${checked}>
              <span>${user.username}</span>
            </label>
          `);
        });
      } catch (err) {
        editMemberChecklist.innerHTML = '<span style="color:#ef4444; font-size:12px;">Failed to load users.</span>';
      }
    }

    if (editProjectModal) {
      editProjectModal.style.display = "flex";
      editProjectModal.removeAttribute("aria-hidden");
    }
  }

  function closeEditModal() {
    if (editProjectModal) {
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
     7. DASHBOARD GANTT CHART GENERATOR
     ======================================================================== */
  const myGanttCanvas = document.getElementById("myGanttCanvas");

  if (myGanttCanvas) {
    async function loadMyDashboard() {
      try {
        const response = await fetch('/api/my-projects');
        
        if (response.status === 401) {
          myGanttCanvas.innerHTML = `<p>Please log in to view your timeline.</p>`;
          return;
        }

        const myProjects = await response.json();
        myGanttCanvas.innerHTML = ""; // Clear loading text

        if (myProjects.length === 0) {
          myGanttCanvas.innerHTML = `<p style="color: #64748b;">You are not assigned to any projects yet.</p>`;
          return;
        }

        // Generate a Gantt Chart for EACH project the user is in
        myProjects.forEach(project => {
          // 1. Create a wrapper for the project
          const projectWrapper = document.createElement("div");
          projectWrapper.className = "dashboard-gantt-container";
          projectWrapper.innerHTML = `
            <h3 style="margin-top: 0; color: #1e293b;">${project.title}</h3>
            <p style="font-size: 13px; color: #64748b; margin-bottom: 20px;">${project.description}</p>
            <svg id="gantt-${project.id}"></svg>
          `;
          myGanttCanvas.appendChild(projectWrapper);

          // 2. Format the project_tasks into the specific format Frappe Gantt requires
          if (project.project_tasks && project.project_tasks.length > 0) {
            const mappedTasks = project.project_tasks.map(task => ({
              id: task.id,
              name: task.title,
              start: task.start_date,
              end: task.end_date,
              progress: 0, // You can make this dynamic later if you add a progress column!
              custom_class: 'bar-milestone'
            }));

            // 3. Trigger the Frappe Gantt Drawing Engine
            new Gantt(`#gantt-${project.id}`, mappedTasks, {
              header_height: 50,
              column_width: 30,
              step: 24,
              view_modes: ['Quarter Day', 'Half Day', 'Day', 'Week', 'Month'],
              bar_height: 25,
              bar_corner_radius: 4,
              arrow_curve: 5,
              padding: 18,
              view_mode: 'Day' // Default zoom level
            });
          } else {
             // If the project exists but has no tasks yet
             document.getElementById(`gantt-${project.id}`).outerHTML = `
                <div style="padding: 20px; background: #f8fafc; border-radius: 6px; border: 1px dashed #cbd5e1;">
                   <span style="font-size: 12px; color: #64748b;">No tasks mapped for this project yet.</span>
                </div>
             `;
          }
        });

      } catch (err) {
        console.error("Failed to load dashboard Gantt charts:", err);
      }
    }

    // Trigger the load sequence
    loadMyDashboard();
  }

  /* ========================================================================
     8. BOM & MATERIALS ENGINE (Live Currency + Tagging)
     ======================================================================== */
  const bomMainCanvas = document.getElementById("bomMainCanvas");

  if (bomMainCanvas) {
    let currentExchangeRateMXN = 17.00; // Fallback rate
    const projectSelector = document.getElementById("bomProjectSelector");
    const bomListContainer = document.getElementById("bomListContainer");

    // 1. Fetch live currency rates from free public API
    async function fetchLiveCurrency() {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/USD');
        const data = await res.json();
        currentExchangeRateMXN = data.rates.MXN;
        document.getElementById("liveExchangeRate").innerText = `Live Rate: 1 USD = $${currentExchangeRateMXN.toFixed(2)} MXN`;
      } catch (err) {
        console.error("Failed to fetch currency:", err);
        document.getElementById("liveExchangeRate").innerText = `Using fallback rate: 1 USD = $17.00 MXN`;
      }
    }

    // 2. Load Projects into the dropdown
    // 2. Load Projects into the dropdown
    async function initBomPage() {
      await fetchLiveCurrency();
      try {
        // Change from /api/my-projects to /api/projects to pull ALL projects from the DB
        const res = await fetch('/api/projects');
        const data = await res.json();
        
        projectSelector.innerHTML = '<option value="">-- Select Project to View BOMs --</option>';
        
        // Safely extract the array regardless of how the Python backend formats it
        const projectsList = Array.isArray(data) ? data : (data.projects || []);
        
        if (projectsList.length > 0) {
          projectsList.forEach(p => {
            projectSelector.innerHTML += `<option value="${p.id}">${p.title}</option>`;
          });
        } else {
          projectSelector.innerHTML = '<option value="">No projects found in database.</option>';
        }
      } catch (e) { 
        console.error("Error loading projects for BOM", e); 
        projectSelector.innerHTML = '<option value="">Error loading projects.</option>';
      }
    }

    // 3. Render BOMs when a project is selected
    projectSelector.addEventListener("change", async (e) => {
      const projId = e.target.value;
      if (!projId) { bomListContainer.innerHTML = ""; return; }
      
      bomListContainer.innerHTML = `<p style="text-align:center;">Loading BOMs...</p>`;
      
      try {
        // Fetch existing BOMs
        const res = await fetch(`/api/projects/${projId}/boms`);
        const boms = await res.json();
        
        if (boms.length === 0) {
          // Auto-create a default BOM for this project if none exists
          const createRes = await fetch(`/api/projects/${projId}/boms`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ name: "Master Production BOM" })
          });
          const newBom = await createRes.json();
          renderBoms([ { ...newBom, bom_materials: [] } ]);
        } else {
          renderBoms(boms);
        }
      } catch (err) { console.error(err); }
    });

    // 4. Draw the BOM Tables
    function renderBoms(boms) {
      bomListContainer.innerHTML = "";
      boms.forEach(bom => {
        let rowsHtml = "";
        
        // Group materials by tag for easy comparison
        if (bom.bom_materials && bom.bom_materials.length > 0) {
            // Sort by tag alphabetically to group them together
            const sortedMats = bom.bom_materials.sort((a,b) => a.tag.localeCompare(b.tag));
            
            sortedMats.forEach(mat => {
                rowsHtml += `
                <tr>
                    <td><span class="tag-badge">${mat.tag}</span></td>
                    <td><strong>${mat.product_name}</strong></td>
                    <td>${mat.quantity}</td>
                    <td>
                      <div class="price-mxn">$${mat.mxn_total.toFixed(2)} MXN</div>
                      <div class="price-usd">$${mat.usd_total.toFixed(2)} USD</div>
                    </td>
                    <td>${mat.supplier_link ? `<a href="${mat.supplier_link}" target="_blank" style="color:#0ea5e9; text-decoration:none;">View Link ↗</a>` : '-'}</td>
                    <td><button class="del-mat-btn" data-id="${mat.id}" style="color:red; background:none; border:none; cursor:pointer;">&times; Remove</button></td>
                </tr>`;
            });
        } else {
            rowsHtml = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#64748b;">No materials added to this BOM yet.</td></tr>`;
        }

        const bomCard = `
          <div class="bom-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <h2 style="margin:0; font-size:18px;">${bom.name}</h2>
              <button class="add-mat-trigger" data-bom-id="${bom.id}" style="background:#0ea5e9; color:#fff; border:none; padding:8px 16px; border-radius:6px; cursor:pointer; font-weight:bold;">+ Add Material Option</button>
            </div>
            <table class="material-table">
              <thead><tr><th>Comparison Tag</th><th>Product / Supplier</th><th>Qty</th><th>Total Estimated Price</th><th>Link</th><th>Action</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
        bomListContainer.insertAdjacentHTML('beforeend', bomCard);
      });
    }

    // 5. Material Modal & Auto-Calculator
    const matModal = document.getElementById("materialModal");
    const matForm = document.getElementById("materialForm");
    
    // Calculator variables
    const qtyInput = document.getElementById("matQty");
    const currInput = document.getElementById("matCurrency");
    const priceInput = document.getElementById("matPrice");
    let finalMxn = 0; let finalUsd = 0;

    function calculateTotals() {
      const qty = parseFloat(qtyInput.value) || 0;
      const price = parseFloat(priceInput.value) || 0;
      const currency = currInput.value;
      const baseTotal = qty * price;

      if (currency === "USD") {
        finalUsd = baseTotal;
        finalMxn = baseTotal * currentExchangeRateMXN;
      } else {
        finalMxn = baseTotal;
        finalUsd = baseTotal / currentExchangeRateMXN;
      }

      document.getElementById("calcMxn").innerText = `$${finalMxn.toFixed(2)}`;
      document.getElementById("calcUsd").innerText = `$${finalUsd.toFixed(2)}`;
    }

    // Recalculate on any keystroke/change
    [qtyInput, currInput, priceInput].forEach(el => el.addEventListener("input", calculateTotals));

    // Open Modal
    bomListContainer.addEventListener("click", (e) => {
      if (e.target.classList.contains("add-mat-trigger")) {
        document.getElementById("matBomId").value = e.target.getAttribute("data-bom-id");
        matForm.reset();
        calculateTotals();
        matModal.style.display = "flex";
      }
      
      // Delete Material
      if (e.target.classList.contains("del-mat-btn")) {
        if(confirm("Remove this material option?")) {
          fetch(`/api/materials/${e.target.getAttribute("data-id")}`, { method: 'DELETE' })
            .then(() => projectSelector.dispatchEvent(new Event('change'))); // Refresh table
        }
      }
    });

    // Close Modal
    document.getElementById("closeMatModal").addEventListener("click", () => matModal.style.display = "none");

    // Submit Material
    matForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bomId = document.getElementById("matBomId").value;
      
      const payload = {
        tag: document.getElementById("matTag").value.trim(),
        product_name: document.getElementById("matName").value.trim(),
        quantity: parseInt(qtyInput.value),
        original_currency: currInput.value,
        unit_price: parseFloat(priceInput.value),
        mxn_total: finalMxn,
        usd_total: finalUsd,
        supplier_link: document.getElementById("matLink").value.trim()
      };

      await fetch(`/api/boms/${bomId}/materials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      matModal.style.display = "none";
      projectSelector.dispatchEvent(new Event('change')); // Refresh table
    });

    // Fire it up
    initBomPage();
  }