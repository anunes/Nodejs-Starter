const express = require("express");
const crypto = require("crypto");
const { ensureAdmin } = require("../middleware/auth");
const userService = require("../lib/userService");
const { sendMail } = require("../lib/mailer");
const { loadSettings, updateSettings } = require("../lib/settings");
const csrfProtection = require("../middleware/csrf");

const router = express.Router();

const buildAppUrl = (req) =>
  process.env.APP_URL || `${req.protocol}://${req.get("host")}`;

const PER_PAGE = 6;

const parseListParams = (req, overrides = {}) => {
  const rawSearch =
    overrides.searchTerm !== undefined
      ? overrides.searchTerm
      : req.query.q;
  const rawPage =
    overrides.page !== undefined ? overrides.page : req.query.page;

  const searchTerm = (rawSearch || "").trim();
  let page = parseInt(rawPage, 10);
  if (Number.isNaN(page) || page < 1) page = 1;

  return { searchTerm, page };
};

const buildQueryString = (searchTerm, pageNumber) => {
  const params = new URLSearchParams();
  if (searchTerm) params.set("q", searchTerm);
  if (pageNumber > 1) params.set("page", pageNumber);
  return params.toString();
};

const renderDashboard = async (
  req,
  res,
  viewData = {},
  status = 200,
  overrides = {}
) => {
  const users = await userService.findAll();
  const adminCount = users.filter(
    (user) => String(user.role).toLowerCase() === "admin"
  ).length;

  const { searchTerm, page } = parseListParams(req, overrides);
  const settings = loadSettings();

  const normalizedTerm = searchTerm.toLowerCase();
  const filteredUsers = normalizedTerm
    ? users.filter((user) =>
        [user.name, user.email].some((value) =>
          value
            ? value.toLowerCase().includes(normalizedTerm)
            : false
        )
      )
    : users;

  const totalFiltered = filteredUsers.length;
  const totalPages = Math.max(Math.ceil(totalFiltered / PER_PAGE), 1);
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PER_PAGE;
  const paginatedUsers = filteredUsers.slice(
    startIndex,
    startIndex + PER_PAGE
  );

  const enhancedUsers = paginatedUsers.map((user) => {
    const isAdmin =
      String(user.role).toLowerCase() === "admin" ||
      user.role === 1 ||
      user.role === "1";
    return {
      ...user,
      isSelf: req.user && Number(req.user.id) === Number(user.id),
      isOnlyAdmin: isAdmin && adminCount === 1,
    };
  });

  const pagination = Array.from({ length: totalPages }, (_, index) => {
    const pageNumber = index + 1;
    return {
      page: pageNumber,
      query: buildQueryString(searchTerm, pageNumber),
      isCurrent: pageNumber === currentPage,
    };
  });

  const currentQuery = buildQueryString(searchTerm, currentPage);

  const { createValues, ...restView } = viewData;

  res.status(status).render("admin/dashboard", {
    layout: "main",
    title: "Admin Dashboard",
    users: enhancedUsers,
    userCount: totalFiltered,
    createValues: createValues || {},
    searchTerm,
    currentPage,
    totalPages,
    hasPrevPage: currentPage > 1,
    hasNextPage: currentPage < totalPages,
    prevQuery:
      currentPage > 1
        ? buildQueryString(searchTerm, currentPage - 1)
        : null,
    nextQuery:
      currentPage < totalPages
        ? buildQueryString(searchTerm, currentPage + 1)
        : null,
    currentQuery,
    pagination,
    hasPagination: totalPages > 1,
    settings,
    ...restView,
  });
};

router.get("/", ensureAdmin, async (req, res, next) => {
  try {
    await renderDashboard(req, res);
  } catch (err) {
    next(err);
  }
});

router.post("/settings/registration", ensureAdmin, csrfProtection, async (req, res, next) => {
  try {
    const allowRegistration = Boolean(req.body.allowRegistration);
    const updatedSettings = updateSettings({ allowRegistration });
    res.locals.csrfToken = req.csrfToken();
    return renderDashboard(
      req,
      res,
      {
        message: `User registration ${
          updatedSettings.allowRegistration ? "enabled" : "disabled"
        }.`,
      },
      200,
      parseListParams(req)
    );
  } catch (err) {
    next(err);
  }
});

