# Viceless — Official Website

The official multi-page website for **Viceless**, a nu/alt-metal band from Suceava, Romania. Designed with a dark, gritty aesthetic featuring deep blacks, charcoal greys, and blood-red accents.

## Features

- **Multi-Page Architecture**: Cleanly separated sections (`index.html`, `about.html`, `concerts.html`, `merch.html`, `socials.html`) for better readability and focused layouts.
- **EP-First Landing Page**: Dedicated hero section highlighting the debut EP ***CHITIN*** with direct streaming links and a tracklist.
- **Sticky 3-Column Header**: Translucent dark-glass navigation bar with a clickable band logo (Home link), page navigation with active-state indicators, and direct social app icon links (Instagram, YouTube, Spotify).
- **Custom ASCII Centipede (`centipede.js`)**: A large-scale, real-time HTML5 `<canvas>` overlay featuring a detailed, multi-jointed *Scolopendra*-style centipede built from morphing ASCII characters, shaded in dark grey with subtle white highlights and blood-red accents. It autonomously patrols the screen edges using smooth, wide-radius turning arcs without interfering with page interactions.
- **Design System**: Powered by CSS custom properties (`:root` variables) and paired Google Fonts for consistent typography and theming across all pages.

## Project Structure

```text
viceless-site/
├── index.html          # Home page (CHITIN EP hero & tracklist)
├── about.html          # Band bio and lineup
├── concerts.html       # Tour dates and show info
├── merch.html          # Merchandise grid
├── socials.html        # Concert photos, videos, and social highlights
├── style.css           # Global styles, CSS variables, and layout rules
├── script.js           # Site interactivity and dynamic data loading
├── centipede.js        # Custom ASCII centipede canvas animation
└── images/             # Band logos, cover art, and media assets
```

## Tech Stack

- **HTML5**
- **CSS3** (Custom Properties, Flexbox, Backdrop Filter, Media Queries)
- **Vanilla JavaScript** (HTML5 `<canvas>` API)
- **Git & GitHub Pages** (Version control and hosting)

## Local Development

1. Clone the repository:
   ```bash
   git clone https://github.com/xmary1/viceless-site.git
   ```
2. Open the project folder in **VS Code**.
3. Run the site locally using the **Live Server** extension (or open `index.html` in a browser).

## Deployment

Changes pushed to the `main` branch are automatically deployed via GitHub Pages:

```bash
git add .
git commit -m "Describe your changes"
git push
```

Live site: [https://xmary1.github.io/viceless-site/](https://xmary1.github.io/viceless-site/)

## Roadmap

- [ ] Style the *CHITIN* hero section and tracklist on `index.html`
- [ ] Populate and style `about.html`, `concerts.html`, `merch.html`, and `socials.html`
- [ ] Add responsive mobile navigation menu
- [ ] Add Open Graph (`og:`) meta tags for rich social link previews
