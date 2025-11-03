const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const csrfProtection = require("../middleware/csrf");
const userService = require("../lib/userService");
const { saveAvatar, deleteAvatar } = require("../lib/avatarService");
const { sendMail } = require("../lib/mailer");
const { ensureAuth, ensureGuest } = require("../middleware/auth");
const { loadSettings } = require("../lib/settings");

const router = express.Router();

const render = (res, view, data = {}, status = 200) =>
  res.status(status).render(view, { layout: "main", ...data });

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    render(
      res,
      "auth/login",
      {
        title: "Login",
        errors: ["Too many login attempts. Please try again later."],
        values: { email: req.body?.email },
      },
      429
    ),
});

const setAuthenticatedSession = (req, userId) =>
  new Promise((resolve, reject) => {
    const returnTo = req.session.returnTo;
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      if (returnTo) req.session.returnTo = returnTo;
      resolve();
    });
  });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Only image files are allowed."));
    }
    cb(null, true);
  },
});

const avatarUpload = (req, res, next) => {
  upload.single("avatar")(req, res, (err) => {
    if (err) {
      return render(
        res,
        "auth/profile",
        {
          title: "Your Profile",
          user: req.user,
          errors: [err.message || "Avatar upload failed."],
        },
        400
      );
    }
    next();
  });
};

const buildAppUrl = (req) =>
  process.env.APP_URL || `${req.protocol}://${req.get("host")}`;

router.get("/register", ensureGuest, (req, res) => {
  const { allowRegistration } = loadSettings();
  if (!allowRegistration) {
    return render(
      res,
      "auth/login",
      {
        title: "Login",
        errors: ["Registration is currently disabled."],
      },
      403
    );
  }
  render(res, "auth/register", { title: "Register" });
});

router.post("/register", ensureGuest, csrfProtection, async (req, res) => {
  const { allowRegistration } = loadSettings();
  const { name = "", email = "", password, confirmPassword } = req.body;
  res.locals.csrfToken = req.csrfToken();
  if (!allowRegistration) {
    return render(
      res,
      "auth/login",
      {
        title: "Login",
        errors: ["Registration is currently disabled."],
        values: { email },
      },
      403
    );
  }
  const errors = [];

  if (!name || !name.trim()) errors.push("Name is required.");
  if (!email || !email.trim()) errors.push("Email is required.");
  if (!password || password.length < 6)
    errors.push("Password must be at least 6 characters.");
  if (password !== confirmPassword)
    errors.push("Password confirmation does not match.");

  if (errors.length) {
    return render(
      res,
      "auth/register",
      {
        title: "Register",
        errors,
        values: { name, email },
      },
      422
    );
  }

  try {
    const user = await userService.createUser({ name, email, password });
    await setAuthenticatedSession(req, user.id);
    const redirectTo = req.session.returnTo || "/auth/profile";
    req.session.returnTo = null;
    return res.redirect(redirectTo);
  } catch (err) {
    console.error("Registration error:", err);
    let message = "Registration failed. Please try again.";
    const transientErrors = new Set([
      "ECONNREFUSED",
      "ECONNRESET",
      "PROTOCOL_CONNECTION_LOST",
      "ER_ACCESS_DENIED_ERROR",
      "ER_BAD_DB_ERROR",
    ]);

    message =
      err.code === "EMAIL_EXISTS"
        ? "That email is already registered."
        : transientErrors.has(err.code)
        ? "Unable to reach the database. Please try again in a moment."
        : message;
    return render(
      res,
      "auth/register",
      {
        title: "Register",
        errors: [message],
        values: { name, email },
      },
      400
    );
  }
});

router.get("/login", ensureGuest, (req, res) => {
  render(res, "auth/login", { title: "Login" });
});

