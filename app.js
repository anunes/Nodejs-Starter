require("dotenv").config();

const path = require("path");
const express = require("express");
const exphbs = require("express-handlebars");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const csrfProtection = require("./middleware/csrf");

//Routes
const main = require("./routes/main");

let authRoutes;
let adminRoutes;
let attachUser;
let loadSettings = () => ({ allowRegistration: true });

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-session-secret";
const USER_SYSTEM_ENABLED = String(process.env.USER_SYSTEM || "false").toLowerCase() === "true";

if (USER_SYSTEM_ENABLED) {
  authRoutes = require("./routes/auth");
  adminRoutes = require("./routes/admin");
  ({ attachUser } = require("./middleware/auth"));
  ({ loadSettings } = require("./lib/settings"));
}

// Parsing middleware
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.RATE_LIMIT_MAX || 200,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  },
});

app.use(sessionMiddleware);

if (USER_SYSTEM_ENABLED && attachUser) {
  app.use(attachUser);
}

app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    csrfProtection(req, res, (err) => {
      if (err) return next(err);
      res.locals.csrfToken = req.csrfToken();
      next();
    });
  } else {
    next();
  }
});

// Set Handlebars engine
app.engine(
  "hbs",
  exphbs.engine({
    extname: ".hbs",
    defaultLayout: "main",
    layoutsDir: path.join(__dirname, "views", "layouts"),
    partialsDir: path.join(__dirname, "views", "partials"),
    helpers: {
      eq: (a, b) => a === b,
      or: (...args) => {
        const values = args.slice(0, -1);
        return values.some(Boolean);
      },
      formatDate: (value) => {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return value;
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      },
    },
  })
);
app.set("view engine", "hbs");
app.set("views", path.join(__dirname, "views"));
app.set("view options", { layout: "main" });

// Serve static files
app.use(express.static(path.join(__dirname, "public")));
app.use("/storage", express.static(path.join(__dirname, "storage")));

app.use((req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.userSystemEnabled = USER_SYSTEM_ENABLED;
  res.locals.settings = loadSettings ? loadSettings() : { allowRegistration: true };
  if (!res.locals.csrfToken && req.csrfToken) {
    try {
      res.locals.csrfToken = req.csrfToken();
    } catch (err) {
      res.locals.csrfToken = undefined;
    }
  }
  res.locals.APP_NAME = process.env.APP_NAME || "@nunes";
  next();
});

// Routes
if (USER_SYSTEM_ENABLED) {
  app.use("/auth", authRoutes);
  app.use("/admin", adminRoutes);
}
app.use("/", main);

app.use((err, req, res, next) => {
  if (err.code === "EBADCSRFTOKEN") {
    return res.status(403).render("errors/403", {
      layout: "main",
      title: "Access denied",
      message: "Invalid or missing CSRF token.",
    });
  }
  return next(err);
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
