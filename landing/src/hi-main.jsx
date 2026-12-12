import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import HindiPage from "./HindiPage.jsx";
import { loadClarity } from "./lib/clarity.js";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <HindiPage />
  </StrictMode>
);

// Same Clarity project as the English page: the Hindi page is where the
// Indian ads land, so its visits belong in the same heatmaps and recordings.
loadClarity();
