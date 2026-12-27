import { defineConfig } from "vite";

const cors = { origin: ["https://www.owlbear.rodeo", "https://owlbear.rodeo"] };

export default defineConfig({
  base: "./",
  server: { cors, port: 5173, strictPort: true },
  preview: { cors },
  build: {
    rolldownOptions: { input: ["index.html", "background.html"] },
  },
});
