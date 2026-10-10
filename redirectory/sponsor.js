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
  if (sponsorScheduleApplication && sponsorAvailabilityList && sponsorScheduleStatus) {
    let availableSlots = [];
    const renderSponsorAvailability = () => {
      sponsorAvailabilityList.replaceChildren();
      if (!availableSlots.length) {
        sponsorScheduleStatus.textContent = "There are no open meeting times right now. Please check again later.";
        return;
      }
      sponsorScheduleStatus.textContent = "Choose one of the open times below. The organizer set the location.";

      const groups = new Map();
      availableSlots.forEach((slot) => {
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
        bookButton.textContent = "Choose this time";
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
