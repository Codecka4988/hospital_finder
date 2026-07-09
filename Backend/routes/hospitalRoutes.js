
const express = require("express");
const router = express.Router();
const hospitalController = require("../controllers/hospitalController");

router.get("/proximity", hospitalController.getNearbyHospitals);
router.post("/triage-ai", hospitalController.triageAiSearch);

module.exports = router;