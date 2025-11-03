const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const AVATAR_DIR = path.join(__dirname, "..", "storage", "images", "avatar");

const ensureAvatarDir = () => {
  if (!fs.existsSync(AVATAR_DIR)) {
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
  }
};

const deleteAvatar = (fileName) => {
  if (!fileName) return;
  const filePath = path.join(AVATAR_DIR, fileName);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

const saveAvatar = async (buffer, userId) => {
  ensureAvatarDir();
  const fileName = `${userId}-${Date.now()}.webp`;
  const filePath = path.join(AVATAR_DIR, fileName);

  await sharp(buffer)
    .resize(256, 256, { fit: "cover" })
    .webp({ quality: 80 })
    .toFile(filePath);

  return fileName;
};

module.exports = {
  AVATAR_DIR,
  saveAvatar,
  deleteAvatar,
};