router.post("/login", ensureGuest, loginLimiter, csrfProtection, async (req, res) => {
  const { email, password } = req.body;
  const errors = [];
  res.locals.csrfToken = req.csrfToken();

  if (!email || !password) {
    errors.push("Email and password are required.");
  }

  if (errors.length) {
    return render(
      res,
      "auth/login",
      {
        title: "Login",
        errors,
        values: { email },
      },
      422
    );
  }

  const user = await userService.findByEmail(email, { includeSecrets: true });
  const isValid = await userService.verifyPassword(user, password);
  if (!isValid) {
    return render(
      res,
      "auth/login",
      {
        title: "Login",
        errors: ["Invalid email or password."],
        values: { email },
      },
      401
    );
  }

  try {
    await setAuthenticatedSession(req, user.id);
  } catch (err) {
    console.error("Session regeneration failed:", err);
    return render(
      res,
      "auth/login",
      {
        title: "Login",
        errors: ["We couldn't process your login. Please try again."],
        values: { email },
      },
      500
    );
  }

  const redirectTo = req.session.returnTo || "/";
  req.session.returnTo = null;
  res.redirect(redirectTo);
});

router.post("/logout", ensureAuth, csrfProtection, (req, res) => {
  res.locals.csrfToken = req.csrfToken();
  req.session.destroy(() => {
    res.redirect("/");
  });
});

router.get("/forgot", ensureGuest, (req, res) => {
  render(res, "auth/forgot", { title: "Forgot Password" });
});

router.post("/forgot", ensureGuest, csrfProtection, async (req, res) => {
  const { email } = req.body;
  res.locals.csrfToken = req.csrfToken();
  const user = await userService.findByEmail(email || "");
  if (!user) {
    return render(res, "auth/forgot", {
      title: "Forgot Password",
      message: "If that email exists, a reset link has been sent.",
    });
  }

  if (!process.env.SMTP_HOST) {
    console.warn(
      "Password reset requested but SMTP is not configured. Skipping email send."
    );
    return render(res, "auth/forgot", {
      title: "Forgot Password",
      message:
        "Email delivery is not configured yet. Contact the site owner for assistance.",
    });
  }

  const { token } = await userService.setResetToken(user.id);
  const resetLink = `${buildAppUrl(req)}/auth/reset/${token}`;

  try {
    await sendMail({
      to: user.email,
      subject: "Password reset instructions",
      html: `<p>Hello ${user.name || "there"},</p>
        <p>Reset your password by clicking the link below. It expires in 30 minutes.</p>
        <p><a href="${resetLink}">${resetLink}</a></p>`,
    });
  } catch (err) {
    console.error("Failed to send password reset email:", err.message);
    return res
      .status(500)
      .render("auth/forgot", {
        title: "Forgot Password",
        errors: ["Unable to send reset email. Please contact support."],
      });
  }

  render(res, "auth/forgot", {
    title: "Forgot Password",
    message: "If that email exists, a reset link has been sent.",
  });
});

router.get("/reset/:token", ensureGuest, async (req, res) => {
  const user = await userService.findByResetToken(req.params.token);
  if (!user) {
    return render(
      res,
      "auth/reset",
      {
        title: "Reset Password",
        errors: ["Invalid or expired reset link."],
        token: null,
      },
      400
    );
  }
  render(res, "auth/reset", {
    title: "Reset Password",
    token: req.params.token,
  });
});

router.post("/reset/:token", ensureGuest, csrfProtection, async (req, res) => {
  const user = await userService.findByResetToken(req.params.token);
  res.locals.csrfToken = req.csrfToken();
  if (!user) {
    return render(
      res,
      "auth/reset",
      {
        title: "Reset Password",
        errors: ["Invalid or expired reset link."],
      },
      400
    );
  }

  const { password, confirmPassword } = req.body;
  const errors = [];
  if (!password || password.length < 6) {
    errors.push("Password must be at least 6 characters.");
  }
  if (password !== confirmPassword) {
    errors.push("Password confirmation does not match.");
  }

  if (errors.length) {
    return render(
      res,
      "auth/reset",
      {
        title: "Reset Password",
        errors,
        token: req.params.token,
      },
      422
    );
  }

  await userService.changePassword(user.id, password);
  await userService.clearResetToken(user.id);
  render(res, "auth/reset", {
    title: "Reset Password",
    message: "Password updated successfully. You can log in now.",
  });
});

