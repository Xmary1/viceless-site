# Viceless — Official Band Website

Official website for **Viceless**, built to share upcoming concerts, merchandise, and band updates.

**Live site:** https://xmary1.github.io/viceless-site/

## Built With

* **HTML5** — semantic page structure
* **CSS3** — dark theme styling, Flexbox navigation, and responsive CSS Grid layout
* **Vanilla JavaScript** — dynamically loads and renders concerts and merch from JSON via `fetch()`
* **JSON** — lightweight data files for easy content updates without editing HTML
* **GitHub Pages** — automated public hosting over HTTPS

## Project Structure

```text
viceless-site/
├── images/
│   ├── viceless_logo.png
│   ├── t-shirt.jpg
│   └── lighter.png
├── concerts.json    # Concert dates, cities, venues, and ticket links
├── merch.json       # Merch items, prices, descriptions, images, and order links
├── index.html       # Main page layout
├── style.css        # Styling and responsive grid rules
├── script.js        # Fetches JSON data and renders cards into the DOM
└── README.md
```

## Updating Content

You don't need to touch HTML to add a new gig or merch item:

* **Add a concert:** Open `concerts.json` and append a new object with `date`, `city`, `venue`, and `tickets`.
* **Add merch:** Put the product photo inside `images/`, then add a new entry to `merch.json` with `name`, `price`, `image`, `description`, and `orderLink`.

After making changes locally, push them to update the live site automatically:

```bash
git add .
git commit -m "Update concerts/merch"
git push
```

## Running Locally

1. Clone this repository:
   ```bash
   git clone [https://github.com/Xmary1/viceless-site.git](https://github.com/Xmary1/viceless-site.git)
   ```
2. Open the folder in VS Code.
3. Start the **Live Server** extension (`Go Live` in the bottom-right corner) so `fetch()` can load the local JSON files properly.
