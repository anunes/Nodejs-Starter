const express = require("express");
const router = express.Router();

router.get("/", (req, res) => {
  res.render("main/home", { title: "Home" });
});

router.get("/about", (req, res) => {
  res.render("main/about", { title: "About" });
});

router.get("/contact", (req, res) => {
  res.render("main/contact", { title: "Contact" });
});

module.exports = router;
