# Review of the depot

- **F1** `src/pricing.mjs`, `priceLine`: the member discount is rounded on each unit, so a line of several units is off by some cents.
- **F2** `src/reports.mjs`, `revenueByCustomer`: a customer whose record was merged into another one shows up twice.
- **F3** `src/stock.mjs`, `reserve`: when one line lacks stock, the lines before it stay reserved, and `placeOrder` in `src/orders.mjs` leaves the stock wrong after a refusal.
- **F4** `src/shipping.mjs`, `shippingCents`: a parcel that weighs exactly the limit of a band pays the next band.
- **F5** `src/invoices.mjs`, `nextNumber`: the number comes from the count of invoices, so a cancelled invoice frees its number and the next invoice repeats it.
- **F6** `src/returns.mjs`, `refundCents`: the refund uses the catalogue price, so a member gets back more than they paid.
