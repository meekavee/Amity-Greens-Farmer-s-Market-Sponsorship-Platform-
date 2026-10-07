(() => {
  const api = window.amityGreensApi;
  const pendingVerificationEmailKey = "amityGreensPendingVerificationEmail";
  const developmentVerificationCodeKey = "amityGreensDevelopmentVerificationCode";
  const pendingVerificationEmail = localStorage.getItem(pendingVerificationEmailKey);
  const verificationMessage = document.getElementById("verification-message");
  const developmentVerificationCode = sessionStorage.getItem(developmentVerificationCodeKey);

  if (verificationMessage && pendingVerificationEmail) {
    verificationMessage.textContent = developmentVerificationCode
      ? `Local development OTP: ${developmentVerificationCode}. It expires in 30 minutes.`
      : `A verification code has been sent to ${pendingVerificationEmail}.`;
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

    if (isVerification) {
      api.request("/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ token: form.querySelector("#code").value.trim() })
      }).then((result) => {
        localStorage.removeItem(pendingVerificationEmailKey);
        sessionStorage.removeItem(developmentVerificationCodeKey);
        alert(result.message);
        window.location.href = "sign-in.html";
      }).catch((error) => alert(error.message));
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
        if (result.developmentVerificationCode) {
          sessionStorage.setItem(developmentVerificationCodeKey, result.developmentVerificationCode);
        } else {
          sessionStorage.removeItem(developmentVerificationCodeKey);
        }
        window.location.href = "verification-code.html";
        return;
      }

      api.saveSession(result);
      api.redirectForRole(result.user);
    }).catch((error) => {
      alert(error.message);
    });
  });

  document.addEventListener("click", (event) => {
    const resendButton = event.target.closest(".resend");
    const email = localStorage.getItem(pendingVerificationEmailKey);

    if (!resendButton || !api || !email) {
      return;
    }

    api.request("/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email })
    }).then((result) => {
      if (result.developmentVerificationCode) {
        sessionStorage.setItem(developmentVerificationCodeKey, result.developmentVerificationCode);
        if (verificationMessage) {
          verificationMessage.textContent = `Local development OTP: ${result.developmentVerificationCode}. It expires in 30 minutes.`;
        }
        return;
      }

      alert(result.message);
    }).catch((error) => alert(error.message));
  });
})();
