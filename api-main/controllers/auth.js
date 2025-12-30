import express from "express";
import { queryDatabase } from "../utils/functions.js";
import { saltrounds } from "../utils/config.js";
import nodemailer from "nodemailer";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

const authRouter = express.Router();

const generateReferralCode = () => {
  const digits = "0123456789";
  let referralCode = "5"; // Start with 5 as per your requirement
  for (let i = 0; i < 9; i++) {
    referralCode += digits[Math.floor(Math.random() * digits.length)];
  }
  return referralCode;
};

const isReferralCodeUnique = async (code) => {
  const existingCode = await queryDatabase(
    `SELECT id FROM users WHERE referralCode = ?`,
    [code]
  );
  return existingCode.length === 0;
};
authRouter.post("/register", async (req, res) => {
  try {
    let { username, password, email, referralCode, promo_code } =
      req.body;

    // Hash password using bcrypt
    const passwordHash = await bcrypt.hash(password, Number(saltrounds));
    let discount = 0;

    // Check if username is already taken
    const existingUserName = await queryDatabase(
      `SELECT id FROM users WHERE username = ?`,
      [username]
    );
    if (existingUserName.length) {
      return res
        .status(400)
        .json(
        
             "სახელი უკვე გამოყენებულია"
        );
    }

    // Check if email is already taken
    const existingUserEmail = await queryDatabase(
      `SELECT id FROM users WHERE email = ?`,
      [email]
    );
    if (existingUserEmail.length) {
      return res
        .status(400)
        .json(
         "მეილი უკვე გამოყენებულია"
        );
    }

    // Generate a unique 10-digit referral code
    let uniqueReferralCode = generateReferralCode();
    while (!(await isReferralCodeUnique(uniqueReferralCode))) {
      uniqueReferralCode = generateReferralCode();
    }

    // Initialize referrer as null
    let referrer = null;

    // Check if there's a referrer and update their balance if referralCode matches
   if (referralCode) {
     const findReferrerQuery = `SELECT id, sub_date FROM users WHERE referralCode = ?`;
     const referrerResult = await queryDatabase(findReferrerQuery, [
       referralCode,
     ]);

     if (referrerResult.length > 0) {
       const referrer = referrerResult[0].id;
       const currentSubDate = new Date(referrerResult[0].sub_date);

       // ➕ 1 კვირის დამატება
       const extendedDate = new Date(currentSubDate);
       extendedDate.setDate(extendedDate.getDate() + 7);

       // ფორმატირება MySQL-სთვის 'YYYY-MM-DD HH:mm:ss'
       const formatDate = (date) => {
         const pad = (n) => (n < 10 ? "0" + n : n);
         return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
           date.getDate()
         )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
           date.getSeconds()
         )}`;
       };

       const formattedDate = formatDate(extendedDate);

       // ბაზის განახლება
       const updateQuery = `UPDATE users SET sub_date = ? WHERE id = ?`;
       await queryDatabase(updateQuery, [formattedDate, referrer]);
     } else {
       return res.status(400).json("მოწვევის კოდი არასოწრია");
     }
   }

    // Check if promo_code is valid
        const checkQuery = `SELECT promo_code FROM promo_codes`;
        const result = await queryDatabase(checkQuery);

        // Transform the result into an array of promo codes
        const promoCodes = result.map((item) => item.promo_code);
  
    const isPromoCodeValid = promoCodes.includes(promo_code);

    if (!isPromoCodeValid && promo_code) {
      return res
        .status(400)
        .json("არასწორი პრომო კოდი");
    }

    // If promo code is valid, apply discount
    if (isPromoCodeValid) {
      discount = 1;
      const promoQuerry=`UPDATE promo_codes SET count=count+1 WHERE promo_code=?`
      await queryDatabase(promoQuerry, [promo_code]);
    }

    // Insert new user into the database
    const sql_query = `INSERT INTO users (username, password, email, referralCode, referrer, discount,promo_code)
          VALUES (?, ?, ?, ?, ?, ?,?)`;
    const results = await queryDatabase(sql_query, [
      username,
      passwordHash,
      email,
      uniqueReferralCode,
      referrer,
      discount,
      promo_code,
    ]);

    // Return successful response
    res.status(201).json({
      result: {
        id: parseInt(results.insertId),
        username,
        email,
        referralCode: uniqueReferralCode,
      },
      message:
        "თქვენ გაიარეთ რეგისტრაცია",
    });
  } catch (error) {
    console.error("Error:", error.message);
    res.status(500).json({ message: error.message });
  }
});
 
  
// Verify After Registration
authRouter.post("/register/verify", async (req, res) => {
  try {
    const { email } = req.body;
    const findUserQuery = `SELECT id FROM users WHERE email = ?`;
    const result = await queryDatabase(findUserQuery, [email]);

    if (result.length) {
      const randomVerificationNumber =
        Math.floor(100000 + Math.random() * 900000) + result[0].id.toString();
      const transporter = nodemailer.createTransport({
        host: "mail.offerscard.ge",
        port: 465, // or 465 for secure connection
        secure: true, // true for 465, false for other ports
        auth: {
          user: "team@offerscard.ge",
          pass: "Babutsidze123",
        },
        tls: {
          rejectUnauthorized: false,
        },
      });
      const mailOptions = {
        from: "team@offerscard.ge",
        to: email,
        subject: "verify your email",
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <h2 style="color: #0056b3;">Email Verification</h2>
            <p>Hello,</p>
            <p>Please use the verification number below to verify your email address:</p>
            <div style="padding: 10px; background-color: #f2f2f2; text-align: center; border-radius: 5px; margin: 20px 0;">
              <span style="font-size: 24px; font-weight: bold;">${randomVerificationNumber}</span>
            </div>
            <p>If you did not request this, please ignore this email.</p>
            <p>Thank you,</p>
            <p>The Offers Card  Team</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
            <p style="font-size: 12px; color: #999;">This email was sent to ${email}. If you did not request this, please contact our support.</p>
          </div>
        `,
      };
      const updateQuery = `UPDATE users SET verificationnumber = ? WHERE email = ?`;
      await queryDatabase(updateQuery, [randomVerificationNumber, email]);

      try {
        await transporter.sendMail(mailOptions);
        res.send(
        "მეილი წარმატებით გაიგზავნა"
        );
      } catch (error) {
        res.status(500).send(error.message);
      }
    } else {
      res
        .status(404)
        .send("მეილი ვერ მოიძებნა");
    }
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});


