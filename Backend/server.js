require('dotenv').config();

const express = require("express");
const app = express();
const cors = require("cors");
const path = require('path');
const expressSession = require('express-session');
const flash = require("connect-flash");
const connectDB = require("./config/connect");
const hospitalRoutes = require("./routes/hospitalRoutes");


app.use(cors());
app.use(express.json());

app.use(cors());
app.use(express.json());

app.use((req,res,next)=>{
    console.log(req.method, req.url);
    console.log(req.body);
    next();
});

app.use("/api/hospitals", hospitalRoutes);

console.log("Checking Hidden Keys:", process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);


connectDB();

app.use("/api/hospitals", hospitalRoutes);

 
app.get("/", (req, res) => {
    console.log("Root baseline connection working");
    res.json({ message: "Emergency Backend API Engine Live" });
});


app.listen(5000, () => {
    console.log("Server running smoothly on port 5000");
});