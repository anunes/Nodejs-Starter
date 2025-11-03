const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { db } = require("./db");
const { deleteAvatar } = require("./avatarService");

const TABLE_NAME = "users";

const ensureInitialized = (() => {
  let initialized = false;
  return () => {
    if (initialized) return;
    db.prepare(
      `CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        avatar TEXT,
        reset_token TEXT,
        reset_token_expires INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT
      )`
    ).run();
    initialized = true;
  };
})();

const mapUser = (row, { includeSecrets = false } = {}) => {
  if (!row) return null;
  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    avatar: row.avatar,
    resetToken: row.reset_token,
    resetTokenExpires: row.reset_token_expires
      ? Number(row.reset_token_expires)
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (includeSecrets) {
    user.passwordHash = row.password_hash;
  }
  return user;
};

const findAll = async (options = {}) => {
  ensureInitialized();
  const stmt = db.prepare(
    `SELECT * FROM ${TABLE_NAME} ORDER BY datetime(created_at) DESC`
  );
  return stmt.all().map((row) => mapUser(row, options));
};

const findByEmail = async (email, options = {}) => {
  ensureInitialized();
  const stmt = db.prepare(
    `SELECT * FROM ${TABLE_NAME} WHERE email = ? LIMIT 1`
  );
  return mapUser(stmt.get(email.toLowerCase().trim()), options);
};

const findById = async (id, options = {}) => {
  ensureInitialized();
  const stmt = db.prepare(
    `SELECT * FROM ${TABLE_NAME} WHERE id = ? LIMIT 1`
  );
  return mapUser(stmt.get(Number(id)), options);
};

const findByResetToken = async (token, options = {}) => {
  ensureInitialized();
  const stmt = db.prepare(
    `SELECT * FROM ${TABLE_NAME}
      WHERE reset_token = ?
        AND reset_token_expires IS NOT NULL
        AND reset_token_expires > ?
      LIMIT 1`
  );
  return mapUser(stmt.get(token, Date.now()), options);
};

const createUser = async ({ name, email, password, role }) => {
  ensureInitialized();
  const existing = await findByEmail(email, { includeSecrets: true });
  if (existing) {
    const error = new Error("Email already registered");
    error.code = "EMAIL_EXISTS";
    throw error;
  }

  const count = db.prepare(`SELECT COUNT(*) as count FROM ${TABLE_NAME}`).get()
    .count;
  const userRole = role || (Number(count) === 0 ? "admin" : "user");
  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date().toISOString();

  const stmt = db.prepare(
    `INSERT INTO ${TABLE_NAME} (name, email, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );

  const info = stmt.run(
    name.trim(),
    email.toLowerCase().trim(),
    passwordHash,
    userRole,
    now
  );

  return findById(info.lastInsertRowid);
};

const verifyPassword = async (user, password) => {
  if (!user || !user.passwordHash) return false;
  return bcrypt.compare(password, user.passwordHash);
};

const updateUser = async (id, updates = {}, options = {}) => {
  ensureInitialized();
  const userId = Number(id);
  if (!Number.isFinite(userId)) return null;

  const fields = [];
  const values = [];

  if (updates.name !== undefined) {
    fields.push("name = ?");
    values.push(updates.name);
  }

  if (updates.email !== undefined) {
    fields.push("email = ?");
    values.push(updates.email.toLowerCase().trim());
  }

  if (updates.role !== undefined) {
    fields.push("role = ?");
    values.push(updates.role);
  }

  if (updates.avatar !== undefined) {
    fields.push("avatar = ?");
    values.push(updates.avatar);
  }

  if (updates.resetToken !== undefined) {
    fields.push("reset_token = ?");
    values.push(updates.resetToken);
  }

  if (updates.resetTokenExpires !== undefined) {
    fields.push("reset_token_expires = ?");
    values.push(updates.resetTokenExpires);
  }

  if (updates.passwordHash !== undefined) {
    fields.push("password_hash = ?");
    values.push(updates.passwordHash);
  }

  if (!fields.length) {
    return findById(id, options);
  }

  fields.push("updated_at = ?");
  values.push(new Date().toISOString());
  values.push(userId);

  const stmt = db.prepare(
    `UPDATE ${TABLE_NAME} SET ${fields.join(", ")} WHERE id = ?`
  );
  stmt.run(...values);

  return findById(userId, options);
};

const setResetToken = async (userId) => {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresIn = Date.now() + 1000 * 60 * 30;
  await updateUser(userId, {
    resetToken: token,
    resetTokenExpires: expiresIn,
  });
  return { token };
};

const clearResetToken = async (userId) =>
  updateUser(userId, { resetToken: null, resetTokenExpires: null });

const changePassword = async (userId, newPassword) => {
  const passwordHash = await bcrypt.hash(newPassword, 12);
  return updateUser(userId, { passwordHash });
};

const deleteUser = async (id) => {
  ensureInitialized();
  const userId = Number(id);
  if (!Number.isFinite(userId)) return false;
  const user = await findById(userId);
  if (!user) return false;

  const stmt = db.prepare(`DELETE FROM ${TABLE_NAME} WHERE id = ?`);
  const result = stmt.run(userId);
  if (result.changes > 0 && user.avatar) {
    deleteAvatar(user.avatar);
  }
  return result.changes > 0;
};

module.exports = {
  findAll,
  findByEmail,
  findById,
  findByResetToken,
  createUser,
  verifyPassword,
  updateUser,
  setResetToken,
  clearResetToken,
  changePassword,
  deleteUser,
};
