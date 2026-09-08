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

    event.preventDefault();
    window.location.href = new URL(destination, window.location.href).href;
  });
})();
