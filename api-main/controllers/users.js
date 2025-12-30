import express from "express";
import { generateRandomString, queryDatabase } from "../utils/functions.js";
import axios from "axios";
import { v4 as uuidv4 } from "uuid"; // იმპორტი uuidv4
import bodyParser from "body-parser";
import cron from "node-cron";

const usersRouter = express.Router();
usersRouter.use(bodyParser.json());
const clientId = "10001011";
const clientSecret = "gPqqO369pRff";

export async function chargeRecurringBOG({ cardToken, amount, parentOrderId }) {
  try {
    const tokenRes = await axios.post(
      "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token",
      new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );

    const accessToken = tokenRes.data.access_token;

    try {
      try {
        const cardRes = await axios.get(
          `https://api.bog.ge/payments/v1/ecommerce/cards/${parentOrderId}`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
          }
        );
        console.log("Card info:", cardRes.data);
      } catch (error) {
        console.error(
          "Error fetching card info:",
          error.response?.data || error.message
        );
      }

      const orderRes = await axios.post(
        `https://api.bog.ge/payments/v1/ecommerce/orders/${parentOrderId}/subscribe`,
        {
          card_token: cardToken,
          external_order_id: uuidv4(),
          callback_url:
            "https://api.offers.com.offerscard.ge/api/users/bog-auto-callback",
          purchase_units: {
            currency: "GEL",
            total_amount: amount,
            basket: [
              {
                quantity: 1,
                unit_price: amount,
                product_id: "subscription-basic",
              },
            ],
          },
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        }
      );

      console.log("Recurring charge response:", orderRes.data);
      return orderRes.data;
    } catch (error) {
      console.error(
        "Error in recurring charge:",
        error.response?.data || error.message
      );
      return { error: "Something went wrong, please try again!" };
    }
  } catch (error) {
    console.error(
      "Error in recurring charge:",
      error.response?.data || error.message
    );
    throw error;
  }
}

usersRouter.post("/bog-auto-callback", async (req, res) => {
  console.log("⚙️ BOG Auto Callback received:");
  console.log(JSON.stringify(req.body, null, 2));

  const body = req.body.body;

  const extracted = {
    externalOrderId: body?.external_order_id,
    status: body?.order_status?.key,
    payerIdentifier: body?.payment_detail?.payer_identifier,
    transactionId: body?.payment_detail?.transaction_id,
    paymentAmount: body?.purchase_units?.transfer_amount,
    currencyCode: body?.purchase_units?.currency_code,
    cardToken: body?.payment_detail?.pg_trx_id,
    parentOrderId: body?.payment_detail?.parent_order_id,
  };

  console.log("📦 Extracted (Auto Payment):", extracted);
  console.log("🧾 Parent Order ID:", extracted.parentOrderId);

  if (!extracted.externalOrderId || !extracted.parentOrderId) {
    console.error("❌ Missing externalOrderId or parentOrderId");
    return res.status(400).send("Missing required identifiers");
  }

  try {
    const userQuery = `SELECT * FROM users WHERE order_id = ?`;
    const user = await queryDatabase(userQuery, [extracted.parentOrderId]);

    if (!user || user.length === 0) {
      console.error("❌ User not found for order_id");
      return res.status(404).send("User not found");
    }
    const statusLower = extracted.status?.toLowerCase();

    if (statusLower === "completed") {
      // წარმატებული გადახდა — განაახლე subscription და sub_date
      const currentDate = new Date();

      const shortParentOrderId = extracted.parentOrderId.substring(0, 10);
      const voucherCode = user[0].id + shortParentOrderId;
      const updateQuery = `
        UPDATE users 
        SET subscription = 1, sub_date = ?,voucher_code=?
        WHERE order_id = ?
      `;
      await queryDatabase(updateQuery, [
        currentDate,
        voucherCode,
        extracted.parentOrderId,
      ]);
      console.log(
        "✅ Payment successful — subscription activated & sub_date updated"
      );
    } else {
      // წარუმატებელი გადახდა — მხოლოდ subscription გადართე 0-ზე, sub_date არ შეცვალო
      const updateQuery = `
        UPDATE users 
        SET subscription = 0,
        WHERE order_id = ?
      `;
      await queryDatabase(updateQuery, [extracted.parentOrderId]);
      console.log(
        `⚠️ Payment failed (status: ${extracted.status}) — subscription disabled, sub_date untouched`
      );
    }

    return res.status(200).send("Auto-payment processed");
  } catch (error) {
    console.error("❌ Error in auto-payment callback:", error);
    return res.status(500).send("Internal server error");
  }
});

