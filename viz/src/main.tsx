import React from "react";
import { createRoot } from "react-dom/client";
import App from "./workbench/App";
import "./styles.css";
import "./machine-app.css";
import "./machine-theme.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // The workbench still works as a normal static site without offline caching.
    });
  });
}