router.post("/users", ensureAdmin, csrfProtection, async (req, res, next) => {
  const { name, email, role } = req.body;
  const errors = [];
  const warnings = [];
  const createValues = { name, email, role };
  const listContext = parseListParams(req);
  res.locals.csrfToken = req.csrfToken();

  const trimmedName = name ? name.trim() : "";
  const trimmedEmail = email ? email.trim().toLowerCase() : "";
  const normalizedRole = String(role).toLowerCase() === "admin" ? "admin" : "user";

  if (!trimmedName) {
    errors.push("Name is required.");
  }

  if (!trimmedEmail) {
    errors.push("Email is required.");
  }

  if (errors.length) {
    return renderDashboard(
      req,
      res,
      { errors, warnings, createValues },
      422,
      listContext
    );
  }

  const tempPassword = crypto.randomBytes(9).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
  const finalPassword = tempPassword.length >= 6 ? tempPassword : tempPassword + "0".repeat(6 - tempPassword.length);

  try {
    const newUser = await userService.createUser({
      name: trimmedName,
      email: trimmedEmail,
      password: finalPassword,
      role: normalizedRole,
    });

    let message = `User ${newUser.email} created successfully.`;

    if (process.env.SMTP_HOST) {
      try {
        await sendMail({
          to: newUser.email,
          subject: "Your account has been created",
          html: `<p>Hello ${newUser.name},</p>
            <p>An administrator created an account for you on ${buildAppUrl(req)}.</p>
            <p><strong>Temporary password:</strong> ${finalPassword}</p>
            <p>Please log in and update your password as soon as possible.</p>`,
        });
        message += " Temporary password emailed to the user.";
      } catch (mailErr) {
        console.error("Failed to send welcome email:", mailErr);
        message += ` Unable to send email. Provide this temporary password to the user: ${finalPassword}`;
      }
    } else {
      message += ` SMTP is not configured. Provide this temporary password to the user: ${finalPassword}`;
    }

    return renderDashboard(req, res, { message, warnings }, 200, listContext);
  } catch (err) {
    if (err.code === "EMAIL_EXISTS") {
      errors.push("Email already exists.");
      return renderDashboard(
        req,
        res,
        { errors, warnings, createValues },
        409,
        listContext
      );
    }
    return next(err);
  }
});

router.post("/users/:id/update", ensureAdmin, csrfProtection, async (req, res, next) => {
  const { id } = req.params;
  const { name, email, role, roleFallback } = req.body;
  const errors = [];
  const warnings = [];
  const listContext = parseListParams(req);
  res.locals.csrfToken = req.csrfToken();

  const user = await userService.findById(id);
  if (!user) {
    errors.push("User not found.");
    return renderDashboard(req, res, { errors }, 404, listContext);
  }

  const trimmedName = name ? name.trim() : "";
  const trimmedEmail = email ? email.trim().toLowerCase() : "";
  const normalizedRole =
    String(role || roleFallback || "user").toLowerCase() === "admin"
      ? "admin"
      : "user";

  if (!trimmedName) {
    errors.push("Name is required.");
  }

  if (!trimmedEmail) {
    errors.push("Email is required.");
  }

  const isSelf = req.user && Number(req.user.id) === Number(user.id);
  if (isSelf && normalizedRole !== "admin") {
    warnings.push("You cannot demote your own admin account.");
    return renderDashboard(
      req,
      res,
      { warnings },
      400,
      listContext
    );
  }

  if (
    normalizedRole !== "admin" &&
    String(user.role).toLowerCase() === "admin"
  ) {
    const users = await userService.findAll();
    const adminCount = users.filter(
      (item) => String(item.role).toLowerCase() === "admin"
    ).length;
    if (adminCount <= 1) {
      errors.push("At least one administrator is required.");
    }
  }

  if (
    trimmedEmail &&
    trimmedEmail !== user.email.toLowerCase()
  ) {
    const existing = await userService.findByEmail(trimmedEmail);
    if (existing && Number(existing.id) !== Number(user.id)) {
      errors.push("Another account already uses that email.");
    }
  }

  if (errors.length) {
    return renderDashboard(req, res, { errors, warnings }, 422, listContext);
  }

  try {
    await userService.updateUser(id, {
      name: trimmedName,
      email: trimmedEmail,
      role: normalizedRole,
    });

    return renderDashboard(
      req,
      res,
      {
        message: "User details updated.",
        warnings,
      },
      200,
      listContext
    );
  } catch (err) {
    return next(err);
  }
});

router.post("/users/:id/delete", ensureAdmin, csrfProtection, async (req, res, next) => {
  const { id } = req.params;
  const errors = [];
  const warnings = [];
  const listContext = parseListParams(req);
  res.locals.csrfToken = req.csrfToken();

  const user = await userService.findById(id);
  if (!user) {
    errors.push("User not found.");
    return renderDashboard(req, res, { errors }, 404, listContext);
  }

  if (req.user && Number(req.user.id) === Number(user.id)) {
    warnings.push("You cannot delete your own admin account.");
    return renderDashboard(
      req,
      res,
      { warnings },
      400,
      listContext
    );
  }

  const users = await userService.findAll();
  const adminCount = users.filter(
    (item) => String(item.role).toLowerCase() === "admin"
  ).length;

  if (
    String(user.role).toLowerCase() === "admin" &&
    adminCount <= 1
  ) {
    errors.push("At least one administrator is required.");
  }

  if (errors.length) {
    return renderDashboard(req, res, { errors, warnings }, 400, listContext);
  }

  try {
    await userService.deleteUser(id);
    return renderDashboard(
      req,
      res,
      {
        message: `User ${user.email} deleted.`,
        warnings,
      },
      200,
      listContext
    );
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
