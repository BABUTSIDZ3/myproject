import express, { query } from "express";
import { generateRandomString, queryDatabase } from "../utils/functions.js";
import multer from "multer";
import path from "path";
import sharp from "sharp";
import { log } from "console";

const fromAdminRouter = express.Router();
const everyTwoHour = async () => {
  const getQuery = `SELECT id, voucher_code FROM users`;
  const result = await queryDatabase(getQuery);

  // Filter out null and empty voucher codes
  const validVouchers = result.filter(
    (voucher) => voucher.voucher_code !== null && voucher.voucher_code !== ""
  );

  // Loop through each valid voucher to generate a unique code and update it
  for (let voucher of validVouchers) {
    let code;
    let isUnique = false;
    const maxAttempts = 100; // Define a reasonable maximum number of attempts
    let attempts = 0;

    // Try to generate a unique voucher code
    while (!isUnique && attempts < maxAttempts) {
      code = generateRandomString(); // Function to generate random voucher code
      const codeCheckQuery = `SELECT id FROM users WHERE voucher_code = ?`;
      const codeCheckResult = await queryDatabase(codeCheckQuery, [code]);

      // If the generated code is not found in the database, mark it as unique
      if (codeCheckResult.length === 0) {
        isUnique = true;
      }
      attempts++;
    }

    if (!isUnique) {
      console.error(
        `Failed to generate a unique voucher code for user with ID ${voucher.id} after ${maxAttempts} attempts.`
      );
      continue; // Skip to the next user if a unique code cannot be generated
    }

    // Update the voucher code in the database for this user
    const updateQuery = `UPDATE users SET voucher_code = ? WHERE id = ?`;
    await queryDatabase(updateQuery, [code, voucher.id]);

    console.log(`Updated voucher code for user ID ${voucher.id}: ${code}`);
  }

  console.log("Voucher codes updated successfully.");
};

// Call the function every 3 hours (3 hours = 3 * 60 * 60 * 1000 milliseconds)
setInterval(async () => {
  try {
    console.log("Running voucher update...");
    await everyTwoHour();
  } catch (error) {
    console.error("Error updating voucher codes:", error);
  }
}, 3 * 60 * 60 * 1000); // 3 hours in milliseconds


 

fromAdminRouter.post('/promo-transaction',async (req,res)=>{
  const {email}=req.body
  const updatequerry=`UPDATE promo_codes SET count=0 WHERE email=?`
 await queryDatabase(updatequerry,[email])
  res.send('განახლდა წარმატებით')
})

fromAdminRouter.post('/promos',async(req,res)=>{
  const getquerry = `SELECT * FROM promo_codes WHERE count!=0`;
  const result = await queryDatabase(getquerry)
  res.send(result);
})

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/"); // Change to 'uploads' folder
  },
  filename: (req, file, cb) => {
    const uniqueName =
      Date.now() +
      "-" +
      Math.round(Math.random() * 1e9) +
      path.extname(file.originalname);
    console.log(`Storing file as: ${uniqueName}`);
    cb(null, uniqueName);
  },
});

const upload = multer({ storage });

fromAdminRouter.post(
  "/add-voucher",
  upload.array("photos", 10), // Accept multiple photos (up to 10)
  async (req, res) => {
    try {
      const { type, name, discount, link, description, city, obj_desc } =
        req.body;
      const serializedCities = JSON.stringify(city);
      const pass1 = generateRandomString();
      const pass2 = generateRandomString();
      const pass3 = generateRandomString();
      const pass = pass1 + name + pass2 + name + pass3;
  
      // Insert voucher info into DB
      const insertQuery = `
      INSERT INTO voucher_info (object_name, type, discount, link, password, description, city, obj_desc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `;
      const result = await queryDatabase(insertQuery, [
        name,
        type,
        discount,
        link,
        pass,
        description,
        serializedCities,
        obj_desc,
      ]); 

      const voucherId = result.insertId;
      console.log(`Voucher ID created: ${voucherId}`);

      // If files are uploaded, process and compress each image
      if (req.files && req.files.length > 0) {
        const photoInsertQuery = `INSERT INTO voucher_photos (voucher_id, photo_path) VALUES (?, ?)`;

        for (const file of req.files) {
          const compressedFilename = `compressed-${file.filename}`; // Generate new filename for compressed image
          const outputFilePath = `uploads/${compressedFilename}`;
          console.log(
            `Processing image: ${file.filename}, temp path: ${file.path}`
          );

          // Compress and resize the image using sharp
          await sharp(file.path)
            .jpeg({ quality: 80 }) // Use lower quality to compress
            .toFile(outputFilePath);

          // Insert the photo path into the database
          const relativePhotoPath = `/uploads/${compressedFilename}`;
          console.log(
            `Inserting compressed image into DB: ${relativePhotoPath}`
          );
          await queryDatabase(photoInsertQuery, [voucherId, relativePhotoPath]);
        }
      }

      res.send("success");
    } catch (err) {
      console.error(`Error during upload: ${err.message}`);
      res.status(500).send(err.message);
    }
  }
);

fromAdminRouter.get('/vouchers',async(req,res)=>{
  const getquerry='SELECT * FROM voucher_info'
  const vouchers=await queryDatabase(getquerry);
  res.send(vouchers)
})

const discountStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    const uniqueName =
      "discount-" +
      Date.now() +
      "-" +
      Math.round(Math.random() * 1e9) +
      path.extname(file.originalname);
    cb(null, uniqueName);
  },
});

const discountUpload = multer({ storage: discountStorage });

