-- Keep existing numbers and start after any imported XC serials.
CREATE SEQUENCE sales_order_number_seq AS bigint NO CYCLE
  OWNED BY sales_orders.order_no;

SELECT setval('sales_order_number_seq',
  COALESCE(MAX(substring(order_no FROM 3)::numeric), 0)::bigint + 1, false)
FROM sales_orders
WHERE order_no ~ '^XC[0-9]{6,}$';
