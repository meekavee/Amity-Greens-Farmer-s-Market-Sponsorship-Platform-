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

  const sponsorshipForm = document.querySelector(".sponsor-form form");

  if (sponsorshipForm && api) {
    sponsorshipForm.addEventListener("submit", (event) => {
      event.preventDefault();

      api.request("/applications", {
        method: "POST",
        body: JSON.stringify({
          category: document.getElementById("category")?.value,
          details: document.getElementById("details")?.value,
          proposedAmount: document.getElementById("proposed-amount")?.value
            ? Number(document.getElementById("proposed-amount").value)
            : null,
          budgetReference: document.getElementById("budget")?.files[0]?.name || null
        })
      }).then(() => {
        alert("Sponsorship application submitted.");
        window.location.href = "frontpage.html";
      }).catch((error) => alert(error.message));
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !deleteModal.classList.contains("hidden")) {
      closeDeleteModal();
    }
  });
})();
