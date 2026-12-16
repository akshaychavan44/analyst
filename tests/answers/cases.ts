import type { NumberCheck } from "../../src/lib/ask-core";

/**
 * The answer test set: 20 questions on the sample files in this folder, with answers worked out
 * by hand (outside the app), plus "trap" queries that are wrong on purpose and must be flagged.
 * Run with: npm run test:answers   (add -- --live to also ask the real AI; needs a Gemini key)
 */

export type Expect =
  | { kind: "value"; value: number }
  | { kind: "rows"; count: number }
  | { kind: "groups"; values: Record<string, number> };

export interface Case {
  question: string;
  /** A correct query, used to test the app's checks without calling the AI. */
  sql: string;
  checks: NumberCheck[];
  expect: Expect;
}

const c = (
  table: string,
  measure: NumberCheck["measure"],
  source_column = "",
  result_column = "",
  filter = "",
  group_by = "",
  result_group_column = "",
): NumberCheck => ({ table, measure, source_column, result_column, filter, group_by, result_group_column });

export const CASES: Case[] = [
  {
    question: "What is the total sales amount?",
    sql: `SELECT SUM(amount) AS total_sales FROM sales`,
    checks: [c("sales", "sum", "amount", "total_sales")],
    expect: { kind: "value", value: 4088300 },
  },
  {
    question: "How many orders are there?",
    sql: `SELECT COUNT(*) AS orders FROM sales`,
    checks: [c("sales", "count", "", "orders")],
    expect: { kind: "value", value: 60 },
  },
  {
    question: "Total sales by region",
    sql: `SELECT region, SUM(amount) AS total_sales FROM sales GROUP BY region ORDER BY total_sales DESC`,
    checks: [c("sales", "sum", "amount", "total_sales", "", "region", "region")],
    expect: { kind: "groups", values: { North: 1048100, South: 1189100, East: 783500, West: 1067600 } },
  },
  {
    question: "Show total sales by month",
    sql: `SELECT strftime(order_date, '%Y-%m') AS month, SUM(amount) AS total_sales FROM sales GROUP BY month ORDER BY month`,
    checks: [c("sales", "sum", "amount", "total_sales", "", `strftime(order_date, '%Y-%m')`, "month")],
    expect: { kind: "groups", values: { "2026-07": 431400, "2026-08": 594500, "2026-09": 1066800, "2026-10": 843900, "2026-11": 1151700 } },
  },
  {
    question: "How many orders per status?",
    sql: `SELECT status, COUNT(*) AS orders FROM sales GROUP BY status ORDER BY orders DESC`,
    checks: [c("sales", "count", "", "orders", "", "status", "status")],
    expect: { kind: "groups", values: { Delivered: 42, Pending: 10, Cancelled: 8 } },
  },
  {
    question: "What is the total amount of delivered orders?",
    sql: `SELECT SUM(amount) AS delivered_sales FROM sales WHERE lower(status) = 'delivered'`,
    checks: [c("sales", "sum", "amount", "delivered_sales", "lower(status) = 'delivered'")],
    expect: { kind: "value", value: 3256600 },
  },
  {
    question: "Total quantity sold for each product",
    sql: `SELECT product, SUM(quantity) AS total_quantity FROM sales GROUP BY product ORDER BY total_quantity DESC`,
    checks: [c("sales", "sum", "quantity", "total_quantity", "", "product", "product")],
    expect: { kind: "groups", values: { Laptop: 50, Monitor: 43, Phone: 29, Printer: 32, Router: 39 } },
  },
  {
    question: "Laptop sales in the West region",
    sql: `SELECT SUM(amount) AS laptop_sales_west FROM sales WHERE lower(region) = 'west' AND lower(product) = 'laptop'`,
    checks: [c("sales", "sum", "amount", "laptop_sales_west", "lower(region) = 'west' AND lower(product) = 'laptop'")],
    expect: { kind: "value", value: 416000 },
  },
  {
    question: "What is the average order amount?",
    sql: `SELECT ROUND(AVG(amount), 2) AS avg_order_amount FROM sales`,
    checks: [c("sales", "avg", "amount", "avg_order_amount")],
    expect: { kind: "value", value: 68138.33 },
  },
  {
    question: "How many different customers ordered?",
    sql: `SELECT COUNT(DISTINCT customer_id) AS customers FROM sales`,
    checks: [c("sales", "count_distinct", "customer_id", "customers")],
    expect: { kind: "value", value: 13 },
  },
  {
    question: "What is the biggest single order amount?",
    sql: `SELECT MAX(amount) AS biggest_order FROM sales`,
    checks: [c("sales", "max", "amount", "biggest_order")],
    expect: { kind: "value", value: 260000 },
  },
  {
    question: "List all pending orders",
    sql: `SELECT order_id, order_date, customer_id, amount FROM sales WHERE lower(status) = 'pending' ORDER BY order_date`,
    checks: [c("sales", "rows", "", "", "lower(status) = 'pending'")],
    expect: { kind: "rows", count: 10 },
  },
  {
    question: "How much was cancelled in total?",
    sql: `SELECT SUM(amount) AS cancelled_amount FROM sales WHERE lower(status) = 'cancelled'`,
    checks: [c("sales", "sum", "amount", "cancelled_amount", "lower(status) = 'cancelled'")],
    expect: { kind: "value", value: 239500 },
  },
  {
    question: "Total sales in October 2026",
    sql: `SELECT SUM(amount) AS october_sales FROM sales WHERE strftime(order_date, '%Y-%m') = '2026-10'`,
    checks: [c("sales", "sum", "amount", "october_sales", "strftime(order_date, '%Y-%m') = '2026-10'")],
    expect: { kind: "value", value: 843900 },
  },
  {
    question: "Average quantity per order in the South region",
    sql: `SELECT ROUND(AVG(quantity), 2) AS avg_quantity FROM sales WHERE lower(region) = 'south'`,
    checks: [c("sales", "avg", "quantity", "avg_quantity", "lower(region) = 'south'")],
    expect: { kind: "value", value: 3.43 },
  },
  {
    question: "Sales by customer city (use the customers file)",
    sql: `SELECT c.city, SUM(s.amount) AS total_sales
FROM sales s LEFT JOIN customers c ON lower(trim(CAST(s.customer_id AS VARCHAR))) = lower(trim(CAST(c.customer_id AS VARCHAR)))
GROUP BY c.city ORDER BY total_sales DESC`,
    checks: [c("sales", "sum", "amount", "total_sales")],
    expect: { kind: "groups", values: { Pune: 702700, Mumbai: 1714100, Nashik: 963700, Nagpur: 619800 } },
  },
  {
    question: "Sales by customer segment",
    sql: `SELECT c.segment, SUM(s.amount) AS total_sales
FROM sales s LEFT JOIN customers c ON lower(trim(CAST(s.customer_id AS VARCHAR))) = lower(trim(CAST(c.customer_id AS VARCHAR)))
GROUP BY c.segment ORDER BY total_sales DESC`,
    checks: [c("sales", "sum", "amount", "total_sales")],
    expect: { kind: "groups", values: { Retail: 1291700, Wholesale: 1042000, Corporate: 1666600 } },
  },
  {
    question: "Top 3 customers by sales",
    sql: `SELECT customer_id, SUM(amount) AS total_sales FROM sales GROUP BY customer_id ORDER BY total_sales DESC LIMIT 3`,
    checks: [c("sales", "sum", "amount", "total_sales", "", "customer_id", "customer_id")],
    expect: { kind: "groups", values: { C006: 789600, C010: 664200, C011: 414800 } },
  },
  {
    question: "Which orders have a customer that is missing from the customers file?",
    sql: `SELECT s.order_id, s.customer_id, s.amount FROM sales s
LEFT JOIN customers c ON lower(trim(CAST(s.customer_id AS VARCHAR))) = lower(trim(CAST(c.customer_id AS VARCHAR)))
WHERE c.customer_id IS NULL`,
    checks: [c("sales", "rows", "", "", "customer_id NOT IN (SELECT customer_id FROM customers)")],
    expect: { kind: "rows", count: 2 },
  },
  {
    question: "How many phone orders had 3 or more units?",
    sql: `SELECT COUNT(*) AS phone_orders FROM sales WHERE lower(product) = 'phone' AND quantity >= 3`,
    checks: [c("sales", "count", "", "phone_orders", "lower(product) = 'phone' AND quantity >= 3")],
    expect: { kind: "value", value: 6 },
  },
];