export async function createBOGOrder({ successUrl, failUrl, discount }) {
  try {
    // STEP 1: Get Access Token
    const tokenRes = await axios.post(
      "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token",
      new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }
    );

    const accessToken = tokenRes.data.access_token;
    const externalOrderId = uuidv4();

    // STEP 2: Create Order (first, before subscription)
    console.log("Creating Order with data:", {
      callback_url:
        "https://api.offers.com.offerscard.ge/api/users/bog-callback",
      external_order_id: externalOrderId,
      purchase_units: {
        currency: "GEL",
        total_amount: discount === 1 ? 13.99 : 19.99,
        basket: [
          {
            quantity: 1,
            unit_price: 1,
            product_id: "subscription-basic",
          },
        ],
      },
      redirect_urls: {
        fail: failUrl,
        success: successUrl,
      },
    });

    const orderRes = await axios.post(
      "https://api.bog.ge/payments/v1/ecommerce/orders",
      {
        callback_url:
          "https://api.offers.com.offerscard.ge/api/users/bog-callback",
        external_order_id: externalOrderId,
        purchase_units: {
          currency: "GEL",
          total_amount: discount === 1 ? 13.99 : 19.99,
          basket: [
            {
              quantity: 1,
              unit_price: 1,
              product_id: "subscription-basic",
            },
          ],
        },
        redirect_urls: {
          fail: failUrl,
          success: successUrl,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    const bogOrderId = orderRes.data.id;
    const redirectLink = orderRes.data._links?.redirect;

    // STEP 3: Call Subscriptions endpoint AFTER order creation
    console.log("Calling Subscriptions API with data:", {
      subscription_type: "basic",
      product_id: "subscription-basic",
    });

    const subResponse = await axios.put(
      `https://api.bog.ge/payments/v1/orders/${bogOrderId}/subscriptions`,
      {
        subscription_type: "basic",
        product_id: "subscription-basic",
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Idempotency-Key": uuidv4(),
        },
        validateStatus: () => true,
      }
    );

    console.log("Subscription response:", subResponse.status, subResponse.data);

    if (subResponse.status !== 202) {
      throw new Error(
        `Subscription failed: ${subResponse.status} - ${JSON.stringify(
          subResponse.data
        )}`
      );
    }

    // Final Return
    return {
      external_order_id: externalOrderId,
      redirect: redirectLink,
      bog_order_id: bogOrderId,
      accessToken,
    };
  } catch (error) {
    if (error.response) {
      console.error(
        "Error response from server:",
        error.response.status,
        error.response.data
      );
    } else if (error.request) {
      console.error("No response received:", error.request);
    } else {
      console.error("Request setup error:", error.message);
    }
    throw error;
  }
}
// 🎯 Endpoint to initiate BOG payment
// 🎯 Endpoint to initiate BOG payment
usersRouter.post("/bog-token", async (req, res) => {
  const { successUrl, failUrl, discount, userId } = req.body;
  console.log("Received BOG token request with:", req.body);

  if (!successUrl || !failUrl || discount == null || !userId) {
    return res.status(400).json({ error: "Missing required parameters" });
  }

  try {
    const { external_order_id, redirect } = await createBOGOrder({
      successUrl,
      failUrl,
      discount,
    });

    await queryDatabase(`UPDATE users SET external_order_id = ? WHERE id = ?`, [
      external_order_id,
      userId,
    ]);

    return res.json({
      redirect,
      order_id: external_order_id,
    });
  } catch (error) {
    return res.status(500).json({
      error: `Failed to create order: ${error.message}`,
      details: error.response?.data || {},
    });
  }
});

// ✅ BOG Callback Handler
usersRouter.use(express.json()); // To parse incoming JSON requests

// Helper function to get new BOG access token
async function getBOGToken() {
  const res = await axios.post(
    "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token",
    new URLSearchParams({
      grant_type: "client_credentials",
      client_id: "10001011", // გამოიყენე .env ან პირდაპირ clientId
      client_secret: "gPqqO369pRff",
    }),
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }
  );

  return res.data.access_token;
}

