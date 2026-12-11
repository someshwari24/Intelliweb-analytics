Replace the existing frontend folder after backing it up. Keep backend unchanged.
Run npm ci (or npm install), then npm run dev. Open http://localhost:5173.
Google OAuth is NOT implemented by the original backend; the visible button is disabled until OAuth is configured and server-side verification is added.
All existing page logic is retained; shared navigation, theme and CSS updates are added. Build and browser testing remain required because dependencies were unavailable in the offline environment.
