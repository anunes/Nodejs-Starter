(function () {
  const storageKey = "preferred-color-mode";

  const getPreferredTheme = () => {
    const storedTheme = localStorage.getItem(storageKey);
    if (storedTheme === "light" || storedTheme === "dark") {
      return storedTheme;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };

  const applyTheme = (theme) => {
    document.documentElement.setAttribute("data-bs-theme", theme);
    const toggle = document.getElementById("theme-toggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    }
    const sunIcon = document.querySelector(".theme-icon-sun");
    const moonIcon = document.querySelector(".theme-icon-moon");
    if (sunIcon && moonIcon) {
      const isDark = theme === "dark";
      sunIcon.toggleAttribute("hidden", !isDark);
      moonIcon.toggleAttribute("hidden", isDark);
    }
  };

  const setTheme = (theme) => {
    localStorage.setItem(storageKey, theme);
    applyTheme(theme);
  };

  const initTheme = () => {
    const currentTheme = getPreferredTheme();
    applyTheme(currentTheme);
  };

  document.documentElement.setAttribute("data-bs-theme", getPreferredTheme());

  document.addEventListener("DOMContentLoaded", () => {
    const toggleButton = document.getElementById("theme-toggle");
    if (!toggleButton) {
      return;
    }

    initTheme();

    toggleButton.addEventListener("click", () => {
      const activeTheme = document.documentElement.getAttribute("data-bs-theme") === "dark" ? "dark" : "light";
      const nextTheme = activeTheme === "dark" ? "light" : "dark";
      setTheme(nextTheme);
    });
  });
})();
