const userService = require("../lib/userService");

const attachUser = async (req, res, next) => {
  res.locals.currentUser = null;
  const { userId } = req.session || {};
  if (userId) {
    try {
      const user = await userService.findById(userId);
      if (user) {
        req.user = user;
        const isAdmin =
          user.role === "admin" ||
          user.role === 1 ||
          user.role === "1";
        res.locals.currentUser = {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          avatar: user.avatar,
          isAdmin,
        };
      } else {
        req.session.userId = null;
      }
    } catch (err) {
      return next(err);
    }
  }
  next();
};

const ensureAuth = (req, res, next) => {
  if (!req.user) {
    req.session.returnTo = req.originalUrl;
    return res.redirect("/auth/login");
  }
  next();
};

const ensureGuest = (req, res, next) => {
  if (req.user) {
    return res.redirect("/");
  }
  next();
};

const ensureAdmin = (req, res, next) => {
  if (!req.user) {
    req.session.returnTo = req.originalUrl;
    return res.redirect("/auth/login");
  }
  const isAdmin =
    req.user.role === "admin" ||
    req.user.role === 1 ||
    req.user.role === "1";
  if (!isAdmin) {
    return res.status(403).render(
      "errors/403",
      {
        layout: "main",
        title: "Access denied",
        message: "You do not have permission to access this page.",
      }
    );
  }
  next();
};

module.exports = {
  attachUser,
  ensureAuth,
  ensureGuest,
  ensureAdmin,
};
