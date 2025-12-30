import { conection } from "../app.js";

export const generateRandomString = () => {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < 15; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
};

// Function to handle database queries
export async function queryDatabase(sql, values) {
  let conn;
  try {
    conn = await conection.getConnection();
    const rows = await conn.query(sql, values);
    return rows;
  } catch (err) {
    console.error("Error executing SQL query:", err);
    throw err; // Re-throw the error for handling in the caller
  } finally {
    if (conn) conn.release(); // Ensure the connection is released back to the pool
  }
}
 
 
