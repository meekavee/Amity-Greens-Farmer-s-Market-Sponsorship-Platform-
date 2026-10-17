(() => {
  const api = window.amityGreensApi;
  const isOrganizerPage = window.location.pathname.includes("/organizer-pov/");

  if (isOrganizerPage) {
    return;
  }

  if (window.location.pathname.includes("/sponsor-pov/") && api) {
    api.requireSession("../landing-page/landing-page.html", "sponsor");
  }

  const avatarStorageKey = "amityGreensSponsorAvatar";
  const profileStorageKey = "amityGreensSponsorProfile";

  const getStoredProfile = () => {
    try {
      return JSON.parse(localStorage.getItem(profileStorageKey) || "{}");
    } catch {
      return {};
    }
  };

  const saveProfileValues = () => {
    const profile = {
      accountName: document.getElementById("account-name")?.value || "",
      email: document.getElementById("email")?.value || "",
      website: document.getElementById("website")?.value || "",
      address: document.getElementById("address")?.value || ""
    };

    localStorage.setItem(profileStorageKey, JSON.stringify(profile));
    return profile;
  };

  const renderProfileValues = () => {
    const profile = getStoredProfile();

    const accountName = document.getElementById("profile-account-name");
    const email = document.getElementById("profile-email");
    const website = document.getElementById("profile-website");
    const address = document.getElementById("profile-address");

    if (accountName) {
      accountName.textContent = profile.accountName || " ";
    }

    if (email) {
      email.textContent = profile.email || " ";
    }

    if (website) {
      website.textContent = profile.website || " ";
    }

    if (address) {
      address.textContent = profile.address || " ";
    }
  };

  const loadApiProfile = async () => {
    if (!api?.getToken()) {
      return;
    }

    const { profile } = await api.request("/profile");
    const values = [
      ["account-name", profile?.company_name || ""],
      ["email", profile?.email || ""],
      ["website", profile?.website || ""],
      ["address", profile?.address || ""]
    ];

    values.forEach(([id, value]) => {
      const field = document.getElementById(id);
      if (field) {
        field.value = value;
      }
    });

    const displayValues = [
      ["profile-account-name", profile?.company_name || " "],
      ["profile-email", profile?.email || " "],
      ["profile-website", profile?.website || " "],
      ["profile-address", profile?.address || " "]
    ];

    displayValues.forEach(([id, value]) => {
      const field = document.getElementById(id);
      if (field) {
        field.textContent = value;
      }
    });
  };

  const populateEditForm = () => {
    const profile = getStoredProfile();

    const fields = [
      ["account-name", profile.accountName || ""],
      ["email", profile.email || ""],
      ["website", profile.website || ""],
      ["address", profile.address || ""]
    ];

    fields.forEach(([id, value]) => {
      const field = document.getElementById(id);
      if (field) {
        field.value = value;
      }
    });
  };

  const applyStoredAvatar = () => {
    const savedAvatar = localStorage.getItem(avatarStorageKey);

    document.querySelectorAll(".avatar").forEach((element) => {
      if (!savedAvatar) {
        element.style.backgroundImage = "";
        element.style.borderRadius = "0";
        return;
      }

      element.style.backgroundImage = `url("${savedAvatar}")`;
      element.style.backgroundSize = "cover";
      element.style.backgroundPosition = "center";
      element.style.backgroundRepeat = "no-repeat";
      element.style.overflow = "hidden";
      element.style.borderRadius = "0";
    });

    document.querySelectorAll(".profile").forEach((element) => {
      if (!savedAvatar) {
        element.style.backgroundImage = "";
        element.style.borderRadius = "50%";
        return;
      }

      element.style.backgroundImage = `url("${savedAvatar}")`;
      element.style.backgroundSize = "cover";
      element.style.backgroundPosition = "center";
      element.style.backgroundRepeat = "no-repeat";
      element.style.overflow = "hidden";
      element.style.borderRadius = "50%";
    });
  };

  const avatarInput = document.getElementById("avatar");

  if (avatarInput) {
    avatarInput.addEventListener("change", (event) => {
      const [file] = event.target.files;

      if (!file) {
        return;
      }

      const reader = new FileReader();

      reader.onload = () => {
        const dataUrl = reader.result;
        localStorage.setItem(avatarStorageKey, dataUrl);
        applyStoredAvatar();
      };

      reader.readAsDataURL(file);
    });
  }

  if (document.getElementById("profile-account-name")) {
    renderProfileValues();
    loadApiProfile().catch((error) => alert(error.message));
  }

  if (document.getElementById("account-name")) {
    populateEditForm();
    loadApiProfile().catch((error) => alert(error.message));
  }

  const historyData = document.querySelector(".history-data");

  if (historyData && api?.getToken()) {
    const loadApplicationHistory = async () => {
      const pageSize = 100;
      const firstPage = await api.request(`/applications?page=1&pageSize=${pageSize}`);
      const applications = [...firstPage.applications];

      for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
        const result = await api.request(`/applications?page=${page}&pageSize=${pageSize}`);
        applications.push(...result.applications);
      }

      const history = applications.filter((application) =>
        application.status === "pending" || application.status === "approved"
      );
      historyData.replaceChildren();

      if (history.length === 0) {
        return;
      }

      const table = document.createElement("table");
      const tableHead = document.createElement("thead");
      const headerRow = document.createElement("tr");
      const dateHeading = document.createElement("th");
      const statusHeading = document.createElement("th");
      const viewHeading = document.createElement("th");
      const tableBody = document.createElement("tbody");
      const applicationDialog = document.createElement("dialog");
      const dialogHeading = document.createElement("h2");
      const sectionHeading = document.createElement("h3");
      const applicationDetails = document.createElement("dl");
      const closeDialogButton = document.createElement("button");
      const exportActions = document.createElement("div");
      const printReportButton = document.createElement("button");
      const exportFileButton = document.createElement("button");
      let activeApplication = null;

      table.className = "history-table";
      dateHeading.scope = "col";
      dateHeading.textContent = "Date of Submission";
      statusHeading.scope = "col";
      statusHeading.textContent = "Status";
      viewHeading.scope = "col";
      viewHeading.textContent = "";
      headerRow.append(dateHeading, statusHeading, viewHeading);
      tableHead.append(headerRow);
      table.append(tableHead, tableBody);

      applicationDialog.className = "history-application-dialog";
      applicationDialog.setAttribute("aria-labelledby", "history-application-dialog-title");
      dialogHeading.id = "history-application-dialog-title";
      dialogHeading.textContent = "REVIEW APPLICATION";
      sectionHeading.className = "history-application-section-title";
      sectionHeading.textContent = "Sponsor Information";
      applicationDetails.className = "history-application-details";
      closeDialogButton.type = "button";
      closeDialogButton.className = "history-dialog-close";
      closeDialogButton.textContent = "×";
      closeDialogButton.setAttribute("aria-label", "Close application");
      closeDialogButton.addEventListener("click", () => applicationDialog.close());
      exportActions.className = "history-dialog-export-actions";
      printReportButton.type = "button";
      printReportButton.className = "history-dialog-export-button";
      printReportButton.textContent = "Print Report";
      exportFileButton.type = "button";
      exportFileButton.className = "history-dialog-export-button";
      exportFileButton.textContent = "Export File";
      exportActions.append(printReportButton, exportFileButton);
      applicationDialog.append(closeDialogButton, dialogHeading, sectionHeading, applicationDetails, exportActions);
      document.body.append(applicationDialog);

      const detailFields = [
        ["company_name", "Company / Sponsor"],
        ["representative_name", "Representative"],
        ["sponsor_email", "Email Address"],
        ["sponsor_phone", "Phone Number"],
        ["category", "Sponsorship Category"],
        ["proposed_amount", "Proposed Amount"],
        ["status", "Application Status"],
        ["submitted_at", "Date Submitted"],
        ["accepted_at", "Date Accepted"],
        ["details", "Proposal Details", true],
        ["budget_reference", "Budget Outline", true]
      ];

      const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
      })[character]);

      const getApplicationReport = () => {
        const reportValue = (field) => {
          let value = activeApplication[field];

          if (field === "proposed_amount") {
            value = value === null ? "Not provided" : `₱${Number(value).toLocaleString()}`;
          } else if (field === "submitted_at" || field === "accepted_at") {
            value = value ? new Date(value).toLocaleDateString() : "Not provided";
          } else if (field === "status") {
            value = value === "approved" ? "Accepted" : "Pending";
          }

          return escapeHtml(value === null || value === undefined || value === "" ? "Not provided" : value);
        };
        const acceptedDateField = activeApplication.status === "approved"
          ? `<div class="field"><span class="field-label small">Date Accepted</span><span class="field-value">${reportValue("accepted_at")}</span></div>`
          : "";

        return `<!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8" />
            <title>AMITY GREENS</title>
            <style>
              html, body {
                margin: 0;
                padding: 0;
                background: #e8e8e8;
                color: #0a3d4d;
                font-family: Arial, Helvetica, sans-serif;
              }
              body {
                display: flex;
                justify-content: center;
                align-items: flex-start;
                padding: 0;
              }
              .page {
                width: 330px;
                min-height: 500px;
                background: #f3efe8;
                border-left: 26px solid #0a3d4d;
                box-sizing: border-box;
                padding: 0;
                margin: 0;
              }
              .content {
                padding: 28px 22px 20px 25px;
              }
              .brand {
                margin: 0;
                font-size: 18px;
                line-height: 1.15;
                font-weight: 700;
                color: #0a3d4d;
                letter-spacing: 0.02em;
              }
              .meta {
                margin: 0;
                font-size: 10px;
                color: #0a3d4d;
                line-height: 1.3;
              }
              .divider {
                border: 0;
                border-top: 2px solid #d9a25f;
                margin: 16px 0 12px 0;
              }
              .field {
                margin: 0;
                overflow-wrap: anywhere;
              }
              .field-label {
                display: block;
                font-size: 13px;
                font-weight: 700;
                color: #0a3d4d;
                margin-bottom: 2px;
              }
              .field-label.small {
                font-size: 7px;
              }
              .field-value {
                display: block;
                font-size: 10px;
                line-height: 1.2;
                color: #0a3d4d;
                white-space: pre-wrap;
              }
              @media print {
                body { background: white; }
                .page {
                  width: 100%;
                  min-height: auto;
                  border-left: 26px solid #0a3d4d;
                }
              }
            </style>
          </head>
          <body>
            <div class="page">
              <div class="content">
                <h1 class="brand">AMITY GREENS</h1>
                <p class="meta">amitygreens.org@gmail.com</p>
                <p class="meta">09XX-XXX-XXXX</p>

                <hr class="divider" />

                <div class="field"><span class="field-value">${reportValue("submitted_at")}</span></div>
                <div class="field"><span class="field-value">${reportValue("company_name")}</span></div>
                <div class="field"><span class="field-value">${reportValue("representative_name")}</span></div>
                <div class="field"><span class="field-value">${reportValue("sponsor_email")}</span></div>
                <div class="field"><span class="field-value">${reportValue("sponsor_phone")}</span></div>

                <div class="field" style="margin-top: 20px;">
                  <span class="field-label small">Sponsorship Category</span>
                  <span class="field-value">${reportValue("category")}</span>
                </div>
                <div class="field" style="margin-top: 10px;">
                  <span class="field-label small">Proposed Budget</span>
                  <span class="field-value">${reportValue("proposed_amount")}</span>
                </div>
                <div class="field" style="margin-top: 10px;">
                  <span class="field-label small">Application Status</span>
                  <span class="field-value">${reportValue("status")}</span>
                </div>
                ${acceptedDateField}
                <div class="field" style="margin-top: 20px;">
                  <span class="field-label small">Proposal Details</span>
                  <span class="field-value">${reportValue("details")}</span>
                </div>
                <div class="field" style="margin-top: 10px;">
                  <span class="field-label small">Budget Outline</span>
                  <span class="field-value">${reportValue("budget_reference")}</span>
                </div>
              </div>
            </div>
          </body>
          </html>`;
      };

      const showApplication = async (applicationId) => {
        const { application } = await api.request(`/applications/${encodeURIComponent(applicationId)}`);
        application.accepted_at = null;

        if (application.status === "approved") {
          const { history: statusHistory } = await api.request(
            `/applications/${encodeURIComponent(applicationId)}/history`
          );
          application.accepted_at = [...statusHistory]
            .reverse()
            .find((entry) => entry.new_status === "approved")?.changed_at || null;
        }

        activeApplication = application;
        applicationDetails.replaceChildren();

        detailFields.forEach(([field, label, isWide]) => {
          if (field === "accepted_at" && application.status !== "approved") {
            return;
          }

          const row = document.createElement("div");
          const term = document.createElement("dt");
          const description = document.createElement("dd");
          let value = application[field];

          if (field === "proposed_amount") {
            value = value === null ? "Not provided" : `₱${Number(value).toLocaleString()}`;
          } else if (field === "submitted_at") {
            value = new Date(value).toLocaleDateString();
          } else if (field === "accepted_at") {
            value = value ? new Date(value).toLocaleDateString() : "Not available";
          } else if (field === "status") {
            value = value === "approved" ? "Accepted" : "Pending";
          }

          if (isWide) {
            row.className = "history-application-field-wide";
          }
          term.textContent = label;
          description.textContent = value === null || value === undefined || value === ""
            ? "Not provided"
            : value;
          row.append(term, description);
          applicationDetails.append(row);
        });

        applicationDialog.showModal();
      };

      printReportButton.addEventListener("click", () => {
        const reportWindow = window.open("", "_blank");

        if (!reportWindow) {
          alert("Allow pop-ups to print the application report.");
          return;
        }

        reportWindow.document.write(getApplicationReport());
        reportWindow.document.close();
        reportWindow.requestAnimationFrame(() => {
          reportWindow.focus();
          reportWindow.print();
        });
      });

      exportFileButton.addEventListener("click", () => {
        const companyName = activeApplication.company_name || activeApplication.representative_name || "sponsor";
        const filename = `${companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sponsor"}-application.html`;
        const downloadUrl = URL.createObjectURL(new Blob([getApplicationReport()], { type: "text/html;charset=utf-8" }));
        const downloadLink = document.createElement("a");

        downloadLink.href = downloadUrl;
        downloadLink.download = filename;
        document.body.append(downloadLink);
        downloadLink.click();
        downloadLink.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      });

      historyData.addEventListener("click", (event) => {
        const viewButton = event.target.closest("[data-view-application]");

        if (viewButton) {
          showApplication(viewButton.dataset.viewApplication)
            .catch((error) => alert(error.message));
        }
      });

      history.forEach((application) => {
        const row = document.createElement("tr");
        const dateCell = document.createElement("td");
        const statusCell = document.createElement("td");
        const viewCell = document.createElement("td");
        const viewButton = document.createElement("button");
        const date = new Date(application.submitted_at);
        const submittedDate = document.createElement("time");

        submittedDate.dateTime = date.toISOString();
        submittedDate.textContent = date.toLocaleDateString();
        dateCell.append(submittedDate);
        statusCell.textContent = application.status === "approved" ? "Accepted" : "Pending";
        statusCell.className = application.status === "approved" ? "history-status-accepted" : "history-status-pending";
        viewButton.type = "button";
        viewButton.className = "history-view-button";
        viewButton.dataset.viewApplication = application.id;
        viewButton.textContent = "View";
        viewCell.append(viewButton);
        row.append(dateCell, statusCell, viewCell);
        tableBody.append(row);
      });

      historyData.append(table);
    };

    loadApplicationHistory().catch((error) => {
      historyData.textContent = `Could not load application history: ${error.message}`;
    });
  }

  applyStoredAvatar();

  const notificationBell = document.querySelector(".notif");

  if (notificationBell) {
    const notificationPopup = document.createElement("section");
    notificationPopup.id = "notification-popup";
    notificationPopup.className = "notification-popup";
    notificationPopup.hidden = true;
    notificationPopup.setAttribute("aria-labelledby", "notification-popup-title");
    notificationPopup.setAttribute("aria-live", "polite");

    const notificationTitle = document.createElement("h2");
    notificationTitle.id = "notification-popup-title";
    notificationTitle.textContent = "Notifications";

    const emptyState = document.createElement("p");
    emptyState.textContent = "You're all caught up. New notifications will appear here.";

    notificationPopup.append(notificationTitle, emptyState);
    const notificationAnchor = document.createElement("div");
    notificationAnchor.className = "notification-anchor";
    notificationBell.parentElement.insertBefore(notificationAnchor, notificationBell);
    notificationAnchor.append(notificationBell, notificationPopup);
    notificationBell.setAttribute("role", "button");
    notificationBell.setAttribute("tabindex", "0");
    notificationBell.setAttribute("aria-label", "Notifications");
    notificationBell.setAttribute("aria-haspopup", "true");
    notificationBell.setAttribute("aria-expanded", "false");
    notificationBell.setAttribute("aria-controls", notificationPopup.id);

    const setNotificationPopupOpen = (isOpen) => {
      notificationPopup.hidden = !isOpen;
      notificationBell.setAttribute("aria-expanded", String(isOpen));
    };

    const toggleNotificationPopup = () => {
      setNotificationPopupOpen(notificationPopup.hidden);
    };

    notificationBell.addEventListener("click", toggleNotificationPopup);
    notificationBell.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleNotificationPopup();
      }
    });

    document.addEventListener("click", (event) => {
      if (!notificationPopup.hidden &&
          !notificationPopup.contains(event.target) &&
          !notificationBell.contains(event.target)) {
        setNotificationPopupOpen(false);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !notificationPopup.hidden) {
        setNotificationPopupOpen(false);
        notificationBell.focus();
      }
    });
  }

  const detailsTextarea = document.getElementById("details");

  if (detailsTextarea) {
    const resizeDetailsTextarea = () => {
      detailsTextarea.style.height = "auto";
      detailsTextarea.style.height = `${detailsTextarea.scrollHeight}px`;
    };

    detailsTextarea.addEventListener("input", resizeDetailsTextarea);
    resizeDetailsTextarea();
  }

  const quartetTrack = document.querySelector(".quartet-track");

  if (quartetTrack) {
    document.querySelector(".quartet-arrow-left")?.addEventListener("click", () => {
      quartetTrack.scrollBy({ left: -quartetTrack.clientWidth * 0.8, behavior: "smooth" });
    });

    document.querySelector(".quartet-arrow-right")?.addEventListener("click", () => {
      quartetTrack.scrollBy({ left: quartetTrack.clientWidth * 0.8, behavior: "smooth" });
    });
  }

  const meetingSchedule = document.querySelector(".schedule");

  if (meetingSchedule && api?.getToken()) {
    const scheduleStatus = document.getElementById("meeting-schedule-status");
    const scheduleOptions = document.getElementById("meeting-schedule-options");
    const locationSelect = document.getElementById("meeting-location");
    const confirmScheduleButton = document.getElementById("confirm-meeting-schedule");
    const applicationId = new URLSearchParams(window.location.search).get("applicationId");

    if (!applicationId) {
      scheduleStatus.textContent = "Open the schedule link sent by the organizer to choose a meeting time.";
    } else {
      api.request(`/applications/${encodeURIComponent(applicationId)}/schedule-options`)
        .then(({ options }) => {
          if (options.some((option) => option.selected_at)) {
            scheduleStatus.textContent = "A meeting time has already been selected for this application.";
            return;
          }

          const availableOptions = options.filter((option) => new Date(option.starts_at) > new Date());
          if (availableOptions.length === 0) {
            scheduleStatus.textContent = "There are no available meeting times. Contact the organizer for new options.";
            return;
          }

          availableOptions.forEach((option) => {
            const label = document.createElement("label");
            const radio = document.createElement("input");
            const start = new Date(option.starts_at);
            const end = new Date(option.ends_at);
            radio.type = "radio";
            radio.name = "meeting-schedule-option";
            radio.value = option.id;
            radio.required = true;
            label.append(
              radio,
              document.createTextNode(` ${start.toLocaleString("en-PH", {
                dateStyle: "full",
                timeStyle: "short",
                timeZone: "Asia/Manila"
              })}–${end.toLocaleTimeString("en-PH", {
                hour: "numeric",
                minute: "2-digit",
                timeZone: "Asia/Manila"
              })} (Philippine time)`)
            );
            scheduleOptions.append(label);
          });

          scheduleOptions.hidden = false;
          scheduleStatus.textContent = "Select one offered time and a location, then confirm your meeting.";
          confirmScheduleButton.disabled = false;
        })
        .catch((error) => {
          scheduleStatus.textContent = error.message;
        });
    }

    confirmScheduleButton.addEventListener("click", async () => {
      const selectedOption = scheduleOptions.querySelector('input[name="meeting-schedule-option"]:checked');
      if (!selectedOption || !locationSelect.value) {
        scheduleStatus.textContent = "Choose an available time and meeting location.";
        return;
      }

      confirmScheduleButton.disabled = true;
      scheduleStatus.textContent = "Confirming your meeting and saving it to the organizer's calendar...";
      try {
        const result = await api.request(`/applications/${encodeURIComponent(applicationId)}/schedule-selection`, {
          method: "POST",
          body: JSON.stringify({
            optionId: selectedOption.value,
            location: locationSelect.value
          })
        });
        scheduleOptions.hidden = true;
        locationSelect.disabled = true;
        scheduleStatus.textContent = result.message;
      } catch (error) {
        scheduleStatus.textContent = error.message;
        confirmScheduleButton.disabled = false;
      }
    });
  }

  document.addEventListener("click", (event) => {
    const redirectTarget = event.target.closest("[data-redirect]");

    if (redirectTarget && redirectTarget.classList.contains("save-edit")) {
      saveProfileValues();

      if (api?.getToken()) {
        event.preventDefault();
        api.request("/profile", {
          method: "PUT",
          body: JSON.stringify({
            companyName: document.getElementById("account-name")?.value || "",
            representativeName: document.getElementById("account-name")?.value || "Sponsor",
            website: document.getElementById("website")?.value || null,
            address: document.getElementById("address")?.value || null
          })
        }).then(() => {
          window.location.href = new URL(redirectTarget.dataset.redirect, window.location.href).href;
        }).catch((error) => alert(error.message));
        return;
      }
    }

    if (!redirectTarget) {
      return;
    }

    const associatedForm = redirectTarget.form;

    if (associatedForm && !associatedForm.checkValidity()) {
      return;
    }

    const destination = redirectTarget.dataset.redirect;

    if (!destination) {
      return;
    }

    event.preventDefault();
    window.location.href = new URL(destination, window.location.href).href;
  });

  const deleteButton = document.getElementById("delete-account");
  const deleteModal = document.getElementById("delete-modal");
  const cancelDelete = document.getElementById("cancel-delete");
  const confirmDelete = document.getElementById("confirm-delete");

  if (deleteButton && deleteModal) {
    const closeDeleteModal = () => {
      deleteModal.classList.add("hidden");
      deleteModal.setAttribute("aria-hidden", "true");
    };

    deleteButton.addEventListener("click", () => {
      deleteModal.classList.remove("hidden");
      deleteModal.setAttribute("aria-hidden", "false");
    });

    deleteModal.addEventListener("click", (event) => {
      if (event.target === deleteModal) {
        closeDeleteModal();
        window.location.href = "../Authentication/sign-in.html";
      }
    });

    cancelDelete?.addEventListener("click", closeDeleteModal);
    confirmDelete?.addEventListener("click", () => {
      closeDeleteModal();
      alert("Account deleted.");
      window.location.href = "../Authentication/sign-in.html";
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !deleteModal.classList.contains("hidden")) {
        closeDeleteModal();
      }
    });
  }

  const sponsorshipForm = document.querySelector(".sponsor-form form");

  if (sponsorshipForm && api) {
    sponsorshipForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      try {
        const budgetFile = document.getElementById("budget")?.files[0];
        if (budgetFile && budgetFile.size > 2 * 1024 * 1024) {
          throw new Error("Budget outline files must be 2 MB or smaller for compatibility with the database packet limit.");
        }

        const budgetFileData = budgetFile
          ? await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1]));
            reader.addEventListener("error", () => reject(new Error("The budget outline file could not be read.")));
            reader.readAsDataURL(budgetFile);
          })
          : null;

        await api.request("/applications", {
          method: "POST",
          body: JSON.stringify({
            representativeName: [
              document.getElementById("first-name")?.value,
              document.getElementById("last-name")?.value
            ].filter((name) => typeof name === "string" && name.trim()).map((name) => name.trim()).join(" "),
            category: document.getElementById("category")?.value,
            details: document.getElementById("details")?.value,
            proposedAmount: document.getElementById("proposed-amount")?.value
              ? Number(document.getElementById("proposed-amount").value)
              : null,
            budgetReference: budgetFile?.name || null,
            budgetFile: budgetFile && { name: budgetFile.name, data: budgetFileData }
          })
        });

        const successToast = document.createElement("div");
        successToast.className = "submission-toast";
        successToast.setAttribute("role", "status");
        successToast.setAttribute("aria-live", "polite");
        successToast.textContent = "Congratulations! You have submitted a form successfully!";
        document.body.append(successToast);
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => successToast.classList.add("is-visible"));
        });
        window.setTimeout(() => {
          window.location.href = "frontpage.html";
        }, 2500);
      } catch (error) {
        alert(error.message);
      }
    });
  }

})();