// ✅ BOG Callback Handler
usersRouter.post("/bog-callback", async (req, res) => {
  try {
    console.log("🔥 BOG Callback received:", req.body);

    const body = req.body.body;

    if (!body) {
      console.error("❌ Body is missing");
      return res.status(400).send("Invalid payload");
    }

    const extracted = {
      orderId: body.order_id,
      externalOrderId: body.external_order_id,
      status: body?.order_status?.key,
      payerIdentifier: body?.payment_detail?.payer_identifier,
      transactionId: body?.payment_detail?.transaction_id,
      paymentAmount: body?.purchase_units?.transfer_amount,
      currencyCode: body?.purchase_units?.currency_code,
      cardToken: body?.payment_detail?.pg_trx_id,
    };

    if (!extracted.externalOrderId || !extracted.orderId) {
      console.error("❌ Missing identifiers in the callback data");
      return res.status(400).send("Missing required order identifiers");
    }

    const isSuccess =
      body?.order_status?.key === "completed" &&
      body?.payment_detail?.code === "100";

    if (!isSuccess) {
      console.warn("❌ Payment was not successful", body?.order_status?.value);
      return res.status(400).send("Payment not completed");
    }

    const user = await queryDatabase(
      `SELECT * FROM users WHERE external_order_id = ?`,
      [extracted.externalOrderId]
    );

    if (!user || user.length === 0) {
      console.error(
        "❌ User not found for external_order_id:",
        extracted.externalOrderId
      );
      return res.status(404).send("User not found");
    }

    const updateQueries = [];

    if (extracted.cardToken) {
      updateQueries.push(
        queryDatabase(
          `UPDATE users SET card_token = ? WHERE external_order_id = ?`,
          [extracted.cardToken, extracted.externalOrderId]
        )
      );
    }

    updateQueries.push(
      queryDatabase(
        `UPDATE users SET order_id = ?, order_status = ?, transaction_id = ?, payer_identifier = ? WHERE external_order_id = ?`,
        [
          extracted.orderId,
          extracted.status,
          extracted.transactionId,
          extracted.payerIdentifier,
          extracted.externalOrderId,
        ]
      )
    );

    await Promise.all(updateQueries);

    // Card remembering after payment success
    try {
      const accessToken = await getBOGToken(); // Get a new token
      await rememberCard(extracted.orderId, accessToken); // Pass orderId (bog_order_id)
      console.log("✅ Card remembered successfully");
    } catch (rememberErr) {
      console.error(
        "❌ Error remembering card:",
        rememberErr?.response?.data || rememberErr.message
      );
    }

    console.log("✅ Callback processing finished");
    return res.status(200).send("✅ Payment processed successfully");
  } catch (error) {
    console.error("❌ Callback processing error:", error);
    return res.status(500).send("Internal server error");
  }
});

export async function rememberCard(orderId, accessToken) {
  try {
    const res = await axios.put(
      `https://api.bog.ge/payments/v1/orders/${orderId}/subscriptions`,
      {}, // 🔴 აუცილებელია ცარიელი body გააგზავნო ან საერთოდ არ გააგზავნო მეორე პარამეტრად
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Idempotency-Key": uuidv4(),
          "Content-Type": "application/json", // ეს შეიძლება არც იყოს საჭირო, მაგრამ ზიანი არ მიაყენებს
        },
      }
    );

    console.log("👉 Response from BOG rememberCard:", res.status, res.data);

    if (res.status === 202) {
      console.log("✅ Card remembered successfully by BOG");
    } else {
      console.warn("⚠️ Unexpected response:", res.status, res.data);
    }
  } catch (err) {
    console.error("❌ Error in rememberCard - FULL:", {
      status: err?.response?.status,
      data: err?.response?.data,
    });
    throw new Error("Error during request");
  }
}

