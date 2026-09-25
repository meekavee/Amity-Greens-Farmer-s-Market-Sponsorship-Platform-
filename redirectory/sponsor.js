(() => {
  const isOrganizerPage = window.location.pathname.includes("/organizer-pov/");

  if (isOrganizerPage) {
    return;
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
  }

  if (document.getElementById("account-name")) {
    populateEditForm();
  }

  applyStoredAvatar();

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

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !deleteModal.classList.contains("hidden")) {
      closeDeleteModal();
    }
  });
})();
