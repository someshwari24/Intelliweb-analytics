import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({

    plugins: [react()],

    base: "/",

    server: {
        host: "localhost",
        port: 5173,
        strictPort: true
    },

    build: {
        outDir: "dist",
        assetsDir: "assets",
        emptyOutDir: true,
        sourcemap: false
    }

});