router.get("/profile", ensureAuth, (req, res) => {
  render(res, "auth/profile", {
    title: "Your Profile",
    user: req.user,
    avatarUrl: req.user.avatar
      ? `/storage/images/avatar/${req.user.avatar}`
      : null,
  });
});

router.post(
  "/profile",
  ensureAuth,
  avatarUpload,
  csrfProtection,
  async (req, res) => {
    res.locals.csrfToken = req.csrfToken();
    const { name, email } = req.body;
    const updates = {};
    const errors = [];

    if (!name || !name.trim()) {
      errors.push("Name is required.");
    } else {
      updates.name = name.trim();
    }

    if (!email || !email.trim()) {
      errors.push("Email is required.");
    } else if (
      email.toLowerCase().trim() !== req.user.email.toLowerCase().trim()
    ) {
      if (await userService.findByEmail(email)) {
        errors.push("That email is already in use.");
      } else {
        updates.email = email.toLowerCase().trim();
      }
    }

    if (req.file) {
      try {
        const avatarName = await saveAvatar(req.file.buffer, req.user.id);
        if (req.user.avatar && req.user.avatar !== avatarName) {
          deleteAvatar(req.user.avatar);
        }
        updates.avatar = avatarName;
      } catch (err) {
        console.error("Avatar upload failed:", err);
        errors.push("Could not process avatar. Try a different image.");
      }
    }

    if (errors.length) {
      return render(
        res,
        "auth/profile",
        {
          title: "Your Profile",
          user: { ...req.user, ...updates },
          errors,
        },
        422
      );
    }

    const updatedUser = await userService.updateUser(req.user.id, updates);
    req.session.userId = updatedUser.id;
    req.user = updatedUser;
    const isAdmin =
      updatedUser.role === "admin" ||
      updatedUser.role === 1 ||
      updatedUser.role === "1";
    res.locals.currentUser = {
      id: updatedUser.id,
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      avatar: updatedUser.avatar,
      isAdmin,
    };
    render(res, "auth/profile", {
      title: "Your Profile",
      user: updatedUser,
      message: "Profile updated.",
    });
  }
);

router.post("/profile/password", ensureAuth, csrfProtection, async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body;
  const errors = [];
  res.locals.csrfToken = req.csrfToken();

  if (!currentPassword) errors.push("Current password is required.");
  if (!newPassword || newPassword.length < 6)
    errors.push("New password must be at least 6 characters.");
  if (newPassword !== confirmPassword)
    errors.push("Password confirmation does not match.");

  const userWithSecrets = await userService.findById(req.user.id, {
    includeSecrets: true,
  });
  const valid = await userService.verifyPassword(
    userWithSecrets,
    currentPassword
  );
  if (!valid) errors.push("Current password is incorrect.");

  if (errors.length) {
    return render(
      res,
      "auth/profile",
      {
        title: "Your Profile",
        user: req.user,
        errors,
        showPasswordForm: true,
      },
      422
    );
  }

  await userService.changePassword(req.user.id, newPassword);
  const updatedUser = await userService.findById(req.user.id);
  req.user = updatedUser;
  const isAdmin =
    updatedUser.role === "admin" ||
    updatedUser.role === 1 ||
    updatedUser.role === "1";
  res.locals.currentUser = {
    id: updatedUser.id,
    name: updatedUser.name,
    email: updatedUser.email,
    role: updatedUser.role,
    avatar: updatedUser.avatar,
    isAdmin,
  };
  render(res, "auth/profile", {
    title: "Your Profile",
    user: updatedUser,
    message: "Password updated.",
    showPasswordForm: true,
  });
});

module.exports = router;
