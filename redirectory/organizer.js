(() => {
  document.addEventListener("click", (event) => {
    const redirectTarget = event.target.closest("[data-redirect], .review");

    if (!redirectTarget) {
      return;
    }

    const destination = redirectTarget.dataset.redirect ||
      (redirectTarget.classList.contains("review") ? "Review-application.html" : "");

    if (!destination) {
      return;
    }

    event.preventDefault();
    window.location.href = new URL(destination, window.location.href).href;
  });
})();