// Verify with Code
authRouter.put("/register/verify", async (req, res) => {
  try {
    const { verificationnumber } = req.body;
    const findUserQuery = `SELECT id FROM users WHERE verificationnumber = ?`;
    const result = await queryDatabase(findUserQuery, [verificationnumber]);
    if (result.length) {
      const updateQuery = `UPDATE users SET verifyed = "true", verificationnumber = NULL WHERE id = ?`;
      await queryDatabase(updateQuery, [result[0].id]);
      res.send(
       "ვერიფიკაცია წარმატებით გაიარეთ"
      );
    } else {
      res
        .status(404)
        .send(
        "ვერიფიკაციის კოდი არასწორია"
        );
    }  
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});

authRouter.post("/login", async (req, res) => {
  try {
    const { usernameOrEmail, password } = req.body;
    const findUserQuery = `
      SELECT id, token, verifyed, username, password, email, subscription, voucher_code FROM users
      WHERE username = ? OR email = ?`;
    const result = await queryDatabase(findUserQuery, [
      usernameOrEmail,
      usernameOrEmail,
    ]);

    if (result.length) {
      const user = result[0];

      if (!user.verifyed) {
        return res.json({
          status:
           "თქვენ არ გაქვთ ვერიფიკაცია გავლილი",
          token: user.token,
          email: user.email,
        });
      }

      const passwordCorrect = await bcrypt.compare(password, user.password);
      if (passwordCorrect) {
        const token = jwt.sign({ username: user.username }, saltrounds);
        const updateTokenQuery = `UPDATE users SET token = ? WHERE id = ?`;
        await queryDatabase(updateTokenQuery, [token, user.id]);
        res.json({ token });
      } else {
        res
          .status(401)
          .send(
            "არასწორი სახელი ან პაროლი"
          );
      }
    } else {
      res
        .status(401)
        .send(
          'არასწორი სახელი ან პაროლი'
        );
    }
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});

////////////FORGOT PASSWORD/////////////////
authRouter.post("/forgotpassword", async (req, res) => {
  try {
    // Destructure request body
    const { email} = req.body;

    // Check if email exists in the database
    const findUserQuery = `SELECT id FROM users WHERE email = ?`;
    const result = await queryDatabase(findUserQuery, [email]);

    if (result[0]) {
      // Generate a random verification number
      const randomVerificationNumber =
        Math.floor(100000 + Math.random() * 900000) + result[0].id.toString();

      // Update the verification number in the database
      const updateQuery = `UPDATE users SET passverificationnumber = ? WHERE email = ?`;
      await queryDatabase(updateQuery, [randomVerificationNumber, email]);

   const transporter = nodemailer.createTransport({
     host: "mail.offerscard.ge",
     port: 465, // or 465 for secure connection
     secure: true, // true for 465, false for other ports
     auth: {
       user: "team@offerscard.ge",
       pass: "Babutsidze123",
     },
     tls: {
       rejectUnauthorized: false,
     },
   });
      const mailOptions = {
        from: "team@offerscard.ge",
        to: email,
        subject: "verify your email",
        html: `
                    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
                        <h2 style="color: #0056b3;">Password Reset Verification</h2>
                        <p>Hello,</p>
                        <p>We received a request to reset your password. Please use the verification number below to proceed:</p>
                        <div style="padding: 10px; background-color: #f2f2f2; text-align: center; border-radius: 5px; margin: 20px 0;">
                            <span style="font-size: 24px; font-weight: bold;">${randomVerificationNumber}</span>
                        </div>
                        <p>If you did not request a password reset, please ignore this email.</p>
                        <p>Thank you,</p>
                        <p>The Offers Card Team</p>
                        <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
                        <p style="font-size: 12px; color: #999;">This email was sent to ${email}. If you did not request this, please contact our support.</p>
                    </div>
                `,
      };

      await transporter.sendMail(mailOptions);

      res.send("მეილი წარმატებით გაიგზავნა");
    } else {
      res.status(404).send("მეილი ვერ მოიძებნა");
    }
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});

authRouter.put("/forgotpassword", async (req, res) => {
  try {
    // Destructure request body
    const { verificationCode, newPassword} = req.body;
    // Hash the new password
    const passwordHash = await bcrypt.hash(newPassword, Number(saltrounds));

    // Check if the verification code exists in the database
    const findUserQuery = `SELECT id FROM users WHERE passverificationnumber = ?`;
    const result = await queryDatabase(findUserQuery, [verificationCode]);

    if (result[0]) {
      // Update the password and clear the verification code in the database
      const updateQuery = `UPDATE users SET password = ?, passverificationnumber = NULL WHERE passverificationnumber = ?`;
      await queryDatabase(updateQuery, [passwordHash, verificationCode]);

      res.send("პაროლი წარმატებით განახლდა");
    } else {
      res.status(404).send("ვერიფიკაციის კოდი არასწორია");
    }
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});
export default authRouter;
