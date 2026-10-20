(() => {
  const api = window.amityGreensApi;
  const isOrganizerPage = window.location.pathname.includes("/organizer-pov/");

  if (isOrganizerPage) {
    return;
  }

  const sessionReady = window.location.pathname.includes("/sponsor-pov/") && api
    ? api.requireSession("../landing-page/landing-page.html", "sponsor")
    : Promise.resolve(true);

  const avatarStorageKey = "amityGreensSponsorAvatar";
  const profileStorageKey = "amityGreensSponsorProfile";
  let profileImageUrl = null;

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
    const savedAvatar = profileImageUrl || localStorage.getItem(avatarStorageKey);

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

  const loadProfileImage = async () => {
    if (!api?.getToken() || !await sessionReady) return;
    const previousImageUrl = profileImageUrl;
    profileImageUrl = await api.getProfileImage();
    if (previousImageUrl?.startsWith("blob:")) URL.revokeObjectURL(previousImageUrl);
    applyStoredAvatar();
  };

  loadProfileImage().catch((error) => console.error("Could not load the profile image.", error));

  const avatarInput = document.getElementById("avatar");

  if (avatarInput) {
    avatarInput.addEventListener("change", async (event) => {
      const [file] = event.target.files;
      if (!file) {
        return;
      }

      const previousImageUrl = profileImageUrl;
      try {
        if (!await sessionReady) return;
        await api.uploadProfileImage(file);
        profileImageUrl = await api.getProfileImage();
        if (previousImageUrl?.startsWith("blob:")) URL.revokeObjectURL(previousImageUrl);
        applyStoredAvatar();
        const status = document.getElementById("avatar-status");
        if (status) status.textContent = "Company logo uploaded.";
      } catch (error) {
        const status = document.getElementById("avatar-status");
        if (status) status.textContent = error.message;
        avatarInput.value = "";
      }
    });
  }

  const sponsorScheduleApplication = document.getElementById("sponsor-schedule-application");
  const sponsorAvailabilityList = document.getElementById("sponsor-availability-list");
  const sponsorScheduleStatus = document.getElementById("sponsor-schedule-status");
  const requestedScheduleApplicationId = new URLSearchParams(window.location.search).get("applicationId");
  if (sponsorScheduleApplication && sponsorAvailabilityList && sponsorScheduleStatus) {
    let availableSlots = [];
    const renderSponsorAvailability = () => {
      sponsorAvailabilityList.replaceChildren();
      const selectedApplicationId = sponsorScheduleApplication.value;
      const selectedSlots = availableSlots.filter((slot) =>
        String(slot.application_id) === String(selectedApplicationId)
      );
      if (!selectedApplicationId) {
        sponsorScheduleStatus.textContent = "Choose an approved application to see its meeting availability.";
        return;
      }
      if (!selectedSlots.length) {
        sponsorScheduleStatus.textContent = "There are no open meeting times right now. Please check again later.";
        return;
      }
      sponsorScheduleStatus.textContent = "Choose one of the open times below. The organizer set the location.";

      const groups = new Map();
      selectedSlots.forEach((slot) => {
        const start = new Date(slot.starts_at);
        const dateKey = `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`;
        if (!groups.has(dateKey)) {
          const group = document.createElement("section");
          group.className = "sponsor-availability-day";
          const heading = document.createElement("h3");
          heading.textContent = start.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric"
          });
          const slots = document.createElement("div");
          slots.className = "sponsor-availability-day-slots";
          group.append(heading, slots);
          groups.set(dateKey, slots);
          sponsorAvailabilityList.append(group);
        }

        const card = document.createElement("article");
        card.className = "sponsor-availability-slot";
        const time = document.createElement("time");
        time.dateTime = start.toISOString();
        time.textContent = `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${new Date(slot.ends_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
        const location = document.createElement("p");
        location.textContent = slot.location ? `Location: ${slot.location}` : "Location to be confirmed by the organizer.";
        const bookButton = document.createElement("button");
        bookButton.type = "button";
        bookButton.dataset.availabilityId = slot.id;
        bookButton.textContent = "Confirm this time";
        bookButton.disabled = !sponsorScheduleApplication.value;
        card.append(time, location, bookButton);
        groups.get(dateKey).append(card);
      });
    };

    const loadSponsorAvailability = async () => {
      sponsorScheduleStatus.textContent = "Loading approved applications and organizer availability...";
      sponsorAvailabilityList.replaceChildren();
      try {
        if (!await sessionReady) return;
        const { applications, availability } = await api.request("/calendar/availability");
        sponsorScheduleApplication.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = applications.length
          ? "Choose an approved application"
          : "No approved application yet";
        sponsorScheduleApplication.append(placeholder);
        applications.forEach((application) => {
          const option = document.createElement("option");
          option.value = application.id;
          option.textContent = `${application.company_name} — ${application.category}`;
          sponsorScheduleApplication.append(option);
        });
        const requestedApplication = applications.find((application) =>
          String(application.id) === String(requestedScheduleApplicationId)
        );
        if (requestedApplication) {
          sponsorScheduleApplication.value = String(requestedApplication.id);
        }
        availableSlots = availability;
        if (!applications.length) {
          sponsorScheduleStatus.textContent = "Only approved applications can book a meeting. Your applications will appear here when approved.";
          return;
        }
        renderSponsorAvailability();
      } catch (error) {
        sponsorScheduleStatus.textContent = `Could not load meeting availability: ${error.message}`;
      }
    };

    sponsorScheduleApplication.addEventListener("change", renderSponsorAvailability);
    sponsorAvailabilityList.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-availability-id]");
      if (!button || !sponsorScheduleApplication.value) return;

      const slot = availableSlots.find((candidate) =>
        String(candidate.id) === String(button.dataset.availabilityId)
      );
      if (!slot) return;
      const meetingTime = new Date(slot.starts_at).toLocaleString();
      if (!window.confirm(`Confirm your meeting for ${meetingTime}${slot.location ? ` at ${slot.location}` : ""}?`)) {
        return;
      }

      button.disabled = true;
      sponsorScheduleStatus.textContent = "Booking the selected meeting time...";
      try {
        const result = await api.request(`/calendar/availability/${encodeURIComponent(button.dataset.availabilityId)}/book`, {
          method: "POST",
          body: JSON.stringify({ applicationId: sponsorScheduleApplication.value })
        });
        const confirmation = `${result.message} ${new Date(result.event.startsAt).toLocaleString()}${result.event.location ? ` at ${result.event.location}` : ""}.${result.calendarSyncWarning ? ` ${result.calendarSyncWarning}` : ""}`;
        await loadSponsorAvailability();
        sponsorScheduleStatus.textContent = confirmation;
      } catch (error) {
        sponsorScheduleStatus.textContent = error.message;
        button.disabled = false;
        if (error.message.includes("no longer open") || error.message.includes("overlaps")) {
          await loadSponsorAvailability();
        }
      }
    });

    loadSponsorAvailability();
  }

  if (document.getElementById("profile-account-name")) {
    renderProfileValues();
    loadApiProfile().catch((error) => alert(error.message));
  }

  const applicationHistoryRows = document.getElementById("application-history-rows");
  const applicationHistoryStatus = document.getElementById("application-history-status");
  const applicationHistoryDialog = document.getElementById("application-history-dialog");
  const applicationHistoryDetails = document.getElementById("application-history-details");
  const applicationReportForm = document.getElementById("application-report-form");
  const applicationDecisionHistory = document.getElementById("application-decision-history");
  const applicationHistoryClose = document.getElementById("application-history-close");
  const applicationHistoryExport = document.getElementById("application-history-export");
  const applicationFilePreviewDialog = document.getElementById("application-file-preview-dialog");
  const applicationFilePreviewTitle = document.getElementById("application-file-preview-title");
  const applicationFilePreviewStatus = document.getElementById("application-file-preview-status");
  const applicationFilePreviewImage = document.getElementById("application-file-preview-image");
  const applicationFilePreviewFrame = document.getElementById("application-file-preview-frame");
  const applicationFilePreviewClose = document.getElementById("application-file-preview-close");
  if (applicationHistoryRows && applicationHistoryStatus && applicationHistoryDialog
    && applicationHistoryDetails && applicationReportForm
    && applicationDecisionHistory && applicationHistoryClose && applicationHistoryExport
    && applicationFilePreviewDialog && applicationFilePreviewTitle && applicationFilePreviewStatus
    && applicationFilePreviewImage && applicationFilePreviewFrame && applicationFilePreviewClose) {
    const applicationsById = new Map();
    let previewObjectUrl = null;
    const statusLabels = {
      pending: "Pending",
      approved: "Accepted",
      rejected: "Rejected"
    };
    const formatApplicationDate = (value) => {
      const date = new Date(value);
      return Number.isNaN(date.getTime())
        ? "Not available"
        : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    };
    const formatApplicationBudget = (value) => {
      if (value === null || value === undefined || value === "") return "—";
      const amount = Number(value);
      return Number.isFinite(amount)
        ? new Intl.NumberFormat(undefined, { style: "currency", currency: "PHP" }).format(amount)
        : String(value);
    };
    const createReportField = (label, value, wide = false) => {
      const field = document.createElement("div");
      if (wide) field.className = "application-review-field-wide";
      const fieldLabel = document.createElement("span");
      fieldLabel.className = "application-review-label";
      fieldLabel.textContent = label;
      const fieldValue = document.createElement("span");
      fieldValue.className = "application-review-value";
      fieldValue.textContent = value || "Not provided";
      const term = document.createElement("dt");
      term.append(fieldLabel);
      const description = document.createElement("dd");
      description.append(fieldValue);
      field.append(term, description);
      return field;
    };

    const loadSponsorApplicationHistory = async () => {
      applicationHistoryStatus.textContent = "Loading applications...";
      try {
        if (!await sessionReady) return;
        const pageSize = 100;
        const firstPage = await api.request(`/applications?archive=all&page=1&pageSize=${pageSize}`);
        const applications = [...firstPage.applications];
        for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
          const result = await api.request(`/applications?archive=all&page=${page}&pageSize=${pageSize}`);
          applications.push(...result.applications);
        }

        applicationsById.clear();
        applicationHistoryRows.replaceChildren();
        applications.forEach((application) => {
          applicationsById.set(String(application.id), application);
          const row = document.createElement("tr");
          const values = [
            formatApplicationDate(application.submitted_at),
            formatApplicationBudget(application.proposed_amount),
            application.category || "—",
            statusLabels[application.status] || "Pending"
          ];
          values.forEach((value, index) => {
            const cell = document.createElement("td");
            cell.textContent = value;
            if (index === 3) {
              cell.dataset.status = application.status;
            }
            row.append(cell);
          });

          const actionCell = document.createElement("td");
          const viewButton = document.createElement("button");
          viewButton.type = "button";
          viewButton.className = "application-history-view";
          viewButton.dataset.applicationId = application.id;
          viewButton.textContent = "View";
          viewButton.setAttribute("aria-label", `View ${application.company_name || "sponsorship"} application`);
          actionCell.append(viewButton);
          row.append(actionCell);
          applicationHistoryRows.append(row);
        });

        if (!applications.length) {
          const row = document.createElement("tr");
          const emptyCell = document.createElement("td");
          emptyCell.colSpan = 5;
          emptyCell.className = "application-history-empty";
          emptyCell.textContent = "No applications have been submitted yet.";
          row.append(emptyCell);
          applicationHistoryRows.append(row);
        }
        applicationHistoryStatus.textContent = "";
      } catch (error) {
        applicationHistoryStatus.textContent = `Could not load application history: ${error.message}`;
      }
    };

    applicationHistoryRows.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-application-id]");
      if (!button) return;
      const application = applicationsById.get(String(button.dataset.applicationId));
      if (!application) {
        applicationHistoryStatus.textContent = "Application details are no longer available. Refresh the page and try again.";
        return;
      }

      button.disabled = true;
      applicationHistoryStatus.textContent = "Loading application details...";
      try {
        const { history } = await api.request(`/applications/${encodeURIComponent(application.id)}/history`);
        applicationHistoryDetails.replaceChildren();
        applicationDecisionHistory.replaceChildren();
        applicationHistoryDetails.append(
          createReportField("Company / Sponsor", application.company_name),
          createReportField("Representative", application.representative_name),
          createReportField("Email Address", application.sponsor_email),
          createReportField("Phone Number", application.sponsor_phone),
          createReportField("Sponsorship Category", application.category),
          createReportField("Proposed Amount", formatApplicationBudget(application.proposed_amount)),
          createReportField("Application Status", statusLabels[application.status] || "Pending"),
          createReportField("Date Submitted", formatApplicationDate(application.submitted_at)),
          createReportField("Date Accepted", application.accepted_at
            ? formatApplicationDate(application.accepted_at)
            : "Not accepted"),
          createReportField("Proposal Details", application.details, true)
        );
        if (application.budget_reference) {
          const field = document.createElement("div");
          field.className = "application-review-field-wide";
          const label = document.createElement("span");
          label.className = "application-review-label";
          label.textContent = "Budget / Supporting Document";
          const value = document.createElement("span");
          value.className = "application-review-value";
          if (application.has_budget_outline === true
            || application.has_budget_outline === 1
            || application.has_budget_outline === "1") {
            const filename = document.createElement("span");
            filename.textContent = application.budget_reference;
            const previewButton = document.createElement("button");
            previewButton.type = "button";
            previewButton.className = "application-history-preview";
            previewButton.dataset.applicationId = application.id;
            const extension = application.budget_reference.split(".").pop().toLowerCase();
            const mimeType = (application.budget_outline_mime_type || "").toLowerCase();
            previewButton.textContent = mimeType === "application/pdf" || mimeType.startsWith("image/")
              || ["pdf", "png", "jpg", "jpeg", "webp"].includes(extension)
              ? "View"
              : "Download";
            value.append(filename, previewButton);
          } else {
            value.textContent = application.budget_reference;
          }
          field.append(label, value);
          applicationHistoryDetails.append(field);
        }

        history.forEach((entry) => {
          const item = document.createElement("li");
          const statusText = statusLabels[entry.new_status] || entry.new_status;
          item.textContent = `${statusText} — ${new Date(entry.changed_at).toLocaleString()}${entry.remarks ? `: ${entry.remarks}` : ""}`;
          applicationDecisionHistory.append(item);
        });
        if (!history.length) {
          const item = document.createElement("li");
          item.textContent = "No decision changes recorded.";
          applicationDecisionHistory.append(item);
        }
        applicationHistoryStatus.textContent = "";
        applicationHistoryDialog.showModal();
      } catch (error) {
        applicationHistoryStatus.textContent = `Could not load application details: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });

    const closeFilePreview = () => {
      applicationFilePreviewDialog.close();
      applicationFilePreviewImage.removeAttribute("src");
      applicationFilePreviewFrame.removeAttribute("src");
      applicationFilePreviewImage.hidden = true;
      applicationFilePreviewFrame.hidden = true;
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    };
    applicationFilePreviewClose.addEventListener("click", closeFilePreview);
    applicationFilePreviewDialog.addEventListener("click", (event) => {
      if (event.target === applicationFilePreviewDialog) closeFilePreview();
    });
    applicationFilePreviewDialog.addEventListener("close", () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
      applicationFilePreviewImage.removeAttribute("src");
      applicationFilePreviewFrame.removeAttribute("src");
      applicationFilePreviewImage.hidden = true;
      applicationFilePreviewFrame.hidden = true;
    });

    applicationHistoryDetails.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-application-id]");
      if (!button) return;
      button.disabled = true;
      applicationHistoryStatus.textContent = "Loading submitted file...";
      try {
        const applicationId = button.dataset.applicationId;
        const filePath = `/applications/${encodeURIComponent(applicationId)}/budget-outline`;
        const application = applicationsById.get(String(applicationId));
        applicationFilePreviewTitle.textContent =
          application?.budget_reference || "Supporting document preview";
        applicationFilePreviewStatus.textContent = "";
        applicationFilePreviewImage.hidden = true;
        applicationFilePreviewFrame.hidden = true;

        const file = await api.download(filePath);
        const mimeType = file.type.toLowerCase();
        const extension = (application?.budget_reference || "").split(".").pop().toLowerCase();
        const isPreviewable = mimeType === "application/pdf"
          || mimeType.startsWith("image/")
          || ["pdf", "png", "jpg", "jpeg", "webp"].includes(extension);
        if (isPreviewable) {
          if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
          previewObjectUrl = URL.createObjectURL(file);
          if (mimeType === "application/pdf") {
            applicationFilePreviewFrame.src = previewObjectUrl;
            applicationFilePreviewFrame.hidden = false;
          } else {
            applicationFilePreviewImage.src = previewObjectUrl;
            applicationFilePreviewImage.hidden = false;
          }
          applicationFilePreviewStatus.textContent = "Preview loaded.";
          applicationFilePreviewDialog.showModal();
        } else {
          const downloadUrl = URL.createObjectURL(file);
          const downloadLink = document.createElement("a");
          downloadLink.href = downloadUrl;
          downloadLink.download = application?.budget_reference || "supporting-document";
          document.body.append(downloadLink);
          downloadLink.click();
          downloadLink.remove();
          window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
          applicationHistoryStatus.textContent = "Download started.";
        }
        if (mimeType === "application/pdf" || mimeType.startsWith("image/")) {
          applicationHistoryStatus.textContent = "";
        }
      } catch (error) {
        applicationHistoryStatus.textContent = `Could not load the supporting document: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });

    applicationHistoryClose.addEventListener("click", () => applicationHistoryDialog.close());
    applicationHistoryDialog.addEventListener("click", (event) => {
      if (event.target === applicationHistoryDialog) applicationHistoryDialog.close();
    });
    applicationHistoryExport.addEventListener("click", () => {
      const reportWindow = window.open("", "_blank");
      if (!reportWindow) {
        applicationHistoryStatus.textContent = "Allow pop-ups to export the application form.";
        return;
      }
      const reportStyles = `
        @page { margin: 16mm; }
        html, body { margin: 0; padding: 0; color: #062332; font-family: Arial, Helvetica, sans-serif; }
        .application-report-form { box-sizing: border-box; margin: 18px auto 24px; padding: 24px; border: 1px solid #062332cc; background: antiquewhite; width: 84%; min-height: 300px; border-radius: 24px; }
        .application-review-title { margin: 0 0 18px; color: #062332; font-size: 18px; }
        .application-review-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 24px; margin: 0; }
        .application-review-fields > div { min-width: 0; padding-bottom: 10px; border-bottom: 1px solid #bf8d50; }
        .application-review-fields dt { margin-bottom: 5px; color: #4d7287; font-size: 13px; font-weight: bold; }
        .application-review-fields dd { margin: 0; overflow-wrap: anywhere; color: #062332; line-height: 1.45; white-space: pre-wrap; }
        .application-review-field-wide { grid-column: 1 / -1; }
        .application-report-decisions h3 { margin: 16px 0 8px; font-size: 15px; }
        .application-report-decisions ol { padding-left: 20px; }
        .application-history-preview { display: none; }
        @media print { .application-report-form { width: 100%; min-height: auto; margin: 0; } }
      `;
      reportWindow.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>AMITY GREENS Application Form</title><style>${reportStyles}</style></head><body>${applicationReportForm.outerHTML}</body></html>`);
      reportWindow.document.close();
      reportWindow.requestAnimationFrame(() => {
        reportWindow.focus();
        reportWindow.print();
      });
    });
    loadSponsorApplicationHistory();
  }

  if (document.getElementById("account-name")) {
    populateEditForm();
    loadApiProfile().catch((error) => alert(error.message));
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
    const notificationStatus = document.createElement("p");
    notificationStatus.className = "notification-status";
    notificationStatus.setAttribute("role", "status");
    const notificationList = document.createElement("div");
    notificationList.className = "notification-list";

    notificationPopup.append(notificationTitle, notificationStatus, emptyState, notificationList);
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
    const unreadBadge = document.createElement("span");
    unreadBadge.className = "notification-badge";
    unreadBadge.hidden = true;
    unreadBadge.setAttribute("aria-hidden", "true");
    notificationAnchor.append(unreadBadge);

    let sponsorNotifications = [];
    const renderNotifications = () => {
      notificationList.replaceChildren();
      emptyState.hidden = sponsorNotifications.length > 0;
      let unreadCount = 0;

      sponsorNotifications.forEach((notification) => {
        const item = document.createElement("article");
        item.className = "notification-item";
        if (!notification.read_at) {
          item.classList.add("is-unread");
          unreadCount += 1;
        }

        const title = document.createElement("strong");
        title.textContent = notification.title;
        const message = document.createElement("p");
        message.textContent = notification.message;
        const date = document.createElement("time");
        date.dateTime = new Date(notification.created_at).toISOString();
        date.textContent = new Date(notification.created_at).toLocaleString();
        item.append(title, message, date);
        if (notification.notification_type === "meeting_availability_published"
          && notification.related_application_id) {
          const chooseMeetingTime = document.createElement("a");
          chooseMeetingTime.href = `scheduling-meeting.html?applicationId=${encodeURIComponent(notification.related_application_id)}`;
          chooseMeetingTime.textContent = "Choose a meeting time";
          item.append(chooseMeetingTime);
        }

        if (!notification.read_at) {
          const markRead = document.createElement("button");
          markRead.type = "button";
          markRead.className = "notification-mark-read";
          markRead.textContent = "Mark as read";
          markRead.addEventListener("click", async () => {
            markRead.disabled = true;
            try {
              await api.request(`/notifications/${notification.id}/read`, { method: "PATCH" });
              notification.read_at = new Date().toISOString();
              renderNotifications();
            } catch (error) {
              notificationStatus.textContent = error.message;
              markRead.disabled = false;
            }
          });
          item.append(markRead);
        }
        notificationList.append(item);
      });

      unreadBadge.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
      unreadBadge.hidden = unreadCount === 0;
      notificationBell.setAttribute("aria-label", unreadCount
        ? `Notifications, ${unreadCount} unread`
        : "Notifications");
    };

    const loadSponsorNotifications = async () => {
      if (!api?.getToken()) return;
      try {
        if (!await sessionReady) return;
        const { notifications } = await api.request("/notifications");
        sponsorNotifications = notifications;
        notificationStatus.textContent = "";
        renderNotifications();
      } catch (error) {
        notificationStatus.textContent = `Could not load notifications: ${error.message}`;
      }
    };

    const setNotificationPopupOpen = (isOpen) => {
      notificationPopup.hidden = !isOpen;
      notificationBell.setAttribute("aria-expanded", String(isOpen));
    };

    const toggleNotificationPopup = () => {
      setNotificationPopupOpen(notificationPopup.hidden);
    };

    notificationBell.addEventListener("click", toggleNotificationPopup);
    notificationBell.addEventListener("click", loadSponsorNotifications);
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

    loadSponsorNotifications();
    window.setInterval(loadSponsorNotifications, 60000);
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

  const sponsorshipForm = document.getElementById("sponsorship-application-form");

  if (sponsorshipForm && api) {
    const submissionStatus = document.getElementById("sponsorship-form-status");
    const submissionButton = sponsorshipForm.querySelector('button[type="submit"]');
    sponsorshipForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      submissionButton.disabled = true;
      submissionStatus.textContent = "Submitting your application...";
      try {
        const budgetFile = document.getElementById("budget").files[0];
        if (budgetFile && budgetFile.size > 5 * 1024 * 1024) {
          throw new Error("Budget documents must be no larger than 5 MB.");
        }

        let encodedBudgetFile = null;
        if (budgetFile) {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.addEventListener("load", () => resolve(reader.result));
            reader.addEventListener("error", () => reject(reader.error || new Error("Could not read the selected budget document.")));
            reader.readAsDataURL(budgetFile);
          });
          encodedBudgetFile = String(dataUrl).split(",")[1];
        }

        const { googleFormSync } = await api.request("/applications", {
          method: "POST",
          body: JSON.stringify({
            companyName: document.getElementById("sponsor-name")?.value.trim(),
            representativeFirstName: document.getElementById("first-name")?.value.trim(),
            representativeLastName: document.getElementById("last-name")?.value.trim(),
            contactEmail: document.getElementById("email-address")?.value.trim(),
            phone: document.getElementById("phone")?.value.trim() || null,
            category: document.getElementById("category")?.value,
            details: document.getElementById("details")?.value,
            proposedAmount: document.getElementById("proposed-amount")?.value
              ? Number(document.getElementById("proposed-amount").value)
              : null,
            budgetReference: budgetFile?.name || null,
            budgetFile: budgetFile ? {
              name: budgetFile.name,
              mimeType: budgetFile.type,
              data: encodedBudgetFile
            } : null
          })
        });

        if (googleFormSync?.status === "synced") {
          alert("Sponsorship application submitted and synced to the Google Form.");
        } else if (googleFormSync?.status === "failed") {
          alert(`Application saved, but Google Form sync failed: ${googleFormSync.error}`);
        } else {
          alert("Sponsorship application submitted and saved. Google Form sync is not configured.");
        }
        window.location.href = "frontpage.html";
      } catch (error) {
        submissionStatus.textContent = error.message;
        submissionButton.disabled = false;
      }
    });
  }

  if (!deleteButton || !deleteModal) {
    return;
  }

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

  if (cancelDelete) {
    cancelDelete.addEventListener("click", closeDeleteModal);
  }

  if (confirmDelete) {
    confirmDelete.addEventListener("click", () => {
      closeDeleteModal();
      alert("Account deleted.");
      window.location.href = "../Authentication/sign-in.html";
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !deleteModal.classList.contains("hidden")) {
      closeDeleteModal();
    }
  });
})();