cron.schedule("0 3 * * *", async () => {
  console.log("⏰ Daily recurring check started");

  const now = new Date();

  // 1. Auto subscription users
  const getAutoSubUsersQuery = `
    SELECT id, order_id, sub_date, discount, card_token, auto_sub
    FROM users
    WHERE auto_sub = 1
  `;

  const autoSubUsers = await queryDatabase(getAutoSubUsersQuery);

  const expiredAutoUsers = autoSubUsers.filter((user) => {
    const subDate = new Date(user.sub_date);
    const oneMonthLater = new Date(subDate);
    oneMonthLater.setMonth(subDate.getMonth() + 1);
    return now >= oneMonthLater;
  });

  for (const user of expiredAutoUsers) {
    const {
      card_token: cardToken,
      order_id: parentOrderId,
      discount,
      id,
    } = user;
    const amount = discount === 1 ? 13.99 : 19.99;

    try {
      await chargeRecurringBOG({ cardToken, amount, parentOrderId });
      console.log(`✅ Recurring charge triggered for user ${parentOrderId}`);

      // Delete from usement
      const deleteUsementQuery = `DELETE FROM usement WHERE userId = ?`;
      await queryDatabase(deleteUsementQuery, [id]);
      console.log(`🗑️ usement cleared for user ${id}`);
    } catch (error) {
      console.error(`❌ Error charging user ${parentOrderId}:`, error);
    }
  }

  // 2. Manual subscription users (no auto_sub) — deactivate subscription
  const getNonAutoSubUsersQuery = `
    SELECT id, sub_date
    FROM users
    WHERE auto_sub = 0 AND subscription = 1
  `;

  const nonAutoSubUsers = await queryDatabase(getNonAutoSubUsersQuery);

  const expiredManualUsers = nonAutoSubUsers.filter((user) => {
    const subDate = new Date(user.sub_date);
    const oneMonthLater = new Date(subDate);
    oneMonthLater.setMonth(subDate.getMonth() + 1);
    return now >= oneMonthLater;
  });

  for (const user of expiredManualUsers) {
    const updateQuery = `
      UPDATE users
      SET subscription = 0
      WHERE id = ?
    `;
    await queryDatabase(updateQuery, [user.id]);
    console.log(`🛑 Subscription cancelled for user ${user.id}`);

    // Delete from usement
    const deleteUsementQuery = `DELETE FROM usement WHERE userId = ?`;
    await queryDatabase(deleteUsementQuery, [user.id]);
    console.log(`🗑️ usement cleared for user ${user.id}`);
  }

  console.log("✅ Daily recurring check finished");
});


