# Shop-OS Parts Finder (Chrome extension)

A helper for the shop's receptionist. When a job needs a part the shop doesn't stock, the **Find prices online** button in the Shop-OS ticket asks this extension to search parts stores for you.

**What it does**
- Opens each store search in a **background tab** (you keep working in Shop-OS).
- Puts each job's tabs in **its own tab group**, named after the job (for example `WO-912345 · 2012 Harley-Davidson Sportster 883`), and collapses the group when it's done.
- Reads the product names, prices and links shown on the page and sends them back to the ticket. You click **Add** for the ones that fit.

**What it never does**
- It never buys anything, never clicks "add to cart", and never logs in to any store.
- If a store shows a robot check, it skips that store and tells you. It never tries to get around robot checks.
- It only runs on the Shop-OS demo page and the stores listed below.

## Install it (about 1 minute)

1. Download this repository (green **Code** button → **Download ZIP**) and unzip it. Or use the `extension` folder if you already have the code.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `extension` folder.
5. Pin **Shop-OS Parts Finder** from the puzzle-piece menu. Click it to choose which stores to search.

## Use it

1. Open a job in the Shop-OS demo → **Estimate** tab → **Special-order parts**.
2. Type what to look for (or use the agent's suggestions) → **Find prices online**.
3. Wait about 10 to 30 seconds. Results appear in the ticket, and the store tabs are in the job's tab group if you want to look closer.
4. **Check the part fits the bike on the store page**, then click **Add**. The part goes into the estimate as *special order, web price (unverified)* and onto the **Order list**, which a person uses to buy it.

## Stores

RevZilla, Rocky Mountain ATV/MC and eBay Motors are on by default. Partzilla (OEM) and Amazon can be turned on in the popup; Amazon often shows robot checks.

Store pages change their layout over time. If a store stops returning results, its tab still opens in the job's group so you can read the price yourself.
