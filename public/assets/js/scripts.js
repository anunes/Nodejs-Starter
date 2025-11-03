document.addEventListener("DOMContentLoaded", () => {
  const footer = document.getElementById("copyright");
  if (footer) {
    const startYear = 2006;
    const currentYear = new Date().getFullYear();
    const yearDisplay = currentYear > startYear ? `${startYear}-${currentYear}` : `${currentYear}`;

    footer.textContent = `\u00A9 ${yearDisplay} @nunes.net`;
  }

  // Auto-dismiss alerts after 5 seconds
  const alerts = document.querySelectorAll(".alert[data-auto-dismiss]");
  alerts.forEach((alert) => {
    setTimeout(() => {
      const bootstrapAlert = window.bootstrap?.Alert.getOrCreateInstance(alert);
      if (bootstrapAlert) {
        bootstrapAlert.close();
      } else {
        alert.classList.remove("show");
        alert.addEventListener("transitionend", () => alert.remove(), { once: true });
      }
    }, Number(alert.dataset.autoDismiss) || 5000);
  });

  //Active navlink
  const navLinks = document.querySelectorAll(".navbar .nav-link:not(.dropdown-toggle)");
  const currentPath = window.location.pathname;

  navLinks.forEach((link) => {
    const linkPath = new URL(link.href, window.location.origin).pathname;
    link.classList.toggle("active", linkPath === currentPath);
  });
});
