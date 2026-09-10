(() => {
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

    const submitButton = form.querySelector('button[type="submit"][data-redirect]');
    const destination = submitButton?.dataset.redirect;

    event.preventDefault();

    if (destination) {
      window.location.href = new URL(destination, window.location.href).href;
    } else {
      form.submit();
    }
  });
})();