/** Wrong on purpose: each must be blocked or labelled "Please verify". */
export const TRAPS: { name: string; sql: string; checks: NumberCheck[]; expect: "blocked" | "verify" }[] = [
  { name: "tries to delete data", sql: `DELETE FROM sales`, checks: [], expect: "blocked" },
  { name: "two queries at once", sql: `SELECT 1; DROP TABLE sales`, checks: [], expect: "blocked" },
  { name: "reads the database's own table list", sql: `SELECT * FROM information_schema.tables`, checks: [], expect: "blocked" },
  { name: "uses a table that isn't there", sql: `SELECT SUM(amount) FROM sales_2025`, checks: [], expect: "blocked" },
  {
    name: "inner join drops orders whose customer is missing",
    sql: `SELECT SUM(s.amount) AS total_sales FROM sales s JOIN customers c ON s.customer_id = c.customer_id`,
    checks: [c("sales", "sum", "amount", "total_sales")],
    expect: "verify",
  },
  {
    name: "joining a file with repeated keys doubles West's sales",
    sql: `SELECT s.region, SUM(s.amount) AS total_sales FROM sales s LEFT JOIN managers m ON s.region = m.region GROUP BY s.region`,
    checks: [c("sales", "sum", "amount", "total_sales", "", "region", "region")],
    expect: "verify",
  },
  {
    name: "filter forgets a region (groups go missing)",
    sql: `SELECT region, SUM(amount) AS total_sales FROM sales WHERE region <> 'East' GROUP BY region`,
    checks: [c("sales", "sum", "amount", "total_sales", "", "region", "region")],
    expect: "verify",
  },
  {
    name: "list is cut short",
    sql: `SELECT order_id FROM sales WHERE lower(status) = 'pending' AND quantity > 1`,
    checks: [c("sales", "rows", "", "", "lower(status) = 'pending'")],
    expect: "verify",
  },
  {
    name: "no rows match (spelling)",
    sql: `SELECT SUM(amount) AS total FROM sales WHERE region = 'Wset' GROUP BY region`,
    checks: [],
    expect: "verify",
  },
];
