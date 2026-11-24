(() => {
  const api = window.amityGreensApi;
  sessionStorage.removeItem("amityGreensDevelopmentVerificationCode");
  sessionStorage.removeItem("amityGreensDevelopmentPasswordResetCode");
  const pendingVerificationEmailKey = "amityGreensPendingVerificationEmail";
  const pendingVerificationNoticeKey = "amityGreensPendingVerificationNotice";
  const pendingPasswordResetEmailKey = "amityGreensPendingPasswordResetEmail";
  const pendingVerificationEmail = localStorage.getItem(pendingVerificationEmailKey);
  const verificationMessage = document.getElementById("verification-message");
  const passwordResetMessage = document.getElementById("password-reset-message");
  const pendingPasswordResetEmail = localStorage.getItem(pendingPasswordResetEmailKey);

  if (verificationMessage && pendingVerificationEmail) {
    verificationMessage.textContent = sessionStorage.getItem(pendingVerificationNoticeKey)
      || `Please check your email ${pendingVerificationEmail} for the code sent to it.`;
    sessionStorage.removeItem(pendingVerificationNoticeKey);
  }
  if (passwordResetMessage && pendingPasswordResetEmail) {
    passwordResetMessage.textContent = `Please check your email ${pendingPasswordResetEmail} for the code sent to it.`;
  }

  const termsDialog = document.querySelector(".terms-dialog");
  if (termsDialog instanceof HTMLDialogElement) {
    document.querySelector("[data-open-terms]")?.addEventListener("click", (event) => {
      event.preventDefault();
      termsDialog.showModal();
    });

    termsDialog.querySelectorAll("[data-close-terms]").forEach((button) => {
      button.addEventListener("click", () => termsDialog.close());
    });

    termsDialog.addEventListener("click", (event) => {
      if (event.target === termsDialog) termsDialog.close();
    });
  }

  document.addEventListener("click", (event) => {
    const toggle = event.target.closest(".password-toggle");

    if (!toggle) {
      return;
    }

    const input = document.getElementById(toggle.dataset.target);
    const isPassword = input?.type === "password";

    if (input) {
      input.type = isPassword ? "text" : "password";
      toggle.innerHTML = isPassword
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a18.2 18.2 0 0 1-3.1 3.8M6.1 6.1C3.4 8.1 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.1-.8"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
      toggle.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
      toggle.title = isPassword ? "Hide password" : "Show password";
    }
  });

  document.addEventListener("click", (event) => {
    const redirectTarget = event.target.closest("[data-redirect]");

    if (!redirectTarget) {
      return;
    }

    const destination = redirectTarget.dataset.redirect;

    if (!destination) {
      return;
    }

    const form = redirectTarget.closest("form");

    if (form && redirectTarget.type === "submit") {
      return;
    }

    event.preventDefault();
    window.location.href = new URL(destination, window.location.href).href;
  });

  document.addEventListener("submit", (event) => {
    const form = event.target;

    if (!(form instanceof HTMLFormElement)) {
      return;
    }

    if (!form.checkValidity()) {
      form.reportValidity();
      event.preventDefault();
      return;
    }

    event.preventDefault();

    if (!api) {
      form.submit();
      return;
    }

    const email = form.querySelector("#eml")?.value.trim();
    const password = form.querySelector("#pswd")?.value;
    const confirmPassword = form.querySelector("#c-pswd")?.value;
    const isSignUp = form.action.includes("signup-destination");
    const isVerification = form.querySelector("#code");

    if (form.classList.contains("forgot-password-form")) {
      const emailAddress = form.querySelector("#eml").value.trim();
      const submitButton = form.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      const message = document.getElementById("forgot-password-message");
      if (message) message.textContent = "Requesting a password reset code...";

      api.request("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: emailAddress })
      }).then((result) => {
        localStorage.setItem(pendingPasswordResetEmailKey, emailAddress);
        localStorage.removeItem(pendingVerificationEmailKey);
        if (passwordResetMessage) passwordResetMessage.textContent = result.message;
        window.location.href = "change-password.html";
      }).catch((error) => {
        if (message) message.textContent = error.message;
        if (submitButton) submitButton.disabled = false;
      });
      return;
    }

    if (form.classList.contains("password-reset-form")) {
      if (password !== confirmPassword) {
        if (passwordResetMessage) passwordResetMessage.textContent = "Passwords do not match. Please try again";
        return;
      }

      const submitButton = form.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      if (passwordResetMessage) passwordResetMessage.textContent = "Resetting your password...";
      api.request("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          email: localStorage.getItem(pendingPasswordResetEmailKey),
          token: form.querySelector("#reset-code").value.trim(),
          organizerPasswordResetSecret: form.querySelector("#organization-reset-secret")?.value,
          password
        })
      }).then((result) => {
        localStorage.removeItem(pendingPasswordResetEmailKey);
        if (passwordResetMessage) passwordResetMessage.textContent = result.message;
        window.location.href = "sign-in.html";
      }).catch((error) => {
        if (error.code === "ORGANIZER_AUTH_REQUIRED") {
          const organizationResetField = form.querySelector("#organization-reset-field");
          const organizationResetInput = form.querySelector("#organization-reset-secret");
          if (organizationResetField && organizationResetInput) {
            organizationResetField.hidden = false;
            organizationResetInput.required = true;
            organizationResetInput.focus();
          }
        }
        if (passwordResetMessage) passwordResetMessage.textContent = error.message;
        if (submitButton) submitButton.disabled = false;
      });
      return;
    }

    if (isVerification) {
      const verificationButton = form.querySelector('button[type="submit"]');
      if (verificationButton) verificationButton.disabled = true;
      if (verificationMessage) verificationMessage.textContent = "Checking your verification code...";

      api.request("/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({
          email: localStorage.getItem(pendingVerificationEmailKey),
          token: form.querySelector("#code").value.trim()
        })
      }).then((result) => {
        localStorage.removeItem(pendingVerificationEmailKey);
        if (verificationMessage) verificationMessage.textContent = result.message;
        window.location.href = "sign-in.html";
      }).catch((error) => {
        if (verificationMessage) verificationMessage.textContent = error.message;
        if (verificationButton) verificationButton.disabled = false;
      });
      return;
    }

    if (isSignUp && password !== confirmPassword) {
      alert("Passwords do not match.");
      return;
    }

    api.request(isSignUp ? "/auth/register" : "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, role: "sponsor" })
    }).then((result) => {
      if (isSignUp) {
        localStorage.setItem(pendingVerificationEmailKey, email);
        localStorage.removeItem(pendingPasswordResetEmailKey);
        window.location.href = "verification-code.html";
        return;
      }

      api.saveSession(result);
      api.redirectForRole(result.user);
    }).catch((error) => {
      if (!isSignUp && error.status === 403 && error.verificationRequired) {
        localStorage.setItem(pendingVerificationEmailKey, email);
        localStorage.removeItem(pendingPasswordResetEmailKey);
        sessionStorage.setItem(
          pendingVerificationNoticeKey,
          error.verificationCodeStatus === "locked"
            ? "This verification code has reached the three-attempt limit. Please request a new code after 30 minutes."
            : error.verificationCodeStatus === "active"
            ? "A verification code is already active. Please check your email and use that code.."
            : `A verification code has been sent to ${email}.`
        );
        window.location.href = "verification-code.html";
        return;
      }

      if (isSignUp && error.status === 409) {
        alert("An account already exists for that email. Please log in or use a different email address.");
        return;
      }

      alert(error.message);
    });
  });

  document.addEventListener("click", (event) => {
    const resendButton = event.target.closest(".resend");
    const isPasswordReset = Boolean(resendButton?.closest(".password-reset-form"));
    const email = localStorage.getItem(isPasswordReset ? pendingPasswordResetEmailKey : pendingVerificationEmailKey);

    if (!resendButton || !api || !email) {
      return;
    }

    resendButton.disabled = true;
    const statusMessage = isPasswordReset ? passwordResetMessage : verificationMessage;
    if (statusMessage) statusMessage.textContent = `Checking for an active ${isPasswordReset ? "password reset" : "verification"} code...`;

    api.request(isPasswordReset ? "/auth/forgot-password" : "/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email })
    }).then((result) => {
      if (statusMessage) statusMessage.textContent = result.message;
    }).catch((error) => {
      if (statusMessage) statusMessage.textContent = error.message;
    }).finally(() => {
      resendButton.disabled = false;
    });
  });
})();