fromAdminRouter.post(
  "/add-voucher-discount",
  discountUpload.single("photo"), // ერთი ფოტო
  async (req, res) => {   
    try {
      const { voucher_id, discount } = req.body;

      if (!voucher_id || !discount || !req.file) {
        return res.status(400).send("All fields are required");
      }

      const compressedFilename = `compressed-${req.file.filename}`;
      const outputFilePath = `uploads/${compressedFilename}`;

      // Compress with sharp
      await sharp(req.file.path).jpeg({ quality: 80 }).toFile(outputFilePath);

      const relativePhotoPath = `/uploads/${compressedFilename}`;

      const insertQuery = `
        INSERT INTO voucher_offers (voucher_id, discount, photo_path)
        VALUES (?, ?, ?)
      `;
      await queryDatabase(insertQuery, [
        voucher_id,
        discount,
        relativePhotoPath,
      ]);

      res.send("discount saved successfully");
    } catch (err) {
      console.error("Error saving voucher discount:", err.message);
      res.status(500).send("Internal server error");
    }
  }
);
  

fromAdminRouter.post("/login", async (req, res) => {
  const { pass } = req.body;
  const passquerry = `SELECT pass FROM admin`;
  const passfromBack = await queryDatabase(passquerry);
  if (pass == passfromBack[0].pass) {
    res.send(passfromBack[0].pass);
  } else {
    res.send("incorrect");
  }
});

fromAdminRouter.post("/gift-cards", async (req, res) => {
  const { email } = req.body;
  const updateQuerry = `UPDATE users SET gift_card_id=0 WHERE email=?`;
  await queryDatabase(updateQuerry, [email]);
  res.send("succesfully updated");
});

fromAdminRouter.get("/gift-cards", async (req, res) => {
  const getUsersInfoQuery = `SELECT u.gift_card_id, u.email, m.product_name 
                              FROM users u 
                              INNER JOIN market m ON u.gift_card_id = m.id 
                              WHERE u.gift_card_id != 0`;
  const result = await queryDatabase(getUsersInfoQuery);

  res.send(result);
});

fromAdminRouter.get('/check',async(req,res)=>{
  const userquerry=`SELECT sub_date FROM users`
  const response=await queryDatabase(userquerry)

console.log(response);
})




// fromAdminRouter.post("/registration", async (req, res) => {
//   try {
//     const today = new Date();
//     const day = checkZero(today.getDate() + "");
//     const month = checkZero(today.getMonth() + 1 + "");
//     const year = today.getFullYear() + "";
//     const hour = checkZero(today.getHours() + "");
//     const minutes = checkZero(today.getMinutes() + "");
//     const seconds = checkZero(today.getSeconds() + "");
//     const date = `${day}/${month}/${year} ${hour}:${minutes}:${seconds}`;

//     function checkZero(data) {
//       return data.length === 1 ? "0" + data : data;
//     }

//     const { email } = req.body;
//     const referrerQuery = `SELECT referrer FROM users WHERE email=?`;
//     const referrer = await queryDatabase(referrerQuery, [email]);

//     if (referrer[0]?.referrer && referrer[0]?.referrer !== undefined) {
//       // Fetch the current subdate for the referrer
//       const getSubdateQuery = `SELECT subdate FROM users WHERE id=?`;
//       const subdateResult = await queryDatabase(getSubdateQuery, [
//         referrer[0]?.referrer,
//       ]);

//       // Add one week to the current subdate
//       let currentSubdate = new Date(subdateResult[0].subdate);
//       let newSubdate = new Date(currentSubdate);
//       newSubdate.setDate(currentSubdate.getDate() + 7); // Add 7 days

//       // Update the referrer's subdate with the new value
//       const updateSubdateQuery = `UPDATE users SET subdate=? WHERE id=?`;
//       await queryDatabase(updateSubdateQuery, [
//         newSubdate,
//         referrer[0]?.referrer,
//       ]);

//       // Insert notification for the referrer
//       const getUserQuery = `SELECT id FROM users WHERE id=?`;
//       const userResult = await queryDatabase(getUserQuery, [
//         referrer[0]?.referrer,
//       ]);
//       const insertNotificationQuery = `INSERT INTO notifications (date,notification, userId) VALUES (?, ?,?)`;

//       await queryDatabase(insertNotificationQuery, [
//         date,
//         "თქვენი მოწვევის კოდით დარეგისტრირდა მომხმარებელი ჩვენს გვერდზე და თქვენ მიიღეთ დამატებით 1 კვირიანი ულიმიტო ვაუჩერი",
//         userResult[0].id,
//       ]);
//     }

//     const transactionQuery = `INSERT INTO transactions (amount, user_email, date, transaction_info) VALUES (?, ?, ?,?)`;
//     const updateQuery = `UPDATE users SET  subscription=? WHERE email=?`;

//     const result = await queryDatabase(updateQuery, [ 1, email]);
//     if (result.affectedRows === 0) {
//       return res.status(400).send("No user found or no changes made");
//     } else {
//       // Generate unique voucher code
//       let code;
//       let isUnique = false;

//       while (!isUnique) {
//         code = generateRandomString();
//         const checkCodeQuery = `SELECT id FROM users WHERE voucher_code = ?`;
//         const codeResult = await queryDatabase(checkCodeQuery, [code]);

//         // If no result is found, the code is unique
//         if (codeResult.length === 0) {
//           isUnique = true;
//         }
//       }

//       const subscriptionDate = new Date();
//       const updateSubQuery = `UPDATE users SET subdate=?, voucher_code=? WHERE email=?`;
//       await queryDatabase(updateSubQuery, [subscriptionDate, code, email]);

//       await queryDatabase(transactionQuery, [
//         5,
//         email,
//         date,
//         "რეგისტრაცია"
//       ]);
//       res.send("Updated successfully");
//     }
//   } catch (error) {
//     res.status(400).send(error.message);
//   }
// });


export default fromAdminRouter;
