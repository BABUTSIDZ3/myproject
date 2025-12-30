import express from "express";
import { queryDatabase } from "../utils/functions.js";

const faqRouter = express.Router();

faqRouter.post("/", async (req, res) => {
  const faqQuery = `SELECT question, answer FROM faq`;
  try {
    const result = await queryDatabase(faqQuery);
    res.send(result);
  } catch (error) {
    res.status(500).send({ error: "An error occurred while fetching the FAQ" });
  }
});

export default faqRouter;