usersRouter.post("/check-discount", async (req, res) => {
  const { email } = req.body;

  try {
    const getQuery = `SELECT discount FROM users WHERE email = ?`;
    const result = await queryDatabase(getQuery, [email]);

    if (result.length === 0) {
      // No user found with the provided email
      return res.json({
        message: "მომხმარებელი ვერ მოიძებნა",
      });
    }

    // User found, check the discount
    const discount = result[0].discount;
    res.json({
      message:
        discount === 1
          ? "მომხმარებელს აქვს ფასდაკლება"
          : "მომხმარებელს არ აქვს ფასდაკლება",
    });
  } catch (error) {
    console.error("Error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
});

usersRouter.get("/registered_users", async (req, res) => {
  const registeredUsersQuery = `SELECT id FROM users WHERE subscription=1`;
  try {
    const result = await queryDatabase(registeredUsersQuery);

    // Extract ids into an array
    const userIds = result.map((user) => user.id);

    // Get the number of registered users
    const numberOfUsers = userIds.length;

    // Return the number in an array
    res.json([numberOfUsers]);
  } catch (error) {
    console.error("Error fetching registered users:", error);
    res
      .status(500)
      .json({ error: "An error occurred while fetching registered users" });
  }
});

usersRouter.post("/", async (req, res) => {
  const { token } = req.body;
  try {
    // Retrieve user data
    const sql_query = `SELECT * FROM users WHERE token = ?`;
    const data = await queryDatabase(sql_query, [token]);

    if (data[0]) {
      // Retrieve the email and subscription date
      const { email, subdate } = data[0];

      // Check if 1 month has passed since the subscription date
      const subscriptionDate = new Date(subdate);
      const currentDate = new Date();

      // Calculate the difference in months
      const monthsDifference =
        currentDate.getMonth() -
        subscriptionDate.getMonth() +
        12 * (currentDate.getFullYear() - subscriptionDate.getFullYear());

      // Get the last day of the current month
      const lastDayOfCurrentMonth = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        0
      ).getDate();

      // Check if a full month has passed, considering different month lengths
      const hasOneMonthPassed =
        monthsDifference > 1 ||
        (monthsDifference === 1 &&
          (currentDate.getDate() >= subscriptionDate.getDate() ||
            (subscriptionDate.getDate() > lastDayOfCurrentMonth &&
              currentDate.getDate() === lastDayOfCurrentMonth)));

      if (hasOneMonthPassed) {
        const updateUserQuery = `UPDATE users SET subscription = 0, voucher_code = null WHERE email = ?`;
        await queryDatabase(updateUserQuery, [email]);
      }

      // Prepare the response
      const response = {
        userData: data,
      };

      res.send(response);
    } else {
      res.send("User not found");
    }
  } catch (err) {
    res.send(err.message);
  }
});

// usersRouter.get("/", async (req, res) => {
//   try {
//     const sql_query = `SELECT * FROM users`;
//     const data = await queryDatabase(sql_query);
//     res.send(data);
//   } catch (err) {
//     res.send(err.message);
//   }
// });

usersRouter.post("/subscription", async (req, res) => {
  const { email } = req.body;

  try {
    // Fetch user balance
    const userQuery = `SELECT balance,discount,first_deposit,promo_code FROM users WHERE email=?`;
    const user = await queryDatabase(userQuery, [email]);

    if (user.length === 0) {
      return res.status(404).send("მომხმარებელი ვერ მოიძებნა");
    }

    const originalPrice = 19.99;
    const discountedPrice = originalPrice * 0.7;

    let price =
      user[0].discount == 1 ? discountedPrice.toFixed(2) : originalPrice;

    if (user[0].balance < price) {
      return res
        .status(403)
        .send(
          "თქვენ არ გაქვთ საკმარისი თანხა ბალანსზე გამოწერის გასაგრძელებლად"
        );
    }

    // Run the referrer logic without blocking the main code flow
    if (user[0].first_deposit == 1) {
      (async () => {
        try {
          const updatepromoquerry = `UPDATE promo_codes SET count=count+1 WHERE promo_code=?`;
          await queryDatabase(updatepromoquerry, [user[0].promo_code]);

          const updateDepoQuerry = `UPDATE users SET first_deposit=0 WHERE email=?`;
          await queryDatabase(updateDepoQuerry, [email]);
          const referrerQuery = `SELECT referrer FROM users WHERE email=?`;
          const referrer = await queryDatabase(referrerQuery, [email]);

          if (referrer[0]?.referrer) {
            // Fetch the current subdate for the referrer
            const getSubdateQuery = `SELECT subdate FROM users WHERE id=?`;
            const subdateResult = await queryDatabase(getSubdateQuery, [
              referrer[0]?.referrer,
            ]);

            // Add one week to the current subdate
            let currentSubdate = new Date(
              subdateResult[0]?.subdate || new Date()
            );
            let newSubdate = new Date(currentSubdate);
            newSubdate.setDate(currentSubdate.getDate() + 7);

            // Update the referrer's subdate
            const updateSubdateQuery = `UPDATE users SET subdate=? WHERE id=?`;
            await queryDatabase(updateSubdateQuery, [
              newSubdate,
              referrer[0]?.referrer,
            ]);
          }
        } catch (error) {
          console.error("Referrer logic error:", error);
        }
      })(); // Execute the async IIFE immediately
    }

    // Main subscription logic continues here
    let code;
    let isUnique = false;
    const maxAttempts = 100;
    let attempts = 0;

    while (!isUnique && attempts < maxAttempts) {
      code = generateRandomString(); // Generate voucher code
      const codeCheckQuery = `SELECT id FROM users WHERE voucher_code=?`;
      const result = await queryDatabase(codeCheckQuery, [code]);

      if (result.length === 0) {
        isUnique = true;
      }
      attempts++;
    }

    if (!isUnique) {
      console.error(
        "Failed to generate a unique voucher code after max attempts."
      );
      return res.status(500).send("Unable to generate a unique voucher code");
    }

    // Update the user's subscription
    const subscriptionDate = new Date();
    const updateQuery = `UPDATE users SET subscription=?, subdate=?, voucher_code=?, balance=balance-${price} WHERE email=?`;
    const updateResult = await queryDatabase(updateQuery, [
      1,
      subscriptionDate,
      code,
      email,
    ]);

    if (updateResult.affectedRows === 0) {
      return res.status(500).send("Failed to update subscription");
    }

    res.send("თქვენ წარმატებით გააგრძელეთ გამოწერა");
  } catch (error) {
    console.error("Error:", error);
    res.status(500).send("Internal Server Error");
  }
});

usersRouter.post("/on-auto-sub", async (req, res) => {
  const { email } = req.body;
  const updatequerry = `UPDATE users SET auto_sub=? WHERE email=?`;
  await queryDatabase(updatequerry, [1, email]);
  res.send("წარმატებით ჩაირთო ავტომატური გამოწერა");
});

usersRouter.post("/off-auto-sub", async (req, res) => {
  const { email } = req.body;
  const updatequerry = `UPDATE users SET auto_sub=? WHERE email=?`;
  await queryDatabase(updatequerry, [0, email]);
  res.send("წარმატებით გამოირთო ავტომატური გამოწერა");
});

export default usersRouter;
