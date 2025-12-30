import express from "express";
import cors from "cors";
import { PORT } from "./utils/config.js";
import authRouter from "./controllers/auth.js";
import mariadb from "mariadb";
import usersRouter from "./controllers/users.js";
import fromAdminRouter from "./controllers/fromAdmin.js";
import faqRouter from "./controllers/faq.js";
import voucherRouter from "./controllers/vouchers.js";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

// Ensure correct path handling for ESM environments
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();

// Database connection (no changes if this worked before)
export const conection = mariadb.createPool({
  host: "api.offers.com.offerscard.ge",
  user: "goldenst_babutsidze",
  password: "Babutsidze123",
  database: "goldenst_babutsidze",
  port: "3306",
});

app.use(
  cors({
    origin: [
      "https://offerscard.ge",
      "https://www.offerscard.ge", 
      "https://card.check.com.offerscard.ge",
      "https://admin.offers.com.offerscard.ge",
      "http://localhost:5173",
    ],
    credentials: true,
  })
);

app.use(express.json());

// Serve static files from the "uploads" directory
app.use("/uploads", express.static(join(__dirname, "uploads")));

// Disabling cache for all requests
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});

// API Routes (as previously)
app.use("/api/users", usersRouter);
app.use("/api/auth", authRouter);
app.use("/api/admin", fromAdminRouter);
app.use("/api/faq", faqRouter);
app.use("/api/vouchers", voucherRouter);

// Server listener
app.listen(PORT, () => {
  console.log(`Server started on port ${PORT}`);
});
