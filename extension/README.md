# Shop-OS Parts Finder (Chrome extension)

A helper for the shop's receptionist. When a job needs a part the shop doesn't stock, the **Find prices online** button in the Shop-OS ticket asks this extension to search parts stores for you.

**What it does**
- Opens each store search in a **background tab** (you keep working in Shop-OS).
- Puts each job's tabs in **its own tab group**, named after the job (for example `WO-912345 · 2012 Harley-Davidson Sportster 883`), and collapses the group when it's done.
- Reads the product names, prices and links shown on the page and sends them back to the ticket. You click **Add** for the ones that fit.

**What it never does**
- It never buys anything, never checks out, never clicks "add to cart" on its own, and never logs in to any store.
- If a store shows a robot check, it skips that store and tells you. It never tries to get around robot checks.
- It only runs on the Shop-OS demo page and the stores listed below.
- **Add all to cart** (only when you click it in a ticket, best effort): opens each part's page from that store one after another, clicks *Add to cart*, then shows you the store with your cart. It says "No, thanks" to store protection-plan offers, never checks out, never clicks *Buy now* or *Place order*, and never enters payment or address details. If a page needs a size or option, it stops there and leaves that page open for you. A part only counts as added when the store's cart page shows it, so check the cart before ordering. Amazon uses Amazon's own multi-item cart link instead.

## Install it (about 1 minute)

1. Download this repository (green **Code** button → **Download ZIP**) and unzip it. Or use the `extension` folder if you already have the code.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `extension` folder.
5. Pin **Shop-OS Parts Finder** from the puzzle-piece menu. Click it to choose which stores to search.

## Use it

1. Open a job in the Shop-OS demo → **Estimate** tab → **Special-order parts**.
2. Nothing to click: when the agent says a part isn't on the shelf, the search starts by itself (exact part + the bike). To look up something else, type the part name (e.g. *oil filter*) and click **Find price**.
3. In about 15–30 seconds the store's **top match for that bike** is filled into the estimate with its price, and cheaper options are one click away. Each listing links to its store page if you want to look closer.
4. **Check the part fits** (open the store page), then click **✓ Fits**. The estimate can't be sent until every suggested part is checked. Everything goes on the **Order list**, which a person uses to buy the parts.

## Stores

The search runs in two steps:

1. **Exact-fit search** (bike + part) at powersports stores. On by default: RevZilla, Rocky Mountain ATV/MC, eBay Motors, Partzilla (OEM). Optional: MotoSport, Cycle Gear, Dennis Kirk, Amazon (Amazon often shows robot checks).
2. **Part-number check + same-day pickup.** The part number from the best exact-fit listing (for example `NGK CR9EIX`) is searched at local stores: AutoZone, O'Reilly Auto Parts and Walmart (on by default) and Advance Auto Parts (optional). A local listing only counts if it carries the same part number, or a number another store lists alongside it (CR9EIX = NGK stock number 3521). Each listing shows how many stores list that part number and the fastest pickup or delivery. Pickup is at the store nearest to this browser, exactly as the store's own site shows it.

If a store changes its search address and the page comes back "not found", the extension types the search into the store's own search box instead.

After updating the files, open `chrome://extensions` and click the reload arrow on **Shop-OS Parts Finder** (version 1.7.0).

Store pages change their layout over time. If a store stops returning results, its tab still opens in the job's group so you can read the price yourself.

## Add a part from a link

Paste a product link into **…or paste a product link** and press Enter. The extension opens that page in a background tab, reads the name and price, adds the part, and closes the tab. If a store can't be read, the link is filled into **Add a special-order part by hand** so you only type the name and price.

## Match scores

Every listing gets **High / Medium / Low match** with the reasons on hover: the part name matches, it names the make and model, the years it's listed for include the bike's year, and how high the store ranked it. Only High or Medium matches are filled in. Listings for a different model of the same make, or for years that don't include the bike, are marked Low.

Store tabs close by themselves once the prices are read. Only a tab that hit a robot check stays open so you can look.
