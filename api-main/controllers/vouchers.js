import express from "express";
import { queryDatabase } from "../utils/functions.js";
import path from "path";
import { log } from "console";

const voucherRouter = express.Router();

voucherRouter.get("/getfrommodal/:id", async (req, res) => {
  const getQuery = `SELECT * FROM voucher_offers WHERE voucher_id = ?`;
  const { id } = req.params;

  try {
    const response = await queryDatabase(getQuery, [id]);

    const updatedResponse = response.map((offer) => ({
      ...offer,
      photo_path: `${req.protocol}://${req.get("host")}/uploads/${path.basename(
        offer.photo_path
      )}`,
    }));

    res.json(updatedResponse); // აბრუნებს JSON-ს სწორი ბმულებით
  } catch (error) {
    console.error("Database error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

 

voucherRouter.post("/vouchers", async (req, res) => {
  const { type, city } = req.body;

  // Check if the city parameter is a string
  if (typeof city !== "string") {
    return res.status(400).send({ error: "Invalid city format." });
  }

  // Use JSON_CONTAINS to check if the city is in the JSON array
  const getQuery = `
    SELECT * FROM voucher_info
    WHERE type = ? AND JSON_CONTAINS(city, JSON_QUOTE(?), '$')
  `;

  try {
    const vouchers = await queryDatabase(getQuery, [type, city]);

    const updatedVouchers = await Promise.all(
      vouchers.map(async (voucher) => {
        const photoQuery = `SELECT photo_path FROM voucher_photos WHERE voucher_id = ?`;
        const photos = await queryDatabase(photoQuery, [voucher.id]);

        return {
          ...voucher,
          photos: photos.map(
            (photo) =>
              `${req.protocol}://${req.get("host")}/uploads/${path.basename(
                photo.photo_path
              )}`
          ),
        };
      }) 
    );

    res.send(updatedVouchers);
  } catch (error) {
    console.error("Error fetching vouchers:", error);
    res.status(500).send("Server error");
  }
});


voucherRouter.post("/check", async (req, res) => {
  const { type } = req.body;

  // Query to get cities from the `city` column
  const getQuery = `SELECT city FROM voucher_info WHERE type=?`;

  try {
    const result = await queryDatabase(getQuery, [type]);

    // Combine all JSON strings into one array
    const allCities = result.flatMap((row) => {
      try {
        // Parse JSON string into an array
        return JSON.parse(row.city) || [];
      } catch (e) {
        console.error("Error parsing JSON:", e);
        return [];
      }
    });

    // Deduplicate city names
    const uniqueCities = Array.from(new Set(allCities));

    // Send the array of unique cities
    res.send(uniqueCities);
  } catch (error) {
    console.error("Error fetching cities:", error);
    res.status(500).send({ error: "An error occurred while fetching cities." });
  }
});


 voucherRouter.get("/top", async (req, res) => {
   const getquery = `
    SELECT * FROM voucher_info
    ORDER BY salecount DESC
    LIMIT 20
  `;

   try {
     const result = await queryDatabase(getquery);

     const vouchersWithPhotos = await Promise.all(
       result.map(async (voucher) => {
         const photoQuery = `SELECT photo_path FROM voucher_photos WHERE voucher_id = ?`;
         const photos = await queryDatabase(photoQuery, [voucher.id]);

         return {
           ...voucher,
           photos: photos.map(
             (photo) =>
               `${req.protocol}://${req.get("host")}/uploads/${path.basename(
                 photo.photo_path
               )}`
           ),
         };
       })
     );

     res.send(vouchersWithPhotos);
   } catch (error) {
     console.error("Error fetching vouchers:", error);
     res.status(500).send("Server error");
   }
 });


voucherRouter.post("/use", async (req, res) => {
  try {
    const { code, password } = req.body;

    const findUserQuery = `SELECT id FROM users WHERE voucher_code = ?`;
    const [userResult] = await queryDatabase(findUserQuery, [code]);

    if (!userResult) {
      return res
        .status(400)
        .send({ message: "მომხმარებელი ვერ მოიძებნა ამ კოდით" });
    }

    const userId = userResult.id;

    const findObjQuery = `SELECT id FROM voucher_info WHERE password = ?`;
    const [objResult] = await queryDatabase(findObjQuery, [password]);

    if (!objResult) {
      return res
        .status(400)
        .send({ message: "ვაუჩერის ობიექტი ვერ მოიძებნა ამ პაროლით" });
    }

    const objectId = objResult.id;

    const findUseQuery = `SELECT * FROM usement WHERE userId = ? AND objectId = ?`;
    const [useResult] = await queryDatabase(findUseQuery, [userId, objectId]);

    if (useResult) {
      if (useResult.count >= 5) {
        return res
          .status(400)
          .send({
            message:
              "მომხმარებელმა ამ ობიექტთან ვაუჩერის გამოყენების ლიმიტი ამოწურა",
          });
      }

      const updateQuery = `UPDATE usement SET count = count + 1 WHERE userId = ? AND objectId = ?`;
      await queryDatabase(updateQuery, [userId, objectId]);
      return res.send({ message: "ბარათის გამოყენება წარმატებით მოხდა" });
    } else {
      const insertQuery = `INSERT INTO usement (userId, objectId, count) VALUES (?, ?, 1)`;
      await queryDatabase(insertQuery, [userId, objectId]);
      return res.send({ message: "ბარათის გამოყენება წარმატებით მოხდა" });
    }
  } catch (error) {
    console.error("შეცდომა /use როუტში:", error);
    res.status(500).send({ message: "სერვერის შეცდომა" });
  }
});







voucherRouter.post("/find", async (req, res) => {
  try {
    const { code, password } = req.body;

    // მოძებნე მომხმარებლის ID
    const findUserQuery = `SELECT id FROM users WHERE voucher_code = ?`;
    const [userResult] = await queryDatabase(findUserQuery, [code]);

    if (!userResult) {
      return res.status(400).send("მომხმარებელი ვერ მოიძებნა ამ კოდით");
    }

    const userId = userResult.id;

    // მოძებნე ობიექტის ID
    const findObjQuery = `SELECT id FROM voucher_info WHERE password = ?`;
    const [objResult] = await queryDatabase(findObjQuery, [password]);

    if (!objResult) {
      return res.status(400).send("ვაუჩერის ობიექტი ვერ მოიძებნა ამ პაროლით");
    }

    const objectId = objResult.id;

    // მოძებნე გამოყენების ისტორია
    const findUseQuery = `SELECT * FROM usement WHERE userId = ? AND objectId = ?`;
    const [useResult] = await queryDatabase(findUseQuery, [userId, objectId]);

    if (!useResult) {
      // ჩანაწერი არ არსებობს, ვაუჩერი აქტიურია
      return res.send("ბარათი აქტიურია");
    }

    if (useResult.count < 5) {
      // ჯერ კიდევ აქვს გამოყენების შესაძლებლობა
      return res.send("ბარათი აქტიურია");
    } else {
      // გადააჭარბა ლიმიტს
      return res.status(400).send("ამ ობიექტთან უკვე გადააჭარბე ლიმიტს");
    }
  } catch (error) {
    console.error("შეცდომა /find როუტში:", error);
    res.status(500).send("სერვერის შეცდომა");
  }
});







voucherRouter.post("/login", async (req, res) => {
  const { pass } = req.body;
  const getInfoQuerry = "SELECT * FROM voucher_info WHERE password=?";
  const gotInfo = await queryDatabase(getInfoQuerry, [pass]);
  
  if (gotInfo[0]) {
    res.send(gotInfo[0]);
  } else {
    res.status(400).send("პაროლი არასწორია");
  }
});

voucherRouter.get("/", async (req, res) => {
  try {
    // Fetch all vouchers from the database
    const getQuery = `SELECT * FROM voucher_info`;
    const result = await queryDatabase(getQuery);

    // Extract types and filter unique ones
    const uniqueTypes = [...new Set(result.map((voucher) => voucher.type))];

    // Send the array of unique types
    res.send(uniqueTypes);
  } catch (error) {
    // Handle errors
    res
      .status(500)
      .send({ error: "An error occurred while fetching voucher types." });
  }
});


export default voucherRouter;
