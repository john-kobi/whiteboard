# Collaborative Whiteboard

Real-time shared whiteboard. Node.js server (WebSockets) + a static front-end in `public/`.

## Run locally
    npm install
    npm start        # http://localhost:3000

## Deploy
Needs a host that runs Node.js 18+ and supports WebSockets (Render, Railway, Fly.io, Heroku, a VPS, etc.):
- Build command: `npm install`   Start command: `npm start`
- The host's `PORT` variable is used automatically.
- Drawings are saved as JSON in `data/`. To keep them across redeploys, attach a persistent disk and set `DATA_DIR` to its path.
- Plain static hosts (GitHub Pages, Netlify static, basic shared hosting) cannot run the real-time server.

## Use
Open the site: it creates a notebook and puts its id in the URL. Press **Share** and send the link; everyone with it draws on the same notebook. Boards are tabs at the bottom (double-click to rename).
Pan: Move tool / middle mouse. Zoom: two-finger swipe up/down (trackpad or touch), pinch, or mouse wheel.
