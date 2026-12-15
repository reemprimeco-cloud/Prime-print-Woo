# After the Kuwait launch

Launch scope: **Kuwait only**. Orders ship in Kuwait with Reem's own drivers; payments are UPayments (KNET and cards) and Deema; prices are in KWD.

The database already has the tables the items below will need (`countries`, `carriers`, `shipping_zones`, `shipping_rates`, `shipments`, `currencies`). At launch only Kuwait and KWD are enabled and nothing else is used. The items below are **not built or shown anywhere yet**.

## Later
1. **Open more countries** (Kuwait only / Gulf / Worldwide switch in the admin) with an international address form and a country selector at checkout.
2. **Carriers** (DHL, FedEx, Aramex, per Reem's agreements): shipping zones, rates (weight table or live rate), labels, tracking, customs data.
3. **Currency by country**: enable currencies, enter rates and margin, charge in the country's currency. First check which currencies UPayments and Deema settle in.
4. **Deema is Kuwait only.** When other countries open, Deema must not be offered outside Kuwait: not the widget, not the payment row, and the server must reject it for any destination other than Kuwait. (Decided; not implemented because only Kuwait is open.)
5. **Restricted destinations/products**, customs paperwork, VAT/duties handling.
