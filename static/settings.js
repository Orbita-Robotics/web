document.addEventListener("DOMContentLoaded", () => {
  const usernameForm = document.getElementById("usernameForm");
  const usernameInput = document.getElementById("newUsername");
  const passwordInput = document.getElementById("currentPassword");
  const settingsMessage = document.getElementById("settingsMessage");
  const approvalList = document.getElementById("approvalList");
  const approvalMessage = document.getElementById("approvalMessage");
  const leaderPanel = document.getElementById("leaderPanel");
  const accountStatus = document.getElementById("accountStatus");

  function showMessage(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle("is-error", isError);
  }

  async function getJSON(url, options) {
    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  }

  async function loadApprovals() {
    const users = await getJSON("/api/admin/users");
    const pending = users.filter((user) => !user.is_approved && !user.is_leader);
    approvalList.replaceChildren();

    if (!pending.length) {
      const empty = document.createElement("p");
      empty.className = "approval-empty";
      empty.textContent = "There are no accounts waiting for approval.";
      approvalList.appendChild(empty);
      return;
    }

    pending.forEach((user) => {
      const row = document.createElement("div");
      row.className = "approval-row";
      const name = document.createElement("strong");
      name.textContent = user.username;
      const button = document.createElement("button");
      button.className = "settings-button";
      button.type = "button";
      button.textContent = "Approve";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await getJSON(`/api/admin/users/${encodeURIComponent(user.id)}/approve`, { method: "POST" });
          showMessage(approvalMessage, `${user.username} is approved.`);
          await loadApprovals();
        } catch (error) {
          showMessage(approvalMessage, error.message, true);
          button.disabled = false;
        }
      });
      row.append(name, button);
      approvalList.appendChild(row);
    });
  }

  async function loadAccount() {
    try {
      const account = await getJSON("/api/me");
      usernameInput.value = account.username;
      accountStatus.textContent = account.is_leader
        ? "Leader account"
        : account.is_approved
          ? "Approved"
          : "Waiting for leader approval";
      accountStatus.classList.toggle("status-pending", !account.is_approved);

      if (account.is_leader) {
        leaderPanel.hidden = false;
        await loadApprovals();
      }
    } catch (error) {
      showMessage(settingsMessage, error.message, true);
    }
  }

  usernameForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(settingsMessage, "");
    const submitButton = usernameForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const result = await getJSON("/api/me/username", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: usernameInput.value.trim(),
          current_password: passwordInput.value,
        }),
      });
      passwordInput.value = "";
      showMessage(settingsMessage, result.message);
      window.setTimeout(() => window.location.reload(), 500);
    } catch (error) {
      showMessage(settingsMessage, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  loadAccount();
});
