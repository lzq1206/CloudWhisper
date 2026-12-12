import { defineConfig } from "vite";
export default defineConfig(({ isSsrBuild }) => ({
  base: "./",
  build: {
    outDir: ".ui/client",
    rollupOptions: isSsrBuild
      ? {}
      : { input: "ui/client.tsx", output: { entryFileNames: "footer.js" } },
    target: "es2020",
  },
}));
