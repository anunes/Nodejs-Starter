const DEFAULTS = {
  allowRegistration: true,
};

const toBool = (value, fallback) => {
  if (value === undefined || value === null) return fallback;
  return String(value).toLowerCase() === "true";
};

const loadSettings = () => ({
  allowRegistration: toBool(process.env.ALLOW_REGISTRATION, DEFAULTS.allowRegistration),
});

const updateSettings = (nextSettings = {}) => {
  const current = loadSettings();
  const merged = { ...current, ...nextSettings };
  process.env.ALLOW_REGISTRATION = merged.allowRegistration ? "true" : "false";
  return merged;
};

module.exports = {
  loadSettings,
  updateSettings,
};
