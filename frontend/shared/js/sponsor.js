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
  const avatarChangeButton = document.querySelector(".avatar-change-button");

  if (avatarInput) {
    avatarChangeButton?.addEventListener("click", () => avatarInput.click());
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
        if (status) status.textContent = "";
      } catch (error) {
        const status = document.getElementById("avatar-status");
        if (status) status.textContent = error.message;
        avatarInput.value = "";
      }
    });
  }

  const sponsorApprovedApplications = document.getElementById("sponsor-approved-applications");
  const sponsorAvailabilityList = document.getElementById("sponsor-availability-list");
  const sponsorScheduleStatus = document.getElementById("sponsor-schedule-status");
  const sponsorMeetingConfirmationDialog = document.getElementById("sponsor-meeting-confirmation-dialog");
  const sponsorMeetingConfirmationMessage = document.getElementById("sponsor-meeting-confirmation-message");
  const sponsorMeetingConfirmationBack = document.getElementById("sponsor-meeting-confirmation-back");
  const requestedScheduleApplicationId = new URLSearchParams(window.location.search).get("applicationId");
  const sponsorMeetingLocation = "City Agriculture Office -Pagadian";
  const sponsorMeetingTimes = ["08:00", "09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"];
  if (sponsorMeetingConfirmationDialog && sponsorMeetingConfirmationBack) {
    sponsorMeetingConfirmationBack.addEventListener("click", () => {
      sponsorMeetingConfirmationDialog.close();
    });
  }
  if (sponsorApprovedApplications && sponsorAvailabilityList && sponsorScheduleStatus) {
    let availableSlots = [];
    let approvedApplications = [];
    let selectedScheduleApplicationId = "";
    let selectedAvailabilityId = "";
    let selectedDateKey = "";
    let displayedMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const renderSponsorAvailability = () => {
      sponsorAvailabilityList.replaceChildren();
      const selectedSlots = availableSlots.filter((slot) =>
        !selectedScheduleApplicationId
        || String(slot.application_id) === String(selectedScheduleApplicationId)
      );
      if (!selectedSlots.length) {
        sponsorScheduleStatus.textContent = "There are no open meeting times right now. Please check again later.";
        return;
      }
      sponsorScheduleStatus.textContent = "Choose an available date, then select one meeting time.";

      const getDateKey = (date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const getTimeKey = (date) =>
        `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
      const slotsByDate = new Map();
      selectedSlots.forEach((slot) => {
        const dateKey = getDateKey(new Date(slot.starts_at));
        if (!slotsByDate.has(dateKey)) slotsByDate.set(dateKey, []);
        slotsByDate.get(dateKey).push(slot);
      });
      if (!slotsByDate.has(selectedDateKey)) {
        selectedDateKey = "";
        selectedAvailabilityId = "";
      }

      const calendar = document.createElement("section");
      calendar.className = "sponsor-availability-calendar";
      const toolbar = document.createElement("div");
      toolbar.className = "sponsor-calendar-toolbar";
      const previousMonth = document.createElement("button");
      previousMonth.type = "button";
      previousMonth.dataset.monthOffset = "-1";
      previousMonth.setAttribute("aria-label", "Previous month");
      previousMonth.textContent = "<";
      const monthLabel = document.createElement("h3");
      monthLabel.textContent = displayedMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      const nextMonth = document.createElement("button");
      nextMonth.type = "button";
      nextMonth.dataset.monthOffset = "1";
      nextMonth.setAttribute("aria-label", "Next month");
      nextMonth.textContent = ">";
      toolbar.append(previousMonth, monthLabel, nextMonth);
      const weekdays = document.createElement("div");
      weekdays.className = "sponsor-calendar-weekdays";
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((day) => {
        const weekday = document.createElement("span");
        weekday.textContent = day;
        weekdays.append(weekday);
      });
      const calendarGrid = document.createElement("div");
      calendarGrid.className = "sponsor-calendar-grid";
      for (let blank = 0; blank < displayedMonth.getDay(); blank += 1) {
        calendarGrid.append(document.createElement("span"));
      }
      const daysInMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), day);
        const dateKey = getDateKey(date);
        const dayButton = document.createElement("button");
        dayButton.type = "button";
        dayButton.className = "sponsor-calendar-day";
        dayButton.textContent = String(day);
        dayButton.dataset.dateKey = dateKey;
        dayButton.disabled = !slotsByDate.has(dateKey);
        dayButton.setAttribute("aria-pressed", String(dateKey === selectedDateKey));
        if (slotsByDate.has(dateKey)) dayButton.classList.add("has-availability");
        calendarGrid.append(dayButton);
      }
      calendar.append(toolbar, weekdays, calendarGrid);
      sponsorAvailabilityList.append(calendar);

      const timePanel = document.createElement("section");
      timePanel.className = "sponsor-availability-times";
      const timeHeading = document.createElement("h3");
      const selectedDate = new Date(`${selectedDateKey}T00:00:00`);
      timeHeading.textContent = selectedDateKey && slotsByDate.has(selectedDateKey)
        ? selectedDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
        : "Available times";
      timePanel.append(timeHeading);
      const dailySlots = slotsByDate.get(selectedDateKey) || [];
      if (selectedDateKey && dailySlots.length) {
        const timeOptions = document.createElement("div");
        timeOptions.className = "sponsor-availability-time-options";
        timeOptions.setAttribute("role", "radiogroup");
        timeOptions.setAttribute("aria-label", "Choose one meeting time");
        sponsorMeetingTimes.forEach((timeKey) => {
          const matchingSlots = dailySlots.filter((slot) => getTimeKey(new Date(slot.starts_at)) === timeKey);
          const bookableSlots = matchingSlots.filter((slot) => slot.is_available !== false);
          if (!bookableSlots.length) {
            const label = document.createElement("label");
            label.className = "sponsor-availability-time-option is-unavailable";
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "sponsor-meeting-time";
            radio.disabled = true;
            const [hour, minute] = timeKey.split(":").map(Number);
            const start = new Date(2000, 0, 1, hour, minute);
            const end = new Date(start.getTime() + 60 * 60 * 1000);
            const time = document.createElement("time");
            time.dateTime = timeKey;
            time.textContent = `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
            label.append(radio, time);
            timeOptions.append(label);
            return;
          }

          bookableSlots.forEach((slot) => {
            const label = document.createElement("label");
            label.className = "sponsor-availability-time-option";
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = "sponsor-meeting-time";
            radio.value = slot.id;
            radio.dataset.availabilityId = slot.id;
            radio.checked = String(slot.id) === selectedAvailabilityId;
            const time = document.createElement("time");
            const start = new Date(slot.starts_at);
            time.dateTime = start.toISOString();
            time.textContent = `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${new Date(slot.ends_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
            label.append(radio, time);
            if (!selectedScheduleApplicationId && approvedApplications.length > 1) {
              const application = approvedApplications.find((candidate) =>
                String(candidate.id) === String(slot.application_id)
              );
              if (application) {
                const applicationName = document.createElement("span");
                applicationName.textContent = application.company_name;
                label.append(applicationName);
              }
            }
            timeOptions.append(label);
          });
        });
        timePanel.append(timeOptions);
        const location = document.createElement("p");
        location.className = "sponsor-availability-location";
        location.textContent = `Location: ${sponsorMeetingLocation}`;
        timePanel.append(location);
        const bookButton = document.createElement("button");
        bookButton.type = "button";
        bookButton.dataset.availabilityId = selectedAvailabilityId;
        bookButton.textContent = "Confirm selected time";
        bookButton.disabled = !selectedAvailabilityId;
        timePanel.append(bookButton);
      } else {
        const prompt = document.createElement("p");
        prompt.textContent = "Select a highlighted date to view its available times.";
        timePanel.append(prompt);
      }
      sponsorAvailabilityList.append(timePanel);
    };

    const loadSponsorAvailability = async () => {
      sponsorScheduleStatus.textContent = "Loading approved applications and organizer availability...";
      sponsorAvailabilityList.replaceChildren();
      try {
        if (!await sessionReady) return;
        const { applications, availability } = await api.request("/calendar/availability");
        const requestedApplication = applications.find((application) =>
          String(application.id) === String(requestedScheduleApplicationId)
        );
        approvedApplications = applications;
        selectedScheduleApplicationId = requestedApplication ? String(requestedApplication.id) : "";
        sponsorApprovedApplications.textContent = applications.length
          ? (requestedApplication
            ? `${requestedApplication.company_name} — ${requestedApplication.category}`
            : applications.map((application) => `${application.company_name} — ${application.category}`).join(" | "))
          : "No approved application yet";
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

    sponsorAvailabilityList.addEventListener("click", async (event) => {
      const monthButton = event.target.closest("button[data-month-offset]");
      if (monthButton) {
        displayedMonth.setMonth(displayedMonth.getMonth() + Number(monthButton.dataset.monthOffset));
        renderSponsorAvailability();
        return;
      }
      const dateButton = event.target.closest("button[data-date-key]");
      if (dateButton && !dateButton.disabled) {
        selectedDateKey = dateButton.dataset.dateKey;
        selectedAvailabilityId = "";
        renderSponsorAvailability();
        return;
      }
      const button = event.target.closest("button[data-availability-id]");
      if (!button || button.disabled) return;

      const slot = availableSlots.find((candidate) =>
        String(candidate.id) === String(button.dataset.availabilityId)
      );
      if (!slot) return;
      const meetingTime = new Date(slot.starts_at).toLocaleString();
      if (!await window.amityGreensDialog.confirm(
        `Confirm your meeting for ${meetingTime} at ${sponsorMeetingLocation}?`
      )) {
        return;
      }

      button.disabled = true;
      sponsorScheduleStatus.textContent = "Booking the selected meeting time...";
      try {
        const result = await api.request(`/calendar/availability/${encodeURIComponent(button.dataset.availabilityId)}/book`, {
          method: "POST",
          body: JSON.stringify({ applicationId: slot.application_id })
        });
        const bookedMeetingTime = new Date(result.event.startsAt).toLocaleString(undefined, {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        });
        selectedAvailabilityId = "";
        await loadSponsorAvailability();
        if (sponsorMeetingConfirmationDialog && sponsorMeetingConfirmationMessage) {
          sponsorMeetingConfirmationMessage.textContent =
            `You're all set! You have scheduled a meeting for ${bookedMeetingTime}.`;
          sponsorMeetingConfirmationDialog.showModal();
        } else {
          sponsorScheduleStatus.textContent =
            `You're all set! You have scheduled a meeting for ${bookedMeetingTime}.`;
        }
      } catch (error) {
        sponsorScheduleStatus.textContent = error.message;
        button.disabled = false;
        if (error.message.includes("no longer open") || error.message.includes("overlaps")) {
          await loadSponsorAvailability();
        }
      }
    });
    sponsorAvailabilityList.addEventListener("change", (event) => {
      const radio = event.target.closest("input[name='sponsor-meeting-time']");
      if (!radio) return;
      selectedAvailabilityId = radio.value;
      const confirmButton = sponsorAvailabilityList.querySelector("button[data-availability-id]");
      if (confirmButton) {
        confirmButton.dataset.availabilityId = selectedAvailabilityId;
        confirmButton.disabled = false;
      }
    });
    loadSponsorAvailability();
  }

  if (document.getElementById("profile-account-name")) {
    renderProfileValues();
    loadApiProfile().catch((error) => alert(error.message));
  }

  const meetingList = document.getElementById("meeting-list");
  const meetingStatus = document.getElementById("meeting-status");
  if (meetingList && meetingStatus) {
    const loadSponsorMeetings = async () => {
      meetingStatus.textContent = "Loading meetings...";
      try {
        if (!await sessionReady) return;
        const { meetings } = await api.request("/calendar/meetings");
        meetingList.replaceChildren();
        if (!meetings.length) {
          meetingStatus.textContent = "No meetings scheduled.";
          return;
        }
        meetingStatus.textContent = "";
        meetings.forEach((meeting) => {
          const meetingCard = document.createElement("article");
          meetingCard.className = "meeting-card";
          const meetingDateTime = document.createElement("p");
          meetingDateTime.className = "meeting-date-time";
          meetingDateTime.textContent = `${new Date(meeting.starts_at).toLocaleDateString(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric"
          })} – ${new Date(meeting.starts_at).toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit"
          })}–${new Date(meeting.ends_at).toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit"
          })}`;
          const meetingLocation = document.createElement("p");
          meetingLocation.className = "meeting-location";
          meetingLocation.textContent = meeting.location || "";
          meetingCard.append(meetingDateTime);
          if (meeting.location) meetingCard.append(meetingLocation);
          meetingList.append(meetingCard);
        });
      } catch (error) {
        meetingStatus.textContent = `Could not load meetings: ${error.message}`;
      }
    };
    loadSponsorMeetings();
  }

  const applicationHistoryRows = document.getElementById("application-history-rows");
  const applicationHistoryStatus = document.getElementById("application-history-status");
  const applicationHistoryDialog = document.getElementById("application-history-dialog");
  const applicationHistoryDetails = document.getElementById("application-history-details");
  const applicationReportForm = document.getElementById("application-report-form");
  const applicationHistoryClose = document.getElementById("application-history-close");
  const applicationHistoryExport = document.getElementById("application-history-export");
  if (applicationHistoryRows && applicationHistoryStatus && applicationHistoryDialog
    && applicationHistoryDetails && applicationReportForm
    && applicationHistoryClose && applicationHistoryExport) {
    const applicationsById = new Map();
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
        applicationHistoryDetails.replaceChildren();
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
          const filename = document.createElement("span");
          filename.textContent = application.budget_reference;
          const fileButton = document.createElement("button");
          fileButton.type = "button";
          fileButton.className = "application-history-preview";
          fileButton.dataset.applicationId = application.id;
          const extension = application.budget_reference.split(".").pop().toLowerCase();
          const mimeType = (application.budget_outline_mime_type || "").toLowerCase();
          fileButton.textContent = mimeType === "application/pdf" || mimeType.startsWith("image/")
            || ["pdf", "png", "jpg", "jpeg", "webp"].includes(extension)
            ? "Preview"
            : "Download";
          value.append(filename, document.createTextNode(" "), fileButton);
          field.append(label, value);
          applicationHistoryDetails.append(field);
        }

        applicationHistoryStatus.textContent = "";
        applicationHistoryDialog.showModal();
      } catch (error) {
        applicationHistoryStatus.textContent = `Could not load application details: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });

    applicationHistoryDetails.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-application-id]");
      if (!button) return;
      button.disabled = true;
      applicationHistoryStatus.textContent = "Loading supporting document...";
      let previewWindow = null;
      try {
        const applicationId = button.dataset.applicationId;
        const filePath = `/applications/${encodeURIComponent(applicationId)}/budget-outline`;
        const application = applicationsById.get(String(applicationId));
        const extension = (application?.budget_reference || "").split(".").pop().toLowerCase();
        const storedMimeType = (application?.budget_outline_mime_type || "").toLowerCase();
        const canPreview = storedMimeType === "application/pdf"
          || storedMimeType.startsWith("image/")
          || ["pdf", "png", "jpg", "jpeg", "webp"].includes(extension);
        previewWindow = canPreview ? window.open("about:blank", "_blank") : null;
        if (canPreview && !previewWindow) {
          applicationHistoryStatus.textContent = "Allow pop-ups to preview this file.";
          return;
        }

        const file = await api.download(filePath);
        const mimeType = file.type.toLowerCase();
        const isPdf = mimeType === "application/pdf" || extension === "pdf";
        const isImage = mimeType.startsWith("image/")
          || ["png", "jpg", "jpeg", "webp"].includes(extension);
        if (previewWindow && (isPdf || isImage)) {
          const previewMimeType = isPdf
            ? "application/pdf"
            : mimeType.startsWith("image/")
              ? mimeType
              : ({ jpg: "image/jpeg", jpeg: "image/jpeg" }[extension] || `image/${extension}`);
          const previewObjectUrl = URL.createObjectURL(new Blob([file], { type: previewMimeType }));
          previewWindow.location.replace(previewObjectUrl);
          const cleanupTimer = window.setInterval(() => {
            if (previewWindow.closed) {
              window.clearInterval(cleanupTimer);
              URL.revokeObjectURL(previewObjectUrl);
            }
          }, 1000);
          applicationHistoryStatus.textContent = "";
        } else {
          previewWindow?.close();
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
      } catch (error) {
        previewWindow?.close();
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

    const notificationHeader = document.createElement("div");
    notificationHeader.className = "notification-header";
    const markAllRead = document.createElement("button");
    markAllRead.type = "button";
    markAllRead.className = "notification-mark-all-read";
    markAllRead.textContent = "Mark All as Read";
    notificationHeader.append(notificationTitle, markAllRead);

    const emptyState = document.createElement("p");
    emptyState.textContent = "You're all caught up. New notifications will appear here.";
    const notificationStatus = document.createElement("p");
    notificationStatus.className = "notification-status";
    notificationStatus.setAttribute("role", "status");
    const notificationList = document.createElement("div");
    notificationList.className = "notification-list";

    notificationPopup.append(notificationHeader, notificationStatus, emptyState, notificationList);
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
      markAllRead.disabled = unreadCount === 0;
      notificationBell.setAttribute("aria-label", unreadCount
        ? `Notifications, ${unreadCount} unread`
        : "Notifications");
    };

    markAllRead.addEventListener("click", async () => {
      markAllRead.disabled = true;
      notificationStatus.textContent = "";
      try {
        for (const notification of sponsorNotifications.filter((item) => !item.read_at)) {
          await api.request(`/notifications/${notification.id}/read`, { method: "PATCH" });
          notification.read_at = new Date().toISOString();
        }
        renderNotifications();
      } catch (error) {
        renderNotifications();
        notificationStatus.textContent = `Could not mark all notifications as read: ${error.message}`;
      }
    });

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

        await api.request("/applications", {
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

        await window.amityGreensDialog.alert("Sponsorship application submitted and saved.");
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
    confirmDelete.addEventListener("click", async () => {
      closeDeleteModal();
      await window.amityGreensDialog.alert("Account deleted.");
      window.location.href = "../Authentication/sign-in.html";
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !deleteModal.classList.contains("hidden")) {
      closeDeleteModal();
    }
  });
})();
